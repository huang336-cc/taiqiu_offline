import { R } from "../model/physics/constants"
import { TableGeometry } from "./tablegeometry"
import { PocketGeometry } from "./pocketgeometry"

/**
 * v2.1.19 / v2.1.20：落袋预测的几何可达性判据（与 model/table.ts 的实际物理同源）。
 *
 * 背景（用户实录）：一颗瞄准中袋的球，预测线指进了中袋，实际却撞长库弹回。
 * 原因不是袋角几何，而是预测只看了「方向余弦是否指向袋心」：
 *   球心路径在库边线 y=±tableY 的穿越点 x=0.099，已超出中袋口半宽
 *   middleKnuckleInset=0.085 —— 物理上会先打到长库段（弹回），
 *   但预测把袋心当「只要有角度就算能进」。
 *
 * v2.1.20 追加角袋：用户实录八球专业档「9 号球几乎直球、距 0.12 米却打丢」，
 * 轨迹显示球沿内缩瞄准线（袋心 ×0.94）走时先擦到角袋的袋角（knuckle）弹回；
 * 而旧 `cornerPocketPotEntry` 只看「是否进入袋心圆」，且注释写明「角袋不做
 * 库边否决」，于是既有预测线继续指进袋、AI 也继续选这条必失的线。
 *
 * 这里按真实物理给出射线级判据：
 *   · 中袋：必须进入袋口带（|x| < middleKnuckleInset 且 |y| 越过
 *     tableY - 0.5R），且朝袋内分量 > 0.15 倍球速（否则不落袋，贴库横向
 *     滚过袋口不拦截、也不反弹，v2.6.3 起行为）；
 *   · 角袋：射线必须在撞库段 / 撞袋角之前进入袋心圆；反过来说，射线
 *     到袋心圆之前若先穿过长/短库段或擦到两枚袋角（R + knuckleRadius），
 *     物理上必反弹，不能算进袋。
 */

export interface PotEntry {
  /** 沿射线（单位方向）到达落袋判定的距离（米） */
  t: number
  x: number
  y: number
}

type KnuckleLike = { pos: { x: number; y: number }; radius: number }

/** 离给定袋心最近的两枚袋角（就是该袋口两侧的 jaw） */
function pocketJaws(cx: number, cy: number): KnuckleLike[] {
  const ks = (PocketGeometry.knuckles ?? []) as unknown as KnuckleLike[]
  return [...ks]
    .sort(
      (a, b) =>
        (a.pos.x - cx) * (a.pos.x - cx) +
        (a.pos.y - cy) * (a.pos.y - cy) -
        ((b.pos.x - cx) * (b.pos.x - cx) + (b.pos.y - cy) * (b.pos.y - cy))
    )
    .slice(0, 2)
}

/** 点 P 到射线段 [0, tEnd] 的最近距离（射线方向为单位向量） */
function segPointDist(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  tEnd: number,
  px: number,
  py: number
): number {
  const rx = px - ox
  const ry = py - oy
  const t = Math.max(0, Math.min(tEnd, rx * dx + ry * dy))
  return Math.hypot(rx - dx * t, ry - dy * t)
}

/**
 * 物理同源：射线 [0, tEnd] 是否先撞到库段。
 * 与 Cushion.willBounceLong / willBounceShort 用同一组区间：
 *   长库（|y| > tableY）：|x| ∈ [middleKnuckleInset, X − knuckleInset]
 *   短库（|x| > tableX）：|y| < Y − knuckleInset
 */
