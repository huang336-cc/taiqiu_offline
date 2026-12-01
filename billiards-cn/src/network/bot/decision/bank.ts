import { Vector3 } from "three"
import { Ball } from "../../../model/ball"
import { Table } from "../../../model/table"
import { R } from "../../../model/physics/constants"
import { Cue } from "../../../view/cue"
import { Outcome, OutcomeType } from "../../../model/outcome"
import { TableGeometry } from "../../../view/tablegeometry"
import { DecisionContext, clamp01 } from "./shotcontext"
import { lineClearance } from "./offense"

/**
 * v1.19.1：翻袋（one-rail bank）—— 专业档处理「目标球到袋口被挡」的手段。
 *
 * ## 为什么需要它
 *
 * `botmatch --pro --rack` 实测：无候选 57%/杆。破堆诊断显示其中
 * noCluster 64 次（球已散开）、blocked 13 次 —— 也就是主流局面是
 * **目标球被别的球挡住了到袋口的直线**（或角度太薄），既没有直接球可打、
 * 组合球也接不上（组合球要求「目标球到袋口」这段是通的）。
 *
 * 职业选手面对这种局面的标准解法就是翻袋：让目标球先撞库，靠反射进袋。
 * 理论上限不高（职业命中率也就五成上下），但它把「没球可打」变成
 * 「有一杆能进球」—— 而且不进球时目标球也朝袋口方向移动，比轻推防守强。
 *
 * ## 几何（镜像法）
 *
 * 目标球 A、袋口 P、库边 e：把 P 关于 e 镜像得到 P′，
 *   A → P′ 的连线与 e 的交点 Q 就是撞库点，
 *   A 的出球方向 = û(A → Q)，母球瞄准 A 的 ghost = A − 2R·û(A→Q)。
 *
 * ## 必须物理验证
 *
 * 镜面反射假设「入射角 = 反射角」且库边完全弹性 —— 真实物理里球速、
 * 旋转、库边摩擦都会让出球角偏几度，翻袋对这几度极其敏感（偏 3° 就撞袋角）。
 * 所以候选取几何最优的几个，在克隆台上真打一遍，只有目标球确实落袋、
 * 母球没落袋的那一杆才采用。
 */

const STEP = 0.001953125
const MAX_STEPS = 200000
/** 翻袋力度：中大力，保证两次库边行程后仍有速度进袋 */
const BANK_POWER = 100 * R
/** 母球撞目标球的切角下限 */
const MIN_CUE_CUT_COS = 0.18
/** 撞库点离袋口的最近距离（太靠袋口的「翻袋」其实是直接进，交给常规候选） */
const Q_POCKET_CLEAR = 3 * R
/** 最多物理验证几个候选 */
const MAX_VERIFY = 6

export interface BankPlan {
  ball: Ball
  pocket: Vector3
  /** 撞库点 */
  railPoint: Vector3
  /** 母球瞄准点（目标球 ghost） */
  aimPoint: Vector3
  power: number
  difficulty: number
}

/** 4 条库边：轴 + 平面坐标 */
const RAILS: { axis: "x" | "y"; plane: number }[] = [
  { axis: "y", plane: TableGeometry.Y },
  { axis: "y", plane: -TableGeometry.Y },
  { axis: "x", plane: TableGeometry.X },
  { axis: "x", plane: -TableGeometry.X },
]

function insideTable(p: Vector3): boolean {
  return (
    Math.abs(p.x) <= TableGeometry.X - R * 0.05 &&
    Math.abs(p.y) <= TableGeometry.Y - R * 0.05
  )
}

/** 沿库边方向的坐标（撞库点必须落在库边有效段内） */
function alongRail(p: Vector3, axis: "x" | "y"): number {
  return axis === "x" ? p.y : p.x
}

function railLength(axis: "x" | "y"): number {
  return axis === "x" ? TableGeometry.Y : TableGeometry.X
}

interface GeomBank extends BankPlan {
  /** 入射角与库面的夹角余弦（越大越正，太小是掠射） */
  incidence: number
}

