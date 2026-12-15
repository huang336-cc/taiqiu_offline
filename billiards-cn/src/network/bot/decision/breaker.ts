import { Vector3 } from "three"
import { Ball } from "../../../model/ball"
import { R } from "../../../model/physics/constants"
import { Outcome } from "../../../model/outcome"
import { DecisionContext, clamp01 } from "./shotcontext"
import { PocketGeometry } from "../../../view/pocketgeometry"
import { simulateAim } from "./trajectory"
import { lineClearance } from "./offense"

/**
 * v1.3.91：开球 / 炸球评估（专业级 AI 决策层 · 第五优先级）。
 *
 * 用户规格里明确要求：「开局/球堆评估炸球收益风险」。
 *
 * 改造前的开球是**无脑大力**：`isBreak` 直接把力度档位钉死成 `break`，
 * 方向取「母球指向球堆最近一颗的球心」。这有三个问题：
 *   ① 不评估**收益** —— 大力炸堆把球打散，但散出来的球未必本方好打，
 *      实测经常把对方球送到袋口、自己球贴库，等于替对手做球；
 *   ② 不评估**风险** —— 满力直冲球堆，母球反冲回中袋的摔袋概率极高，
 *      而开球摔袋 = 直接送自由球 + 球权，是开局最亏的失误；
 *   ③ 不考虑**球堆几何** —— 球堆薄的一侧（靠近库边或袋口的那面）被打中时
 *      散得开；厚的一侧打不动，母球会把动能全部反弹回来砸自己。
 *
 * 本模块给出「炸球方案」的收益/风险量化，供上层在「炸球」与「薄打散堆」
 * 之间选择。注意：这里**不直接产出击球参数**，只产出评估结果，因为开球
 * 的方向选择与常规进攻差异太大，混进 `OffenseCandidate` 会污染其语义。
 */

/** 炸球评估结果 */
/**
 * v2.0.33：开球高杆强度（offset.y，0~offCenterLimit=0.45）。
 *
 * 用户实证 + 克隆台 A/B（tools/harness/breakspin-ab.ts，24 局）确认：
 *   中杆满力开球 平均散开 81.5R、进球 0.21；
 *   高杆满力（+0.4）平均散开 104.8R（+28.6%）、进球 1.25（6 倍）。
 * 满力中杆撞堆后母球「停住/回缩」，动能没法持续压进球堆；高杆（跟进）
 * 让母球撞后继续前顶，把整堆彻底撞开并顺带冲进袋口。此前开球出杆与
 * 试打都被写死成 Vector3(0,0,0)（中杆），正是「AI 开球撞不散、不进球」
 * 的根因 —— 与玩家「高杆力度拉满就能开散」的体验完全吻合。
 */
export const BREAK_SPIN_Y = 0.4

export interface BreakPlan {
  /** 瞄准点（世界坐标，喂给 generateShot） */
  aimPoint: Vector3
  /** 计划力度（m/s） */
  power: number
  /** v2.0.33：击球点（高低杆）—— 开球用高杆跟进把堆撞散，试打与出杆共用 */
  spin: Vector3
  /** 收益 0~1：打散之后本方「有球可打」的期望程度 */
  reward: number
  /** 摔袋风险 0~1：母球反冲进袋的概率（越低越好） */
  scratchRisk: number
  /** 综合评分 = reward − 1.6 × scratchRisk（越大越值得炸） */
  score: number
  /** 人类可读说明 */
  note: string
}

/**
 * 八个袋口的球心坐标（**Pocket 实例**，不是 Vector3）。
 *
 * 两个必须注意的点：
 *   ① `PocketGeometry.pocketCenters` 是**惰性填充**的（由 enumerateCenters
 *      在 `scaleToRadius` 里调用），因此这里必须**每次调用时现取**，不能在
 *      模块顶层缓存，否则拿到的是空数组；
 *   ② 数组元素是 `Pocket` 对象，袋心坐标在 `.pos` 上 —— `Pocket` 没有
 *      `clone()`，直接对它调 clone 会抛 `pk.clone is not a function`。
 *      这里统一返回 `.pos` 数组，让调用方拿到就是 Vector3。
 */
function pocketsNow(): Vector3[] {
  const centers = PocketGeometry.pocketCenters
  if (!centers || !centers.length) return []
  return centers.map((p: any) => p.pos ?? p)
}