function hitsRailBefore(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  tEnd: number
): boolean {
  if (Math.abs(dy) > 1e-12) {
    const ty = ((dy > 0 ? 1 : -1) * TableGeometry.tableY - oy) / dy
    if (ty > 0 && ty < tEnd) {
      const ax = Math.abs(ox + dx * ty)
      if (
        ax >= PocketGeometry.middleKnuckleInset &&
        ax <= TableGeometry.X - PocketGeometry.knuckleInset
      ) {
        return true
      }
    }
  }
  if (Math.abs(dx) > 1e-12) {
    const tx = ((dx > 0 ? 1 : -1) * TableGeometry.tableX - ox) / dx
    if (tx > 0 && tx < tEnd) {
      const ay = Math.abs(oy + dy * tx)
      if (ay < TableGeometry.Y - PocketGeometry.knuckleInset) return true
    }
  }
  return false
}

/** 射线在到达 tEnd 前是否会被袋角（knuckle）挡住（同物理命中判据 R + knuckle.radius） */
function hitsKnuckleBefore(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  tEnd: number,
  cx: number,
  cy: number
): boolean {
  for (const k of pocketJaws(cx, cy)) {
    const rx = k.pos.x - ox
    const ry = k.pos.y - oy
    const rk = R + k.radius
    const along = rx * dx + ry * dy
    const perpSq = rx * rx + ry * ry - along * along
    if (perpSq >= rk * rk) continue
    // 起点已在袋角碰撞圈内 → 直接算挡住
    if (rx * rx + ry * ry < rk * rk) return true
    const half = Math.sqrt(rk * rk - perpSq)
    // 交叠区间 (along−half, along+half) 与 (0, tEnd) 有交集即撞上
    if (along - half < tEnd && along + half > 0) return true
  }
  return false
}

/** 角袋射线在进入袋心圆之前是否先撞库/撞袋角（物理上必反弹，不能算进袋） */
export function cornerRayBlocked(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  tEnd: number,
  pocketX: number,
  pocketY: number
): boolean {
  return (
    hitsRailBefore(ox, oy, dx, dy, tEnd) ||
    hitsKnuckleBefore(ox, oy, dx, dy, tEnd, pocketX, pocketY)
  )
}

export interface CornerAim {
  /** 单位方向 */
  dx: number
  dy: number
  /** 该方向上到两枚袋角的最小余量（米，已扣除 R + knuckleRadius） */
  clearance: number
}

/**
 * v2.1.20：角袋「穿口方向」——从球位出发，在两枚袋角之间选一条能进袋心圆、
 * 且到两枚袋角最小余量最大的射线。
 *
 * 为什么需要它：AI 传统上朝「袋心 × 0.94」的内缩点瞄准；这个标定对正面
 * 进袋很稳，但对**贴库/大角度切」的角袋线路会把球往一侧袋角带 —— 实测
 * 八球专业档 4 杆未进全是角袋，轨迹拐点就在袋角：一杆 5° 的近直线球
 * 擦角弹回，另外几杆余量只有 ~1.1R（碰撞阈值 1.62R），带一点出杆噪声就丢。
 *
 * 做法：以「球→袋心」为基准，在 ±0.5 rad 内细扫方向，保留同时满足
 *   ① 射线能进入袋心圆（cornerRadius）；② 到袋心圆前不撞库、不碰袋角
 * 的方向，取「到两枚袋角最小余量最大」的那条。无可行方向返回 null。
 */