function enumerateBanks(dctx: DecisionContext): GeomBank[] {
  const out: GeomBank[] = []
  const cue = dctx.cue

  for (const ball of dctx.targets) {
    for (const pocket of dctx.pockets) {
      for (const rail of RAILS) {
        // 目标球已经贴在这条库上时，镜像点几乎与球重合，翻袋退化
        const ballRailDist =
          rail.axis === "x"
            ? TableGeometry.X - Math.abs(ball.pos.x)
            : TableGeometry.Y - Math.abs(ball.pos.y)
        if (ballRailDist < 2 * R) continue
        if (Math.sign(rail.plane) !== Math.sign(ball.pos[rail.axis])) continue

        // 袋口镜像
        const mirrored = pocket.clone()
        mirrored[rail.axis] = 2 * rail.plane - pocket[rail.axis]

        const denom = mirrored[rail.axis] - ball.pos[rail.axis]
        if (Math.abs(denom) < 1e-6) continue
        const t = (rail.plane - ball.pos[rail.axis]) / denom
        if (t <= 0.02 || t >= 0.98) continue

        // 撞库点
        const q = ball.pos.clone().lerp(mirrored, t)
        q[rail.axis] = rail.plane
        if (Math.abs(alongRail(q, rail.axis)) > railLength(rail.axis) - 2 * R)
          continue
        // 撞库点贴在袋口里 → 这条线其实是直接进袋，不算翻袋
        let qPocket = Infinity
        for (const p of dctx.pockets) {
          qPocket = Math.min(qPocket, q.distanceTo(p))
        }
        if (qPocket < Q_POCKET_CLEAR) continue

        // A → Q 必须畅通（排除 A 自己）
        if (lineClearance(ball.pos, q, dctx.allBalls, ball) < 2 * R) continue
        // Q → P 的反射段也必须畅通
        if (lineClearance(q, pocket, dctx.allBalls, ball) < 2 * R) continue

        // 出球方向与 ghost
        const dir = q.clone().sub(ball.pos)
        const distAQ = dir.length()
        if (distAQ < 6 * R) continue
        dir.multiplyScalar(1 / distAQ)
        const ghost = ball.pos.clone().addScaledVector(dir, -2 * R)
        if (!insideTable(ghost)) continue
        const cueToGhost = cue.pos.distanceTo(ghost)
        if (cueToGhost < 1.5 * R) continue
        const aimDir = ghost.clone().sub(cue.pos).normalize()
        if (aimDir.dot(dir) < MIN_CUE_CUT_COS) continue
        if (lineClearance(cue.pos, ghost, dctx.allBalls, cue, ball) < 2 * R)
          continue

        // 入射角：出球方向与库面法线的夹角余弦（越大越正对库）
        const normal = new Vector3(0, 0, 0)
        normal[rail.axis] = Math.sign(rail.plane)
        const incidence = Math.abs(dir.dot(normal))
        // 掠射（贴库滑行）翻袋成功率极低
        if (incidence < 0.35) continue

        const cut = 1 - aimDir.dot(dir)
        const total = cueToGhost + distAQ + q.distanceTo(pocket)
        const distScore = clamp01(total / (TableGeometry.X * 2.6))
        // 翻袋本身比直球难，基础难度给 0.34
        const difficulty = clamp01(
          0.34 + 0.2 * cut + 0.3 * distScore + 0.16 * (1 - incidence)
        )
        if (difficulty > (dctx.profile.offenseThreshold ?? 0.72)) continue

        out.push({
          ball,
          pocket,
          railPoint: q,
          aimPoint: ghost,
          power: BANK_POWER,
          difficulty,
          incidence,
        })
      }
    }
  }

  out.sort((a, b) => a.difficulty - b.difficulty)
  return out
}

/** 克隆台验证：目标球进袋 + 母球不落袋 + 首撞是这颗目标球 */
function verifyBank(
  dctx: DecisionContext,
  plan: BankPlan,
  noise: number
): boolean {
  try {
    const src = dctx.table.balls.filter((b: Ball) => b.onTable())
    const ordered = [dctx.cue, ...src.filter((b) => b !== dctx.cue)]
    const clones = ordered.map((b: Ball) => {
      const nb = new Ball(b.pos.clone(), undefined, b.label)
      nb.setStationary()
      return nb
    })
    const table = new Table(clones)
    table.cue = new Cue()
    table.cueball = clones[0]
    const cue = clones[0]

    table.outcome = []
    // v1.19.1：同 combo —— 必须用真实噪声验证。翻袋对 3° 的角度误差都敏感，
    // 零噪声验证通过的杆，实战里大概率撞袋角。
    const hit = dctx.calculator.generateShot(
      table,
      noise,
      plan.power,
      plan.aimPoint.clone(),
      new Vector3(0, 0, 0)
    )
    table.cue!.aim = (hit.tablejson as { aim: never }).aim
    table.cue!.hit(cue)
    let guard = 0
    while (!table.allStationary() && guard++ < MAX_STEPS) table.advance(STEP)
    if (guard >= MAX_STEPS) return false

    const cueHits = table.outcome.filter(
      (o) =>
        o.type === OutcomeType.Collision &&
        (o.ballA === cue || o.ballB === cue)
    )
    if (cueHits.length === 0) return false
    const first = cueHits[0].ballA === cue ? cueHits[0].ballB : cueHits[0].ballA
    if (first?.label !== plan.ball.label) return false
    if (!cue.onTable()) return false
    return Outcome.pots(table.outcome).some(
      (b) => b.label === plan.ball.label
    )
  } catch {
    return false
  }
}

/**
 * 规划一杆翻袋。只在「无直接候选」时调用。
 *
 * 顺序上排在组合球之后、破堆之前：能进球优先；组合球物理上更可靠
 * （刚体连线），翻袋次之；两者都不行才考虑把球堆撞散。
 */
export function planBank(dctx: DecisionContext): BankPlan | null {
  const cands = enumerateBanks(dctx)
  const noise = dctx.profile.aimNoise * 3.5
  for (let i = 0; i < Math.min(cands.length, MAX_VERIFY); i++) {
    const c = cands[i]
    if (verifyBank(dctx, c, noise) && verifyBank(dctx, c, noise)) {
      return {
        ball: c.ball,
        pocket: c.pocket,
        railPoint: c.railPoint,
        aimPoint: c.aimPoint,
        power: c.power,
        difficulty: c.difficulty,
      }
    }
  }
  return null
}

/** 诊断：几何候选数与最优难度（harness 用） */
export function bankStats(dctx: DecisionContext): {
  count: number
  best: number | null
} {
  const c = enumerateBanks(dctx)
  return { count: c.length, best: c.length ? c[0].difficulty : null }
}