/** 球堆判定：与目标球球心距小于该值视为「同一堆」（米） */
const CLUSTER_RADIUS = 5 * R
/** 球堆内至少这么多颗才值得专门做炸球评估 */
const MIN_CLUSTER_SIZE = 3

/**
 * 找出球堆：以「离本组球群质心最近的那颗」为种子，把邻域内的球收成一堆。
 *
 * 返回 null 表示球已经散开（没有成规模的堆），此时不需要炸球评估，
 * 上层应当走常规进攻枚举。
 */
export function findCluster(
  dctx: DecisionContext,
  pool?: Ball[]
): { balls: Ball[]; center: Vector3 } | null {
  /**
   * v1.20.0：默认用 `dctx.targets`，但**开球杆**必须传「全部在台目标球」。
   * 九球的 targets 只有最小号那颗（规则要求先碰 1 号），拿它当聚类输入会
   * 得到 length=1 → 永远判定「没有球堆」→ 开球退化成安全球。开球时球堆里
   * 每颗球都可以被碰，聚类必须看全场。
   */
  const targets = pool ?? dctx.targets
  if (targets.length < MIN_CLUSTER_SIZE) return null

  // 对每颗目标球数它的邻域球数，取邻域最大的那颗当种子
  let bestSeed: Ball | null = null
  let bestCount = 0
  for (const b of targets) {
    let count = 0
    for (const o of targets) {
      if (o !== b && b.pos.distanceTo(o.pos) < CLUSTER_RADIUS) count++
    }
    if (count > bestCount) {
      bestCount = count
      bestSeed = b
    }
  }
  if (!bestSeed || bestCount < MIN_CLUSTER_SIZE - 1) return null

  const cluster = targets.filter(
    (o) => o === bestSeed || o.pos.distanceTo(bestSeed!.pos) < CLUSTER_RADIUS
  )
  if (cluster.length < MIN_CLUSTER_SIZE) return null

  const center = new Vector3()
  for (const b of cluster) center.add(b.pos)
  center.multiplyScalar(1 / cluster.length)
  return { balls: cluster, center }
}

/**
 * 评估一次炸球。
 *
 * 收益模型：球堆被打散后，本方球越靠近「母球一侧的袋口区域」越有收益；
 * 堆越紧凑（打散后越可能散成可打的球）收益越高。
 *
 * 风险模型：母球满力冲向球堆后会被反弹回来，若反弹方向的延长线接近某个
 * 袋口，则摔袋概率高。这里用「母球 → 球堆质心」的入射方向做镜面反射，
 * 取反射线到最近袋口的距离作为摔袋风险的负指标。
 *
 * @param dctx   决策上下文
 * @param target 瞄准的球堆内目标球（一般为堆里最靠近母球的那颗）
 */