export function cornerAimDirection(
  ballX: number,
  ballY: number,
  pocketX: number,
  pocketY: number,
  pocketRadius: number
): CornerAim | null {
  const rx = pocketX - ballX
  const ry = pocketY - ballY
  const dist = Math.hypot(rx, ry)
  if (dist < 1e-9) return null
  const base = Math.atan2(ry, rx)
  // 目标球已在袋心圆内（袋口球）：直接朝袋心，无需穿口扫描
  if (dist < pocketRadius) {
    return { dx: rx / dist, dy: ry / dist, clearance: Infinity }
  }
  const RANGE = 0.5
  const STEPS = 260
  let best: CornerAim | null = null
  for (let i = 0; i <= STEPS; i++) {
    const a = base - RANGE + (2 * RANGE * i) / STEPS
    const dx = Math.cos(a)
    const dy = Math.sin(a)
    const along = rx * dx + ry * dy
    if (along <= 0) continue
    const perpSq = rx * rx + ry * ry - along * along
    if (perpSq >= pocketRadius * pocketRadius) continue
    const tEntry = along - Math.sqrt(pocketRadius * pocketRadius - perpSq)
    if (tEntry <= 0) continue
    if (hitsRailBefore(ballX, ballY, dx, dy, tEntry)) continue
    let clearance = Infinity
    let blocked = false
    for (const k of pocketJaws(pocketX, pocketY)) {
      const d = segPointDist(ballX, ballY, dx, dy, tEntry, k.pos.x, k.pos.y)
      const c = d - (R + k.radius)
      if (c <= 0) {
        blocked = true
        break
      }
      if (c < clearance) clearance = c
    }
    if (blocked) continue
    if (!best || clearance > best.clearance) {
      best = { dx, dy, clearance }
    }
  }
  return best
}

/**
 * 中袋落袋判定：返回最早满足「袋口带 + 朝袋内分量足够」的距离；不可落袋返回 null。
 * 与 table.ts 的 middleMouthAction 一致：
 *   |x| < middleKnuckleInset、|y| > tableY - 0.5R、朝袋内分量 > 0.15×速度。
 */
export function middleMouthPotEntry(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  side: number
): PotEntry | null {
  const speed = Math.hypot(dx, dy)
  if (speed < 1e-9) return null
  // 朝袋内（库外）的法向分量不足 → 物理不判落袋（横向球放行穿过袋口）
  if ((dy * side) / speed <= 0.15) return null

  const inset = PocketGeometry.middleKnuckleInset
  // 以 side 归一化：库边线在 tableY，袋口带从 tableY - 0.5R 开始
  const vy = dy * side
  if (vy <= 1e-9) return null
  const sy0 = oy * side
  const tBand = (TableGeometry.tableY - 0.5 * R - sy0) / vy
  const tRail = (TableGeometry.tableY - sy0) / vy
  const lo = Math.max(0, tBand)
  const hi = tRail
  if (hi < 0 || lo > hi) return null

  // |x(t)| < inset 的区间
  let xlo = -Infinity
  let xhi = Infinity
  if (Math.abs(dx) < 1e-12) {
    if (Math.abs(ox) >= inset) return null
  } else {
    const a = (-inset - ox) / dx
    const b = (inset - ox) / dx
    xlo = Math.min(a, b)
    xhi = Math.max(a, b)
  }
  const from = Math.max(lo, xlo)
  const to = Math.min(hi, xhi)
  if (from > to || to < 0) return null
  const t = Math.max(0, from)
  return { t, x: ox + dx * t, y: oy + dy * t }
}

/**
 * 角袋落袋判定：射线必须**先**进入袋心圆（半径 cornerRadius），且在此之前
 * 不能先撞库段或袋角（与 table.ts 的 Cushion.bounceAny / Knuckle.findBouncing
 * / Pocket.findPocket 顺序同源）。v2.1.20 起补上袋角/库段否决。
 */
export function cornerPocketPotEntry(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  pocket: { pos: { x: number; y: number }; radius: number }
): PotEntry | null {
  const rx = pocket.pos.x - ox
  const ry = pocket.pos.y - oy
  const along = rx * dx + ry * dy
  if (along <= 0) return null
  const perpSq = rx * rx + ry * ry - along * along
  const pr = pocket.radius
  if (perpSq >= pr * pr) return null
  const tEntry = along - Math.sqrt(pr * pr - perpSq)
  if (tEntry <= 0) return null
  if (cornerRayBlocked(ox, oy, dx, dy, tEntry, pocket.pos.x, pocket.pos.y)) {
    return null
  }
  return { t: tEntry, x: ox + dx * tEntry, y: oy + dy * tEntry }
}
