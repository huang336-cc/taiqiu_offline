import { Vector3 } from "three"
import { Ball } from "../../../model/ball"
import { Table } from "../../../model/table"
import { R } from "../../../model/physics/constants"
import { Cue } from "../../../view/cue"
import { Outcome, OutcomeType } from "../../../model/outcome"
import { TableGeometry } from "../../../view/tablegeometry"
import { DecisionContext, clamp01 } from "./shotcontext"
import { lineClearance, distToRail } from "./offense"

/**
 * v1.19.1：组合球（combo / 接力球）—— 专业档在「有球散着但全都打不进」时的解法。
 *
 * ## 数据从哪来
 *
 * `botmatch --pro --rack` 40 局实测：**无候选 57%**。把破堆诊断接进去看
 * 根因分布（`breakoutdiag`）：
 *     noCluster 64 次 / blocked 13 / noGain 2 / illegalOrScratch 2
 * 也就是绝大多数「一颗球都打不进」的局面里，**球其实已经散开了**，只是
 * 每一颗球都缺少一条干净的「母球→球→袋口」直线（被别的球挡、贴库、角度太薄）。
 *
 * 破堆只能解决球挤在一起的情况（占 1/5），剩下 4/5 要靠组合球与翻袋。
 * 职业选手在这种局面下的第一选择就是组合球：让本方另一颗球当「桥」，
 * 把被挡的目标球撞进袋 —— 刚体碰撞的方向由两球球心连线决定，物理上
 * 比翻袋（依赖库边弹性与入射角）可靠得多，所以优先级更高。
 *
 * ## 几何
 *
 * 目标球 A 要进袋 P：
 *   ① 先按 ghost 法求「桥球 B 撞上 A 时 B 的球心」  G_A = A − 2R·û(A→P)
 *   ② 再求「母球撞上 B 时母球的球心」              G_B = G_A − 2R·û(B→G_A)
 *   母球瞄准 G_B 即可。三段线路（母球→G_B、B→G_A、A→P）都必须无遮挡。
 *
 * ## 为什么必须用克隆台验一遍
 *
 * 几何只保证「方向对」，不保证「球真的进」：两段接力之后目标球的速度方向
 * 会被碰撞的厚薄、球台摩擦、轻微旋转改变，薄切时误差被放大得厉害。
 * 因此候选按几何难度排序后，取前几个在克隆台上**真打一遍**，只有目标球
 * 确实落袋、母球没落袋的那一杆才会被采用。宁可放弃组合球，也不打一杆
 * 「看起来像进攻、实际把球权送出去」的球。
 */

const STEP = 0.001953125
const MAX_STEPS = 200000
/** 桥球撞目标球的切角下限（太薄会把目标球切飞，进不了袋） */
const MIN_CUT_COS_A = 0.24
/** 母球撞桥球的切角下限 */
const MIN_CUT_COS_B = 0.22
/** 出杆力度：中力偏上，保证两段接力后目标球仍有速度进袋 */
const COMBO_POWER = 86 * R
/** 最多用克隆台验证几个候选（成本控制） */
const MAX_VERIFY = 5

export interface ComboPlan {
  /** 最终要进袋的目标球 */
  ball: Ball
  /** 当桥的本方球 */
  bridge: Ball
  /** 进哪个袋 */
  pocket: Vector3
  /** 母球瞄准点（B 的 ghost） */
  aimPoint: Vector3
  power: number
  /** 几何难度 0~1（越小越容易），用于排序与阈值判断 */
  difficulty: number
}

/** 点是否在球心可达区域内（留 0.05R 余量，与 offense 同口径） */
function insideTable(p: Vector3): boolean {
  return (
    Math.abs(p.x) <= TableGeometry.X - R * 0.05 &&
    Math.abs(p.y) <= TableGeometry.Y - R * 0.05
  )
}

interface GeomCandidate extends ComboPlan {
  /** 母球到 G_B 的距离（用于难度） */
  cueToGB: number
}