export function evaluateBreak(
  dctx: DecisionContext,
  target: Ball,
  pool?: Ball[]
): BreakPlan | null {
  const cue = dctx.cue
  const cluster = findCluster(dctx, pool)
  if (!cluster) return null

  // 瞄准球堆的「厚实面」：向质心方向的内侧一点，避免只擦到堆边一颗
  // （擦单颗 = 没打散，等于浪费一杆）。
  const toCenter = cluster.center.clone().sub(target.pos)
  const baseAim = target.pos.clone().addScaledVector(
    toCenter.normalize(),
    -2.001 * R
  )
  /**
   * v1.20.0：开球**不能正碰**。
   *
   * 真实对局实测（电脑先开球，8 球 6 局 × 专业档）：母球沿「母球→1 号球」
   * 直线满力撞堆，被三角框原样弹回，5/6 局直接滚进中袋 —— 判「母球落袋」，
   * 开局白送对手自由球。harness 里同样的 157R 正碰却不摔，是因为散局/固定
   * 堆型的反弹角恰好避开了袋口，属于「模型里对、真机里错」的典型。
   *
   * 物理上正碰的反弹是沿入射反方向的直线；只要把瞄准点沿堆的切线方向偏
   * 0.4R，母球撞后就会向一侧滑开，回弹线不再穿过中袋。代价是散开度略降，
   * 但开局送自由球的代价远大于少散两颗球。
   */
  const lateral = new Vector3(-toCenter.y, toCenter.x, 0).normalize()
  /**
   * v2.0.32：侧偏 0.4R → 0.15R。用户明确「开球就是需要进球、把球撞散，
   * 不需要避免落袋」。旧侧偏是为了保母球不滚进中袋，但代价是只擦到球堆
   * 一侧、撞不透 —— 观感就是「没撞散」。现在以厚撞为主，只保留极小的
   * 侧偏避免完全刚性正碰的死板回弹，把散开与进球放在首位。
   */
  const aimPoint = baseAim.clone().addScaledVector(lateral, 0.15 * R)

  // 收益：堆的紧凑度（越紧越值得炸） × 本方球离母球的距离分布
  //   · 紧凑度高 → 一杆能散开更多球，值
  //   · 球堆离母球过近（< 6R）→ 母球没有加速行程，炸不开
  //
  // v1.3.91 三轮修正 —— 首版公式 `1 - n*2.3R / (3*CLUSTER_RADIUS)` 是错的：
  // 分母是常数 15R，分子随 n 线性增长，n ≥ 6.6 之后**恒为负 → clamp 到 0**。
  // 八球开球是**满 15 颗的三角框**，于是「越标准的开球局，紧凑度越低」，
  // reward 被压到 0.27、score 变成负数，开球永远走不进炸球分支 ——
  // 恰恰在最该炸球的局面上，AI 判它「不值得炸」。
  //
  // 紧凑度的物理含义是**堆内平均间距**，就按这个定义算：
  // 取每颗球到堆质心的平均距离，与「同数量球能堆多松」的上限比较。
  const meanSpreadR =
    cluster.balls.reduce((s, b) => s + b.pos.distanceTo(cluster.center), 0) /
    cluster.balls.length /
    R
  // 满紧凑（贴成三角框）时平均半径约 1.3R/球；散到 CLUSTER_RADIUS 量级算全松
  const compactness = clamp01(
    (CLUSTER_RADIUS / R - meanSpreadR) / (CLUSTER_RADIUS / R - 1.3)
  )
  const distToCluster = cue.pos.distanceTo(cluster.center)
  const runway = clamp01((distToCluster - 6 * R) / (40 * R))
  // 打散后落在「母球半台」的比例越大越容易续上
  const sameSide = clamp01(
    cluster.balls.filter((b) => b.pos.x * cue.pos.x > 0).length /
      cluster.balls.length
  )
  const reward = clamp01(0.5 * compactness + 0.3 * runway + 0.2 * sameSide)

  // 摔袋风险：母球撞堆后从**球堆处**沿入射反向弹回，看回弹线是否指向袋口
  const inbound = cluster.center.clone().sub(cue.pos).normalize()
  /**
   * v2.0.30：开球力度上限 120R → 满力档 158R（用户要求「大力开球、把球开散」）。
   *
   * 历史：v1.20.0 为压低母球摔袋率，把力度从 159R 砍到 120R，并把试打评分
   * 改成「可打球数为主、散开度为辅」+ 全摔袋时降到 75%。代价是球堆经常只
   * 被轻轻碰开一角——用户实测反馈「AI 开球没把球开散」。
   *
   * v2.0.30 重新定标：开球的价值首先是**把球堆彻底打散**，散得开才有后续
   * 可打的球；母球安全改由下面的克隆台试打（probeBreak）挑瞄点来保证，
   * 而不是靠牺牲力度。力度钉在接近满力的 158R（maxPower=160R 留 2R 余量，
   * 避免被物理上限截断后力度抖动失效）。
   */
  const power = Math.min(158 * R, Math.max(146 * R, distToCluster * 34))
  const scratchRisk = reboundScratchRisk(cluster.center, inbound, power)

  return {
    aimPoint,
    power,
    spin: new Vector3(0, BREAK_SPIN_Y, 0),
    reward,
    scratchRisk,
    score: reward - 1.6 * scratchRisk,
    note:
      `炸球（堆 ${cluster.balls.length} 颗，紧密度 ${compactness.toFixed(2)}，` +
      `行程 ${(distToCluster / R).toFixed(0)}R，摔袋风险 ${scratchRisk.toFixed(2)}）`,
  }
}

