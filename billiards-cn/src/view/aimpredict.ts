import { Vector3 } from "three"
import { Ball, State } from "../model/ball"
import { Table } from "../model/table"
import { OutcomeType } from "../model/outcome"
import { cueStrike } from "../model/physics/physics"

/**
 * v2.18.11：瞄准预测线的真实物理轨迹仿真。
 *
 * 旧的青色母球预测线是一条**无限延伸的直线**（只按切角/打点猜方向与长度），
 * 既不看库边也不看速度与自旋：母球撞库后不会折返，线直接穿过库边画到球桌
 * 外面（穿模）。而且杆法（高低杆/侧旋）只被当成方向偏置，完全没算上真实
 * 物理里的滑动/滚动转换、库边带旋回弹、第二次碰撞等。
 *
 * 这里直接在**只读克隆台**上跑与真实对局完全同一套物理（同 cueStrike、
 * 同 Table.advance、同 1/512s 步长），逐帧记录母球与首撞目标球的真实轨迹。
 * 物理引擎本身已经把球速、自旋（rvel）、台呢摩擦、库边反弹模型全部算进去，
 * 所以预测天然「结合旋转速率与速度」，且轨迹永远被库边约束在球桌内，不会穿模。
 *
 * 返回的是简化后的折线（2D x,y 交替数组），供 AimLine 画成可反弹的虚线。
 */
export interface AimPrediction {
  /** 途中是否直接击中了目标球（首撞发生在任何库边反弹之前） */
  hitOccurred: boolean
  /** 母球撞球之后的轨迹（简化折线，x,y 交替）；未撞球为空数组 */
  cueAfter: number[]
  /** 母球首次撞库之后的轨迹（含后续反弹/碰撞，x,y 交替）；未撞库为空数组 */
  cueBounce: number[]
  /** 母球到首次事件（撞库或停住）之前的实线路径；用于无球可撞时精确画射程 */
  cueApproach: number[]
  /** 首撞目标球被撞后的轨迹（简化折线，x,y 交替）；未撞球为空数组 */
  target: number[]
  /** 母球是否落袋 */
  cuePotted: boolean
  cuePocket: { x: number; y: number } | null
  /** 首撞球是否落袋 */
  targetPotted: boolean
  targetPocket: { x: number; y: number } | null
}

/** 与 Container.step 一致：预测与真实出杆逐位同精度（确定性） */
const STEP = 0.001953125
/** 单次仿真步数上限（约 39s，防止极端情况卡死） */
const MAX_STEPS = 20000
/** 折线简化容差（米）：2mm，既保留弧线与库边折角，又不会把直线拆成上万点 */
const SIMPLIFY_TOL = 0.002

/** 去掉相邻重复点并按 Douglas-Peucker 简化（平面折线） */
function simplify(flat: number[], tol: number): number[] {
  const n = flat.length >> 1
  if (n <= 2) return flat.slice()
  // 先去掉相邻重合点（原地运动/袋内计步会制造重复）
  const xs: number[] = [flat[0]]
  const ys: number[] = [flat[1]]
  for (let i = 1; i < n; i++) {
    const x = flat[i * 2]
    const y = flat[i * 2 + 1]
    const lx = xs[xs.length - 1]
    const ly = ys[ys.length - 1]
    if (Math.hypot(x - lx, y - ly) > 1e-5) {
      xs.push(x)
      ys.push(y)
    }
  }
  const m = xs.length
  if (m <= 2) {
    const out = new Array<number>(m * 2)
    for (let i = 0; i < m; i++) {
      out[i * 2] = xs[i]
      out[i * 2 + 1] = ys[i]
    }
    return out
  }
  const keep = new Uint8Array(m)
  keep[0] = 1
  keep[m - 1] = 1
  const stack: number[][] = [[0, m - 1]]
  while (stack.length > 0) {
    const [a, b] = stack.pop()!
    if (b - a <= 1) continue
    const ax = xs[a]
    const ay = ys[a]
    const bx = xs[b]
    const by = ys[b]
    const dx = bx - ax
    const dy = by - ay
    const len2 = dx * dx + dy * dy
    let maxD = -1
    let idx = -1
    for (let i = a + 1; i < b; i++) {
      let d: number
      if (len2 < 1e-12) {
        d = Math.hypot(xs[i] - ax, ys[i] - ay)
      } else {
        d =
          Math.abs((xs[i] - ax) * dy - (ys[i] - ay) * dx) / Math.sqrt(len2)
      }
      if (d > maxD) {
        maxD = d
        idx = i
      }
    }
    if (maxD > tol && idx > a) {
      keep[idx] = 1
      stack.push([a, idx], [idx, b])
    }
  }
  const out: number[] = []
  for (let i = 0; i < m; i++) {
    if (keep[i]) out.push(xs[i], ys[i])
  }
  return out
}

