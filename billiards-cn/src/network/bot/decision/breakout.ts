import { Vector3 } from "three"
import { Ball } from "../../../model/ball"
import { Table } from "../../../model/table"
import { R } from "../../../model/physics/constants"
import { Cue } from "../../../view/cue"
import { Outcome, OutcomeType } from "../../../model/outcome"
import { DecisionContext } from "./shotcontext"
import { enumerateCandidates, lineClearance } from "./offense"

/**
 * v1.19.1：破堆（K 球 / breakout）—— 专业档处理「球堆死局」的核心手段。
 *
 * ## 为什么必须做
 *
 * 真实开球局面下的对局级实测（`botmatch --pro --rack`，40 局）：
 *   进攻杆 57% / 防守杆 36% / **完全无候选 40.3%/杆**
 * 也就是说每 5 杆里有 2 杆，AI 连一颗「几何上能打进」的球都枚举不出来，
 * 只能走防守池（贴球 / 斯诺克 / 推远 / 解球）。观感就是：
 *   「电脑不会打球，一直在台面上轻轻推来推去。」
 *
 * 而职业选手面对同样的局面根本不会去防守 —— 他会**主动把球堆打开**：
 * 用母球厚撞堆里本方那颗球，把它撞散，下一杆就有球可打了。
 * 这不是花活，是清台的基本功：球是打散的，不是等散的。
 *
 * ## 做法
 *
 * 对每颗「本方 + 在堆里 + 母球直线可达」的球，在**克隆台**上用真实物理
 * 试打一杆（与玩家同一套 `generateShot` / `hit` / `advance`），然后回答
 * 三个问题：
 *   ① 首撞是不是这颗合法目标？（合法性，犯规的 AI 比不进球更糟）
 *   ② 母球有没有落袋 / 停在袋口？（破堆最常见的翻车方式）
 *   ③ **撞完之后，本方还有几颗球能直接打进？**（收益，这是唯一有用的指标）
 *
 * 只用「撞后可直接打进的候选数」排序，不猜「散得开不开」这种主观量 ——
 * 因为前者才是下一杆真的能不能继续打的判据。
 *
 * 成本：每颗候选球一次完整物理模拟（毫秒级）。堆内本方球通常 2~4 颗，
 * 且只在「无候选」时才调用，对思考时间无感。
 */

const STEP = 0.001953125
const MAX_STEPS = 200000
/** 球堆判定半径：与目标球心距小于该值即视为「同一堆」 */
const CLUSTER_RADIUS = 2.6 * R
/** 除自己之外，堆里至少还要有几颗球才值得破 */
const MIN_CLUSTER_NEIGHBOURS = 2
/** 破堆力度：中力上界，够撞散、又不至于让母球满台乱飞 */
const BREAKOUT_POWER = 78 * R
/** 撞后评估「有球可打」的切角余弦下限（宽松口径，只问「有没有机会」） */
const POST_MIN_CUT_COS = 0.2

export interface BreakoutPlan {
  /** 首撞的本方球 */
  target: Ball
  /** 瞄准点（球心，或朝堆心偏一点） */
  aimPoint: Vector3
  /** 出杆速度（m/s） */
  power: number
  /** 撞后本方「可直接打进」的候选数（越大越好） */
  gain: number
  /** 撞后母球离最近袋口的距离（米），越小越危险 */
  cuePocketDist: number
  /** 撞后是否有本方球直接进袋（有则更优） */
  potted: boolean
  /** 首撞是否确为这颗目标球 */
  legal: boolean
  /** 球堆规模（含自己） */
  clusterSize: number
}

/** 克隆一张只含在台球的临时台（母球必须是 balls[0]） */
function cloneOnTable(ctx: DecisionContext): { table: Table; cue: Ball } {
  const src = ctx.table.balls.filter((b: Ball) => b.onTable())
  // 母球排第一：Table 的 cueball 约定 + 所有碰撞逻辑都按 balls[0] 取母球
  const ordered = [ctx.cue, ...src.filter((b) => b !== ctx.cue)]
  const clones = ordered.map((b: Ball) => {
    const nb = new Ball(b.pos.clone(), undefined, b.label)
    nb.setStationary()
    return nb
  })
  const table = new Table(clones)
  table.cue = new Cue()
  table.cueball = clones[0]
  return { table, cue: clones[0] }
}

/**
 * 评估一杆破堆。
 *
 * @returns 计划（含撞后收益）；物理异常或不合法时返回 null
 */