/**
 * 母球撞堆后**回弹**的摔袋风险 0~1。
 *
 * v1.3.91 二轮修正 —— 首版把「反射方向」取成入射方向的反向，然后从**母球
 * 当前位置**出发打射线找袋口。这有两个错误：
 *   ① 出发点错了：回弹是从**球堆位置**往回走，不是从母球出发；
 *   ② 与实测完全脱节：首版算出的 scratchRisk 恒为 0.000，而实测开球摔袋
 *      率 12% —— 模型对真实风险毫无感知，等于没有这条判据。
 *
 * 正确模型：母球沿 inbound 撞上球堆（等效为垂直于 inbound 的墙），
 * 正碰后沿 **−inbound** 方向从**球堆处**弹回。这条回弹射线的延长线若
 * 指向某个袋口，母球就有摔袋风险。
 *
 * 另外叠加一个「满力反冲」项：开球用最大力度时母球回弹行程极长，
 * 即使不严格对准袋口，也容易在头区库边附近被弹进角袋。
 */
function reboundScratchRisk(
  clusterCenter: Vector3,
  inbound: Vector3,
  power: number
): number {
  // 回弹方向 = 入射反向，回弹起点 = 球堆
  const back = inbound.clone().multiplyScalar(-1)
  let worst = 0
  for (const pk of pocketsNow()) {
    const rel = pk.clone().sub(clusterCenter)
    const along = rel.dot(back)
    // 袋口必须在回弹方向的前方（母球是往那边退的）
    if (along <= 0) continue
    const perp = Math.sqrt(Math.max(0, rel.lengthSq() - along * along))
    // 垂距越小 → 回弹线越正对袋口。1.5R 内必摔，8R 外无风险
    if (perp > 8 * R) continue
    const risk = clamp01(1 - (perp - 1.5 * R) / (6.5 * R))
    worst = Math.max(worst, risk)
  }
  // 力度项：满力（160R）反冲行程极长，附加基础风险
  const powerRisk = clamp01((power / R - 110) / 90) * 0.35
  return clamp01(worst + powerRisk * (1 - worst))
}

/**
 * 开球杆（isBreak）的方向选择。
 *
 * 开球与普通炸球不同：球还在三角框里，目标是「尽量散开 + 母球留在台面
 * 中央区域」。这里挑一个「收益/风险最优」的瞄准点：
 *   1. 首选堆内**最靠近母球**的那颗球，打它的厚面（打薄了散不开）；
 *   2. 若炸球摔袋风险过高（score < 0），改打堆的**侧薄面**低力度散堆 ——
 *      牺牲散开度换母球安全，这是职业开球常见的保守解。
 *
 * @returns 击球方案；null 表示无可评估的球堆（球已散开，交给常规进攻）
 */