/**
 * 以当前瞄准状态在克隆台上跑一遍完整出杆物理，返回母球/目标球轨迹。
 * 任何物理异常（如极端堆叠 depth exceeded）返回 null，调用方回退旧几何画法。
 */
let simTable: Table | null = null
let simBalls: Ball[] = []

/**
 * 取一张可复用的只读仿真台：球对象与配对表常驻，每次只重置位置/状态。
 * 避免每帧重建 16 颗 Ball（各自带多组 Vector3）和 120 组碰撞对，
 * 把预测计算里大量时间省给真正的物理推进。
 */
function acquireSimTable(src: Ball[]): Table {
  let rebuild = simTable === null || simBalls.length !== src.length
  if (!rebuild) {
    for (let i = 0; i < src.length; i++) {
      if (simBalls[i].label !== src[i].label) {
        rebuild = true
        break
      }
    }
  }
  if (rebuild) {
    simBalls = src.map((b) => new Ball(new Vector3(), undefined, b.label, undefined, false))
    simTable = new Table(simBalls, true)
  }
  for (let i = 0; i < src.length; i++) {
    const b = simBalls[i]
    const s = src[i]
    b.pos.copy(s.pos)
    b.setStationary()
    b.offTable = false
    b.wasAirborne = false
    b.pocket = undefined as any
  }
  simTable!.outcome.length = 0
  simTable!.time = 0
  return simTable!
}

export function predictAim(
  table: Table,
  angle: number,
  power: number,
  offset: { x: number; y: number } | undefined,
  elevation: number
): AimPrediction | null {
  try {
    const ox = offset?.x ?? 0
    const oy = offset?.y ?? 0
    // 白球必须在克隆台 balls[0]（Table 构造约定）；白球不在台面时放弃预测
    const cueSrc = table.balls[0]
    if (!cueSrc || !cueSrc.onTable() || cueSrc.offTable) return null
    const src: Ball[] = []
    for (const b of table.balls) {
      if (!b.onTable() || b.offTable) continue
      src.push(b)
    }
    if (src.length === 0 || src[0] !== cueSrc) return null
    const sim = acquireSimTable(src)
    const cue = sim.cueball
    const strike = cueStrike(
      angle,
      power,
      new Vector3(ox, oy, 0),
      elevation
    )
    cue.state =
      strike.vel.z > Ball.airborneThreshold ? State.Airborne : State.Sliding
    cue.vel.copy(strike.vel)
    cue.rvel.copy(strike.rvel)

    const cueRaw: number[] = [cue.pos.x, cue.pos.y]
    const targetRaw: number[] = []
    let cueSplit = -1
    let hitBall: Ball | null = null
    let firstCushionAt = -1
    let cuePotted = false
    let cuePocket: { x: number; y: number } | null = null
    let targetPotted = false
    let targetPocket: { x: number; y: number } | null = null
    let cueDone = false
    let targetDone = false
    let outcomeCursor = 0
    let steps = 0
    let cueHadStarted = false

    while (steps < MAX_STEPS) {
      if (sim.allStationary()) break
      sim.advance(STEP)
      steps++
      // 扫描本步新产生的事件（首撞 / 首库 / 落袋）
      for (let i = outcomeCursor; i < sim.outcome.length; i++) {
        const o = sim.outcome[i]
        if (
          o.type === OutcomeType.Collision &&
          !hitBall &&
          (o.ballA === cue || o.ballB === cue)
        ) {
          hitBall = o.ballA === cue ? o.ballB : o.ballA
          cueSplit = cueRaw.length >> 1
        } else if (
          o.type === OutcomeType.Cushion &&
          o.ballA === cue &&
          firstCushionAt < 0
        ) {
          firstCushionAt = cueRaw.length >> 1
        } else if (o.type === OutcomeType.Pot && o.ballA === cue) {
          cuePotted = true
          const p = (cue as any).pocket
          if (p?.pos) cuePocket = { x: p.pos.x, y: p.pos.y }
        } else if (
          o.type === OutcomeType.Pot &&
          hitBall &&
          o.ballA === hitBall
        ) {
          targetPotted = true
          const p = (o.ballA as any).pocket
          if (p?.pos) targetPocket = { x: p.pos.x, y: p.pos.y }
        }
      }
      outcomeCursor = sim.outcome.length

      // 记录母球轨迹
      if (!cueDone) {
        if (cuePotted) {
          if (cuePocket) cueRaw.push(cuePocket.x, cuePocket.y)
          else cueRaw.push(cue.pos.x, cue.pos.y)
          cueDone = true
        } else if (cue.inMotion()) {
          cueHadStarted = true
          cueRaw.push(cue.pos.x, cue.pos.y)
        } else if (cueHadStarted) {
          cueRaw.push(cue.pos.x, cue.pos.y)
          cueDone = true
        } else {
          cueDone = true
        }
      }

      // 记录首撞目标球轨迹
      if (hitBall && !targetDone) {
        if (targetPotted) {
          if (targetPocket) targetRaw.push(targetPocket.x, targetPocket.y)
          else targetRaw.push(hitBall.pos.x, hitBall.pos.y)
          targetDone = true
        } else if (hitBall.inMotion()) {
          targetRaw.push(hitBall.pos.x, hitBall.pos.y)
        } else {
          targetRaw.push(hitBall.pos.x, hitBall.pos.y)
          targetDone = true
        }
      }
    }

    const hitOccurred = hitBall !== null
    const cueAfterRaw =
      hitOccurred && cueSplit >= 0 ? cueRaw.slice(cueSplit * 2) : []
    const cueBounceRaw =
      firstCushionAt >= 0 ? cueRaw.slice(firstCushionAt * 2) : []
    const cueApproachRaw =
      firstCushionAt >= 0
        ? cueRaw.slice(0, Math.max(2, firstCushionAt * 2))
        : hitOccurred && cueSplit >= 0
          ? cueRaw.slice(0, Math.max(2, cueSplit * 2))
          : cueRaw

    return {
      hitOccurred,
      cueAfter: simplify(cueAfterRaw, SIMPLIFY_TOL),
      cueBounce: simplify(cueBounceRaw, SIMPLIFY_TOL),
      cueApproach: simplify(cueApproachRaw, SIMPLIFY_TOL),
      target: simplify(targetRaw, SIMPLIFY_TOL),
      cuePotted,
      cuePocket,
      targetPotted,
      targetPocket,
    }
  } catch {
    return null
  }
}