function evaluateBreakout(
  dctx: DecisionContext,
  target: Ball,
  aimPoint: Vector3,
  power: number,
  clusterSize: number
): BreakoutPlan | null {
  try {
    const { table, cue } = cloneOnTable(dctx)
    const targetClone = table.balls.find((b) => b.label === target.label)
    if (!targetClone) return null

    table.outcome = []
    const hit = dctx.calculator.generateShot(
      table,
      0, // 无噪声：评估的是「计划那一杆」
      power,
      aimPoint.clone(),
      new Vector3(0, 0, 0)
    )
    table.cue!.aim = (hit.tablejson as { aim: never }).aim
    table.cue!.hit(cue)
    let guard = 0
    while (!table.allStationary() && guard++ < MAX_STEPS) table.advance(STEP)
    if (guard >= MAX_STEPS) return null

    // ① 首撞必须是这颗目标球（犯规的杆再「有效」也不能要）
    const cueHits = table.outcome.filter(
      (o) =>
        o.type === OutcomeType.Collision &&
        (o.ballA === cue || o.ballB === cue)
    )
    if (cueHits.length === 0) return null
    const first =
      cueHits[0].ballA === cue ? cueHits[0].ballB : cueHits[0].ballA
    if (first?.label !== target.label) return null

    // ② 母球落袋 = 直接送自由球，破堆也不接受
    if (!cue.onTable()) return null
    let cuePocketDist = Infinity
    for (const p of dctx.pockets) {
      cuePocketDist = Math.min(cuePocketDist, cue.pos.distanceTo(p))
    }

    // ③ 撞后收益：本方还剩几颗球能直接打进
    const mine = table.balls.filter(
      (b) =>
        b.onTable() &&
        b !== cue &&
        dctx.targets.some((t) => t.label === b.label)
    )
    const potted = Outcome.pots(table.outcome).some(
      (b) =>
        b !== cue && dctx.targets.some((t) => t.label === (b.label ?? -1))
    )
    let gain = 0
    if (mine.length > 0) {
      const virtualCtx: DecisionContext = {
        ...dctx,
        cue,
        targets: mine,
        allBalls: table.balls.filter((b) => b.onTable() && b !== cue),
      }
      gain = enumerateCandidates(virtualCtx, POST_MIN_CUT_COS).length
    }

    return {
      target,
      aimPoint,
      power,
      gain,
      cuePocketDist,
      potted,
      legal: true,
      clusterSize,
    }
  } catch {
    return null
  }
}

/**
 * 规划一杆破堆。
 *
 * 只在「本方一颗球都打不进」时调用（见 professional.ts 的无候选分支）——
 * 有球可打时优先进球，不该为了开堆放弃进攻。
 *
 * 排序规则（职业选手的直觉，但全部用可量化的量表达）：
 *   1. 撞后能直接上手打的球越多越好（gain）
 *   2. 撞后母球离袋越远越安全（避免破完就摔袋送自由球）
 *   3. 撞进一颗球是额外奖励
 */
export function planBreakout(dctx: DecisionContext): BreakoutPlan | null {
  let best: BreakoutPlan | null = null
  for (const { plan } of scanBreakouts(dctx)) {
    if (!plan) continue
    if (!best) {
      best = plan
      continue
    }
    if (score(plan) > score(best)) best = plan
  }
  return best
}

/** 破堆排序分：撞后能打的球数为主，其次安全度与顺手进球 */
function score(p: BreakoutPlan): number {
  return p.gain * 2 + (p.potted ? 1.5 : 0) + Math.min(2, p.cuePocketDist / (6 * R))
}

/**
 * 诊断入口（harness 专用）：逐颗目标球返回「能不能破堆 / 卡在哪一步」。
 * 生产路径不调用。
 */
export function diagnoseBreakout(dctx: DecisionContext): string[] {
  return scanBreakouts(dctx).map((s) => s.reason)
}

interface ScanItem {
  plan: BreakoutPlan | null
  reason: string
}

/**
 * 遍历所有「本方 + 在堆里 + 母球可达」的球，逐个用克隆台试打评估。
 * 每个目标球产出一条 ScanItem（plan 为 null 时 reason 说明卡点）。
 */
function scanBreakouts(dctx: DecisionContext): ScanItem[] {
  const out: ScanItem[] = []

  for (const target of dctx.targets) {
    // 堆判定：身边（除自己）至少 MIN_CLUSTER_NEIGHBOURS 颗球
    const neighbours = dctx.allBalls.filter(
      (b) => b !== target && b.pos.distanceTo(target.pos) < CLUSTER_RADIUS
    )
    if (neighbours.length < MIN_CLUSTER_NEIGHBOURS) {
      out.push({ plan: null, reason: "noCluster" })
      continue
    }

    // 母球直线必须打得过去（被挡死时破堆必空杆 → 交给防守/解球）
    const clr = lineClearance(dctx.cue.pos, target.pos, dctx.allBalls, dctx.cue, target)
    if (clr < 2 * R) {
      out.push({ plan: null, reason: "blocked" })
      continue
    }

    // 瞄准点：球心朝堆心偏 0.18R —— 打厚一点，让堆整个受力方向朝散开，
    // 而不是只把外面这一颗薄薄切走（薄切是「蹭一下」，堆不动）
    const center = new Vector3()
    for (const b of neighbours) center.add(b.pos)
    center.multiplyScalar(1 / neighbours.length)
    const towardCluster = center.clone().sub(target.pos)
    const aimPoint = target.pos.clone()
    if (towardCluster.length() > 1e-6) {
      aimPoint.addScaledVector(towardCluster.normalize(), 0.18 * R)
    }

    const plan = evaluateBreakout(
      dctx,
      target,
      aimPoint,
      BREAKOUT_POWER,
      neighbours.length + 1
    )
    if (!plan) {
      out.push({ plan: null, reason: "illegalOrScratch" })
      continue
    }
    // 撞完还是没球可打 → 白送一杆，不算有效破堆
    if (plan.gain <= 0) {
      out.push({ plan: null, reason: "noGain" })
      continue
    }
    out.push({ plan, reason: "ok" })
  }

  return out
}