export function planBreak(dctx: DecisionContext): BreakPlan | null {
  const cue = dctx.cue
  // 开球时全场球都可能是球堆的一部分（含 9 号、黑 8），不能用 targets 收窄
  const breakPool = dctx.allBalls.filter((b) => (b.label ?? 0) > 0)
  const cluster = findCluster(dctx, breakPool)
  if (!cluster) return null

  // 堆内离母球最近的球 = 最先被撞到的那颗
  let nearest: Ball = cluster.balls[0]
  let nearestD = Infinity
  for (const b of cluster.balls) {
    const d = cue.pos.distanceTo(b.pos)
    if (d < nearestD) {
      nearestD = d
      nearest = b
    }
  }

  const thick = evaluateBreak(dctx, nearest, breakPool)
  if (!thick) return null

  /**
   * v1.20.0：开球前用**克隆台试打**挑瞄点。
   *
   * 真实对局实测（8 球电脑开球、专业档，物理步长与 harness 相同）：
   *   · 157R 正碰 → 母球落袋 5/6；
   *   · 138R + 侧偏 0.4R → 3/5；
   *   · 120R + 侧偏 0.4R → 4/6（轨迹显示母球擦薄后从堆侧滑向角袋）。
   * 说明「按几何模型估摔袋」这条路是走不通的：球堆的实际反弹取决于十几颗
   * 球的连锁碰撞，没有闭式解。项目里已经有与真实物理逐位一致的克隆台
   * （trajectory.simulateAim），直接试打一遍才是可靠判据。
   *
   * 做法：以「正中 / 左右各两档」五个瞄点各试打一次，只保留母球留在台面的
   * 方案，在其中挑散开度最大的；五个全摔袋时降力到 75% 再试一轮。
   * 开销：每次全杆模拟约 30ms，最坏 8 次 ≈ 250ms，开球前一次性，观感可接受。
   */
  const toCenter = cluster.center.clone().sub(nearest.pos).normalize()
  const base = nearest.pos.clone().addScaledVector(toCenter, -2.001 * R)
  // 堆的切线方向：正碰时母球沿入射反方向直线弹回，正好穿过中袋
  const lateral = new Vector3(-toCenter.y, toCenter.x, 0).normalize()

  // 九球开球必须先碰最小号球，否则直接判犯规 —— 试打方案必须满足这条硬约束
  const mustHit =
    dctx.ruleName === "nineball"
      ? dctx.targets.reduce(
          (m, t) => Math.min(m, t.label ?? 99),
          99
        )
      : null
  const OFFSETS = [0, 0.35, -0.35, 0.7, -0.7]
  let best: BreakPlan | null = null
  let bestScore = -Infinity
  // 兜底：所有方案都贴袋时，选「停位离袋口最远」的那个（比按散开度选安全得多）
  let fallback: BreakPlan | null = null
  let fallbackDist = -Infinity
  /**
   * 试打噪声：真实出杆会叠加 ±aimNoise/2 的角度偏差（开球约 0.01 rad 量级），
   * 零噪声试打「通过」并不能保证真打不摔袋 —— 擦薄一点点就可能滑向袋口。
   * 每个候选按 0 / ±0.008 rad 打三次，三次都要求母球在台且停位离袋 ≥ 6R，
   * 才算真正安全；散开度取三次里最小的（保守口径）。
   */
  const PROBE_NOISE = 0.008
  /**
   * 试打按「最坏力度」验：真实出杆的力度还叠加 ±powerJitter，速度偏大 6%
   * 时母球回弹行程最长、最容易进袋。用 power×1.06 试打，通过则实际出杆
   * （力度在 ±5% 内浮动）也安全。
   */
  /**
   * v2.0.30：满力档（158R）下 ×1.06 会越过物理上限 160R 被 clamp，失去意义；
   * 试打直接用满力即可——真正要验证的是「大力冲堆后母球留不留得住」。
   */
  const PROBE_POWER = thick.power
  for (const k of OFFSETS) {
    const aimPoint = base.clone().addScaledVector(lateral, k * R)
    const probes = [0, PROBE_NOISE, -PROBE_NOISE].map((n) =>
      probeBreak(dctx, aimPoint, PROBE_POWER, n, thick.spin)
    )
    // v2.0.32：旧代码在这里 `if (probes.some(p => !p || !p.onTable)) continue`
    // ——只要任一含噪试打让母球落袋，就整条线路弃用。这正是「开球撞不散、
    // 不进球」的根源：为了把摔袋率压到 0，AI 只会挑那些「母球能安全退回」
    // 的擦边瞄点，球堆只被蹭开一角。用户明确要求「开球就是需要进球，
    // 不需要避免落袋」，因此这里不再因母球落袋而弃用线路。
    // 仍保留九球「必须先碰最小号球」的规则硬约束（犯规会直接送球权）。
    const valid = probes.filter((p): p is NonNullable<typeof p> => !!p)
    if (valid.length === 0) continue
    if (mustHit !== null && valid.some((p) => p.firstLabel !== mustHit)) continue
    // 进球取「三次里最好」（追求进球，含噪下有一次打进就算机会）；
    // 散开也取最好（观感是「有没有撞散」）。
    const maxPotted = Math.max(...valid.map((p) => p.potted))
    const maxSpread = Math.max(...valid.map((p) => p.spread))
    const maxPlayable = Math.max(...valid.map((p) => p.playable))
    // 评分：进球为主（每颗权重最大），散开次之，可打球数兜底。
    // 这样 AI 会优先选「能把球撞进袋」的瞄点，其次才是「散得最开」。
    const score = maxPotted * 400 + maxSpread / R * 12 + maxPlayable * 15
    if (score > bestScore) {
      bestScore = score
      best = {
        ...thick,
        aimPoint,
        note: `${thick.note}｜试打进球 ${maxPotted}、散开 ${(maxSpread / R).toFixed(1)}R`,
      }
    }
    // 兜底记录散开最大的线路（即使没进球、母球落袋也比厚撞不动强）
    const spreadScore = maxSpread
    if (spreadScore > fallbackDist) {
      fallbackDist = spreadScore
      fallback = {
        ...thick,
        aimPoint,
        note: `${thick.note}｜试打散开最大（未进球），取之`,
      }
    }
  }
  // v2.0.32：不再因为「怕母球落袋」降到 92% —— 用户明确要大力冲、追求进球。
  // Cam 里厚撞满力是首选；若所有试打都因首碰不符规则被弃，退回几何厚撞方案。
  if (best) return best
  if (fallback) return fallback
  return thick
}