/** 纯几何枚举（不做物理验证），按难度升序返回 */
function enumerateCombos(dctx: DecisionContext): GeomCandidate[] {
  const out: GeomCandidate[] = []
  const cue = dctx.cue
  const cueCut = Math.max(0.12, dctx.profile.minCutCos - 0.15)

  for (const ball of dctx.targets) {
    for (const pocket of dctx.pockets) {
      const dirA = pocket.clone().sub(ball.pos)
      const distAP = dirA.length()
      if (distAP < 3 * R) continue
      dirA.multiplyScalar(1 / distAP)
      // A → P 必须畅通（目标球自己要能进）
      if (lineClearance(ball.pos, pocket, dctx.allBalls, ball) < 2 * R) continue

      const gA = ball.pos.clone().addScaledVector(dirA, -2 * R)
      if (!insideTable(gA)) continue

      for (const bridge of dctx.targets) {
        if (bridge === ball) continue
        // 桥球不能是黑 8（除非黑 8 本身是本杆目标）—— 用黑 8 做桥等于送它进袋
        if ((bridge.label ?? 0) === 8 && (ball.label ?? 0) !== 8) continue

        const toGA = gA.clone().sub(bridge.pos)
        const distBA = toGA.length()
        if (distBA < 3 * R) continue
        const dirB = toGA.multiplyScalar(1 / distBA)
        // B 撞 A 的切角
        if (dirB.dot(dirA) < MIN_CUT_COS_A) continue

        // B → G_A 畅通（排除 B 自己与 A：线段终点就在 A 的表面）
        if (
          lineClearance(bridge.pos, gA, dctx.allBalls, bridge, ball) < 2 * R
        )
          continue

        const gB = gA.clone().addScaledVector(dirB, -2 * R)
        if (!insideTable(gB)) continue
        const cueToGB = cue.pos.distanceTo(gB)
        if (cueToGB < 1.5 * R) continue
        const aimDir = gB.clone().sub(cue.pos).normalize()
        if (aimDir.dot(dirB) < MIN_CUT_COS_B) continue
        // 母球 → G_B 畅通（排除母球自己、桥球、目标球）
        if (
          lineClearance(cue.pos, gB, dctx.allBalls, cue, bridge, ball) < 2 * R
        )
          continue

        // 难度：两段切角 + 总路程 + 贴库
        const cutA = 1 - dirB.dot(dirA)
        const cutB = 1 - aimDir.dot(dirB)
        const total = cueToGB + distBA + distAP
        const distScore = clamp01(total / (TableGeometry.X * 2.2))
        const rail = Math.max(0, 1 - distToRail(ball.pos) / (3 * R)) * 0.15
        const difficulty = clamp01(
          0.3 + 0.34 * cutA + 0.22 * cutB + 0.3 * distScore + rail
        )
        // 太难就没意义（宁可防守）
        if (difficulty > (dctx.profile.offenseThreshold ?? 0.72)) continue
        if (aimDir.dot(dirB) < cueCut) continue

        out.push({
          ball,
          bridge,
          pocket,
          aimPoint: gB,
          power: COMBO_POWER,
          difficulty,
          cueToGB,
        })
      }
    }
  }

  out.sort((a, b) => a.difficulty - b.difficulty)
  return out
}

/**
 * 在克隆台上真打一遍，确认「目标球进袋 + 母球不落袋 + 首撞是桥球」。
 * 三者缺一不可，否则这一杆不是进攻而是送礼。
 */
function verifyCombo(
  dctx: DecisionContext,
  plan: ComboPlan,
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
    const ballClone = clones.find((b) => b.label === plan.ball.label)
    const bridgeClone = clones.find((b) => b.label === plan.bridge.label)
    if (!ballClone || !bridgeClone) return false

    table.outcome = []
    // v1.19.1：验证必须带**真实出杆噪声**，不能用零噪声。
    // 零噪声只能证明「几何对了」，而组合球对角度极其敏感：计划偏 0.2° 就
    // 打不进。用零噪声验证等于自欺 —— 选中的杆在真实出杆时照样丢。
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

    // 首撞必须是桥球（合法目标，且不是把别的球撞飞）
    const cueHits = table.outcome.filter(
      (o) =>
        o.type === OutcomeType.Collision &&
        (o.ballA === cue || o.ballB === cue)
    )
    if (cueHits.length === 0) return false
    const first = cueHits[0].ballA === cue ? cueHits[0].ballB : cueHits[0].ballA
    if (first?.label !== plan.bridge.label) return false
    // 母球落袋 = 犯规，不接受
    if (!cue.onTable()) return false
    // 目标球必须真的进袋
    return Outcome.pots(table.outcome).some(
      (b) => b.label === plan.ball.label
    )
  } catch {
    return false
  }
}

/**
 * 规划一杆组合球。没有可行解时返回 null（调用方转防守）。
 *
 * 只在「无候选」时调用：有直接可打的球时不该冒险打组合球。
 */
export function planCombo(dctx: DecisionContext): ComboPlan | null {
  const cands = enumerateCombos(dctx)
  // 噪声取「高难度倍率」的保守值：难度 0.6 时 errorBudget 约 ×2.6，
  // 组合球的难度也在这个量级，因此用 ×3 覆盖，宁可少用也不要用完就丢。
  const noise = dctx.profile.aimNoise * 3
  for (let i = 0; i < Math.min(cands.length, MAX_VERIFY); i++) {
    const c = cands[i]
    if (verifyCombo(dctx, c, noise) && verifyCombo(dctx, c, noise)) {
      return {
        ball: c.ball,
        bridge: c.bridge,
        pocket: c.pocket,
        aimPoint: c.aimPoint,
        power: c.power,
        difficulty: c.difficulty,
      }
    }
  }
  return null
}

/** 诊断：几何候选数量与最低难度（harness 用） */
export function comboStats(dctx: DecisionContext): {
  count: number
  best: number | null
} {
  const c = enumerateCombos(dctx)
  return { count: c.length, best: c.length ? c[0].difficulty : null }
}