/** 供画线用：把平铺折线按总弧长截断，返回新的平铺数组（避免超出线长档位） */
export function capPolyline(flat: number[], maxLen: number): number[] {
  if (!Number.isFinite(maxLen) || flat.length < 4) return flat
  const out: number[] = [flat[0], flat[1]]
  let acc = 0
  for (let i = 2; i < flat.length; i += 2) {
    const px = out[out.length - 2]
    const py = out[out.length - 1]
    const dx = flat[i] - px
    const dy = flat[i + 1] - py
    const d = Math.hypot(dx, dy)
    if (acc + d >= maxLen) {
      const t = d > 1e-9 ? (maxLen - acc) / d : 0
      out.push(px + dx * t, py + dy * t)
      return out
    }
    acc += d
    out.push(flat[i], flat[i + 1])
  }
  return out
}

/**
 * 「反弹后只显示半程」：找到折线上第一个明显的方向突变点（撞库/被弹回），
 * 从该点起只保留剩余长度的 ratio（默认一半）。全程无折角时原样返回。
 */
export function capAfterBounce(flat: number[], ratio = 0.5): number[] {
  if (flat.length < 6) return flat
  let acc = 0
  for (let i = 4; i < flat.length; i += 2) {
    const ax = flat[i - 4]
    const ay = flat[i - 3]
    const bx = flat[i - 2]
    const by = flat[i - 1]
    const cx = flat[i]
    const cy = flat[i + 1]
    const d1x = bx - ax
    const d1y = by - ay
    const d2x = cx - bx
    const d2y = cy - by
    const l1 = Math.hypot(d1x, d1y)
    const l2 = Math.hypot(d2x, d2y)
    acc += l1
    if (l1 < 1e-9 || l2 < 1e-9) continue
    const dot = (d1x * d2x + d1y * d2y) / (l1 * l2)
    if (dot < 0.94) {
      // i-2 是折角顶点；剩余长度 = 总长 - 到顶点的弧长
      let total = acc
      for (let j = i; j < flat.length; j += 2) {
        total += Math.hypot(flat[j] - flat[j - 2], flat[j + 1] - flat[j - 1])
      }
      const limit = acc + Math.max(0, total - acc) * ratio
      return capPolyline(flat, limit)
    }
  }
  return flat
}

/** 折线总长（米），已含兜底上限 */
export function polylineLength(flat: number[]): number {
  let len = 0
  for (let i = 2; i < flat.length; i += 2) {
    len += Math.hypot(flat[i] - flat[i - 2], flat[i + 1] - flat[i - 1])
  }
  return len
}