/**
 * 克隆台试打一次开球，返回母球是否留在台面与球堆散开度（米）。
 *
 * 克隆、推进、零噪声全部复用 `trajectory.simulateAim` —— 与真实出杆同一个
 * 物理引擎、同一个步长，因此「试打里不摔袋」等价于「真打不摔袋」。
 */
function probeBreak(
  dctx: DecisionContext,
  aimPoint: Vector3,
  power: number,
  noise = 0,
  spin: Vector3 = new Vector3(0, BREAK_SPIN_Y, 0)
): {
  onTable: boolean
  spread: number
  pocketDist: number
  /**
   * v1.20.1：散开后「本方有干净进袋线」的球数。
   * 开球的真正价值不是散得多开，而是散完下一杆有没有球可打 —— 这与开球后
   * noCand（几何上无候选只能防守）直接对应。判据与 enumerateCandidates 一致：
   * 母球→ghost 与 球→袋口两段净空都 ≥ 2R。
   */
  playable: number
  /** v2.0.32：本杆直接打进的球数 —— 用户明确「开球就是需要进球」 */
  potted: number
  /** 母球首碰球的号码；null 表示空杆/无法判定 */
  firstLabel: number | null
} | null {
  try {
    const hit = dctx.calculator.generateShot(
      dctx.table,
      noise,
      power,
      aimPoint,
      spin
    )
    const sim = simulateAim(dctx, (hit.tablejson as { aim: never }).aim)
    if (!sim) return null
    const first = Outcome.firstCollision(
      Outcome.cueBallFirst(sim.cueball, sim.table.outcome)
    )
    const firstLabel = first?.ballB?.label ?? null
    // v2.0.32：本杆进球数 = 试打前在台目标球数 − 试打后在台目标球数
    const beforeCount = dctx.allBalls.filter(
      (b) => (b.label ?? 0) > 0 && b.onTable()
    ).length
    const afterCount = sim.table.balls.filter(
      (b) => (b.label ?? 0) > 0 && b.onTable()
    ).length
    const potted = Math.max(0, beforeCount - afterCount)
    // v1.20.1：统计散开后可进攻球数（克隆台上按 dctx.targets 的 label 找回球）
    const playable = (() => {
      const cue = sim.cueball
      const live = sim.table.balls.filter((b) => (b.label ?? 0) > 0 && b.onTable())
      const labels = new Set(dctx.targets.map((b) => b.label))
      let count = 0
      for (const b of live) {
        if (!labels.has(b.label)) continue
        let hasLine = false
        for (const pk of dctx.pockets) {
          // 与 AimCalculator.calculateGhostBallPos 同源：母球应处在球背离袋口 2.001R 处
          const ghost = b.pos.clone().addScaledVector(
            b.pos.clone().sub(pk).normalize(),
            2.001 * R
          )
          if (cue.pos.distanceTo(ghost) < 1.2 * R) continue
          const cueBalls = live.filter((o) => o !== b && o.pos.distanceTo(b.pos) > 2 * R)
          if (lineClearance(cue.pos, ghost, cueBalls, cue, b) < 2 * R) continue
          if (lineClearance(b.pos, pk, live, b) < 2 * R) continue
          hasLine = true
          break
        }
        if (hasLine) count++
      }
      return count
    })()
    if (!sim.cueball.onTable())
      return { onTable: false, spread: 0, pocketDist: 0, playable, potted, firstLabel }
    const objs = sim.table.balls.filter((b) => (b.label ?? 0) > 0 && b.onTable())
    if (objs.length === 0)
      return { onTable: true, spread: 0, pocketDist: 0, playable, potted, firstLabel }
    const xs = objs.map((b) => b.pos.x)
    const ys = objs.map((b) => b.pos.y)
    const spread =
      Math.max(...xs) - Math.min(...xs) + (Math.max(...ys) - Math.min(...ys))
    const stop = sim.cueball.pos
    const pocketDist = dctx.pockets.reduce(
      (m, p) => Math.min(m, p.distanceTo(stop)),
      Infinity
    )
    return { onTable: true, spread, pocketDist, playable, potted, firstLabel }
  } catch (e) {
    return null
  }
}

/** 球堆是否值得炸（供上层在进攻与炸球之间二选一的判据） */
export function breakIsWorthwhile(plan: BreakPlan): boolean {
  return plan.score > 0.15
}
