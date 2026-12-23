import { Vector3 } from "three"
import { R } from "../../../model/physics/constants"
import { Ball } from "../../../model/ball"
import { AimEvent } from "../../../events/aimevent"
import { HitEvent } from "../../../events/hitevent"
import { AimCalculator } from "../aimcalculator"
import { jitterPower } from "../difficulty"
import { TableGeometry } from "../../../view/tablegeometry"
// 副作用导入：安装「真实物理停位预测」钩子（幂等）。没有它
// `refineStopsPhysics` 会静默退回几何近似 —— 停位误差中位 31.4R ≈ 1 米，
// 摔袋判断整体失真（实测稳健档摔袋 8.7%/杆）。
import "./physicshooks"
import { BotShotContext } from "../botstrategy"
import { probeFirstHit } from "./probe"
import { DecisionContext } from "./shotcontext"
import {
  OffenseCandidate,
  enumerateCandidates,
  lineClearance,
  pocketValue,
  reassessScratch,
  refineStopsPhysics,
  remainingCenter,
} from "./offense"
import { choosePowerTier } from "./power"

/**
 * v1.19.2：稳健档 / 激进档的**简化决策**。
 *
 * ## 为什么要有这个模块
 *
 * 改造前这两档走的是完全独立的代码路径，且都是「拍脑袋」式的：
 *
 * - `ClawBreak`（稳健）：挑**距离最近**的合法球，把母球直接瞄向它的**球心**，
 *   一律 `DEFAULT_SHOT_POWER = 90R` 满推，noise 0.03。
 *   问题：最近球的球心方向往往既不通向任何袋口、又被别的球挡着。
 *   实测（真实开球局面 30 局）：**首撞非目标 11.6%/杆、摔袋 8.9%/杆**，
 *   均杆 25.3 —— 也就是说每 9 杆就白送一次自由球，玩家看到的是「电脑乱撞」。
 *
 * - `TheFarJaw`（激进）：找到最近球的最佳袋口算一杆，然后**再补一杆瞄向
 *   远侧袋角**（`farKnuckleAimEvent`），最后执行的是那一杆 `MAX_SHOT_POWER`
 *   的暴力杆。这是早期「远袋角」玩法的遗留，八球里等于主动打空并送球。
 *   实测：犯规 13.4%/杆、摔袋 12.1%/杆。
 *
 * 两档的「强弱」本该由**准度**（noise / 力度抖动）与**敢不敢搏**（难度阈值）
 * 决定，而不是由「打不打袋口」决定 —— 后者是死/活的分界，不是难度分界。
 *
 * ## 本模块做什么
 *
 * 复用专业档已经验证过的候选枚举与难度评分（`offense.ts`）+ 力度档位
 * （`power.ts`），但**只用其中一层**：
 *
 * | 能力 | 稳健 | 激进 | 专业 |
 * |---|---|---|---|
 * | 枚举「球 × 袋口」并挑最好的一杆 | ✅ | ✅ | ✅ |
 * | 按袋口价值选袋（角袋 / 机会球） | ❌ | ✅ | ✅ |
 * | 瞄准噪声 / 力度抖动 | 0.030 / 12% | 0.010 / 5% | 0.0015 / 0（按难度缩放） |
 * | 失误随难度放大 | 固定 | 固定 | ✅ |
 * | 防摔袋（物理预测停位） | ✅ | ✅ | ✅ |
 * | 走位 / 加塞 / 清台顺序 / 多步前瞻 | ❌ | ❌ | ✅ |
 * | 防守池 / 组合球 / 翻袋 / 破堆 | ❌ | ❌ | ✅ |
 * | 没球可打时 | 轻碰 · 一库解球 | 轻碰 · 一库解球 | 防守 / 组合 / 翻袋 / 破堆 |
 *
 * 也就是说：**低档不会做「职业手段」，但也不会做「自杀动作」**。
 * 两档的强弱由**准度**与**选袋智力**决定，而不是由「打不打袋口」决定。
 */

export interface SimpleShot {
  mode: "break" | "attack" | "safe"
  /** 母球瞄准点（ghost 或球心） */
  aimPoint: Vector3
  /** 出杆速度（m/s） */
  power: number
  /** 本杆选中的进攻候选（safe / break 为 null） */
  cand: OffenseCandidate | null
  /**
   * 备选瞄准点：首选方向被物理否决时依次尝试。
   *
   * 只会出现在 safe 模式（扫描出杆方向时天然有多个可行方向）。进攻方向的
   * 备选没有意义 —— 打不进就是打不进，换一个袋口是另一个决策。
   */
  alternatives: Vector3[]
}

export interface SimpleOptions {
  /**
   * 进攻难度上限。超过即视为「这一杆不该打」，转安全球。
   *
   * v1.19.2 实测结论：两档都传 1（**不设限**）。设成 0.66/0.86 时，AI 会
   * 频繁把「有球但偏难」的局面判成「没球可打」，转成轻碰一杆 —— 实测
   * 安全球占到 19%，玩家看到的是「电脑明明有球不打，在台面上推来推去」。
   * 低档的问题应该是「打不准」，不是「不敢打」。
   *
   * 参数保留是为了以后分档微调（例如给「稳健」设 0.8 让它避开必失的球）。
   */
  maxDifficulty: number
}

/** 中杆（不加塞）—— 低档不拥有杆法能力 */
const ZERO_SPIN = new Vector3(0, 0, 0)
/** 安全球力度：够把目标球推到库边（满足「击球后须有球碰库」），又不至于炸散 */
const SAFE_POWER = 74 * R
/** 开球力度：职业开球 128~159R，低档取中上值 */
const BREAK_POWER = 146 * R

/**
 * 规划一杆（低档）。
 *
 * 顺序：开球 → 候选枚举 → 阈值过滤 → 防摔袋过滤 → 排序取最优 → 力度。
 * 任何一步失败都退到「安全球」，**绝不退回暴力杆**。
 */
export function planSimpleShot(
  dctx: DecisionContext,
  opts: SimpleOptions
): SimpleShot {
  // ① 开球：直接冲球堆中心。以前低档开球是「瞄最近那颗球的球心」，
  //    而最近那颗往往是堆尖上的一颗 —— ghost 落点会偏到堆侧，母球
  //    擦着堆边过去，堆几乎没散。瞄群体中心才能把堆打开。
  if (dctx.isBreak) {
    const center = new Vector3()
    let n = 0
    for (const b of dctx.targets) {
      center.add(b.pos)
      n++
    }
    if (n > 0) {
      center.multiplyScalar(1 / n)
      return {
        mode: "break",
        aimPoint: center,
        power: BREAK_POWER,
        cand: null,
        alternatives: [],
      }
    }
  }

  // ② 枚举「球 × 袋口」。
  //
  // 用 strict（物理硬否决）优先：它只否决两件**物理上必失**的事 ——
  //   ① ghost 落到台面外（母球得跑到库外才瞄得上）；
  //   ② 打中袋时球→袋心连线穿越库面的点落在袋口膝盖之外（必撞膝盖）。
  // 这不是「职业精度」，是「会不会选一条根本进不了的线路」的常识。
  // 实测（激进档 20 局零噪声对照）：不开 strict 时自评难度 0.3 的球实际
  // 只有 55% 进球，开了以后 0.3 → 86% —— 说明低命中率的主因不是瞄准误差，
  // 而是评分把这些必失线路当成了普通球。
  //
  // 兜底：strict 把候选否光时回到宽松口径（低档没有解球能力，不能像专业档
  // 那样转防守），此时难度会低估，但至少还有一杆可打。
  let cands = enumerateCandidates(dctx, dctx.profile.minCutCos, {
    strict: true,
  })
  if (cands.length === 0) {
    cands = enumerateCandidates(dctx, dctx.profile.minCutCos)
  }
  // ③ 难度阈值：这一杆值不值得打
  cands = cands.filter((c) => c.difficulty <= opts.maxDifficulty)

  if (cands.length === 0) {
    // 一颗球都打不进（或全被阈值滤掉）→ 安全球：轻碰 / 一库解球。
    return safeShot(dctx)
  }

  // ④ 用**真实物理**把候选的停位算准（几何近似的误差中位 31.4R ≈ 1 米）。
  //    必须在排序之前 —— 排序正是拿 stop / scratchRisk 做判据的。
  refineStopsPhysics(dctx, cands, remainingCenter(dctx.targets))

  // ⑤ 防摔袋：被过滤光时退回未过滤的最优解 —— 宁可冒一次摔袋风险，
  //    也不能因为「所有线路都靠袋」而不出杆。
  let pool = cands
  if (dctx.profile.avoidScratch) {
    const safe = cands.filter((c) => {
      // physicalScratch 是物理预测给出的**确定**摔袋信号，优先采用；
      // 物理预测失败（克隆台异常）时退回几何近似。
      if (c.physicalScratch === true) return false
      const power = predictPower(dctx, c)
      return !reassessScratch(dctx, c, power).wouldScratch
    })
    if (safe.length > 0) pool = safe
  }

  return attackShot(dctx, pickBest(dctx, pool, dctx.profile.positionPlay))
}

/**
 * 候选排序：`(1 − 难度) × 袋口价值`。
 *
 * 与专业档 `rankPlans` 的区别是**没有**走位收益、清台顺序、对手威胁这些项 ——
 * 低档只关心「这一杆能不能进」，进完之后的事不在它的考虑范围内。
 */
function pickBest(
  dctx: DecisionContext,
  cands: OffenseCandidate[],
  usePocketValue: boolean
): OffenseCandidate {
  let best = cands[0]
  let bestScore = -Infinity
  for (const c of cands) {
    const v = usePocketValue ? pocketValue(c, dctx) : 1
    const score = (1 - c.difficulty) * v
    if (score > bestScore) {
      bestScore = score
      best = c
    }
  }
  return best
}

/** 该候选实际会用的力度（供防摔袋评估与出杆共用，避免两处口径不一致） */
function predictPower(dctx: DecisionContext, cand: OffenseCandidate): number {
  return choosePowerTier(dctx, cand, { quality: 0, targetTravel: 0 }, ZERO_SPIN)
    .power
}

function attackShot(
  dctx: DecisionContext,
  cand: OffenseCandidate
): SimpleShot {
  return {
    mode: "attack",
    aimPoint: cand.ghost.clone(),
    power: predictPower(dctx, cand),
    cand,
    alternatives: [],
  }
}

/**
 * 安全球：轻碰一颗合法球。
 *
 * 不做贴球防守、不做斯诺克 —— 那是职业手段。这里只保证两件事：
 *   ① 首撞是合法目标球（否则直接送自由球）；
 *   ② 力度够把球推到库边（八球规则要求击球后至少有一球碰库或进袋）。
 *
 * v1.19.2：新增「扫描出杆方向」的兜底。
 *
 * 旧实现只检查「母球球心 → 目标球球心」这条直线是否干净，全被挡时就朝最近
 * 那颗硬撞 —— 而「全被挡」恰恰是斯诺克局面，硬撞必然先碰对手球。
 * 实测（真实球堆 15 局）：safe 杆的犯规**全部**来自这条 fallback，
 * 样本里出现 `净空=5:0.0R` 这种「目标球被另一颗球完全贴住」的局面。
 *
 * 现在改为：绕一圈扫描出杆方向（每 1.5°），用直线射线求出「这个方向最先撞到
 * 的是哪颗球」，只接受首撞为合法球的方向。这不需要物理预测，纯几何，
 * 正是业余选手解斯诺克的方式 —— 找个能先碰到自家球的方向打过去。
 */
function safeShot(dctx: DecisionContext): SimpleShot {
  const reachable = pickReachable(dctx)
  if (reachable) {
    return {
      mode: "safe",
      aimPoint: reachable.pos.clone(),
      power: safePower(dctx.cue.pos.distanceTo(reachable.pos)),
      cand: null,
      alternatives: [],
    }
  }

  const dirs = scanLegalDirections(dctx, 5)
  if (dirs.length > 0) {
    return {
      mode: "safe",
      aimPoint: dctx.cue.pos.clone().addScaledVector(dirs[0], 1),
      power: safePower(1.5),
      cand: null,
      alternatives: dirs
        .slice(1)
        .map((d) => dctx.cue.pos.clone().addScaledVector(d, 1)),
    }
  }

  // ③ 一库解球：目标球被整排球挡住（直线扫不到任何合法球）时，
  //    撞库反弹过去。这是业余选手也会的基本功，而且几何上是精确的
  //    （等角反射 = 镜像法）。不做这一步的话，凡是「本方球在一条线上、
  //    被对手球整排隔开」的局面，低档必然空杆或撞错球 —— 实测犯规样本
  //    全部集中在这一类。
  const kick = kickCandidates(dctx)
  if (kick.length > 0) {
    return {
      mode: "safe",
      aimPoint: kick[0],
      power: KICK_POWER,
      cand: null,
      alternatives: kick.slice(1, 4),
    }
  }

  // 连一圈扫描都找不到（母球被完全包住）：朝最近的合法球打过去。
  // 宁可冒一次犯规，也不能返回空事件 —— 那会让 bot 卡在本回合不出杆。
  const nearest = nearestTarget(dctx)
  return {
    mode: "safe",
    aimPoint: nearest ? nearest.pos.clone() : new Vector3(0, 0, 0),
    power: SAFE_POWER * 1.15,
    cand: null,
    alternatives: [],
  }
}

/** 解球力度：要跑两段（母球→库→目标球），比安全球大 */
const KICK_POWER = 104 * R

/**
 * 一库解球的瞄准点（母球该瞄的「镜像球位置」）。
 *
 * 原理：目标球关于库线的镜像点与母球连一条直线，这条直线与库线的交点就是
 * 撞库点；母球瞄镜像点，撞库后按等角反射走，正好滚向真实的目标球。
 *
 * 逐条库验证三件事：
 *   ① 交点落在库的有效段上（离角袋、中袋都留 3R 余量，否则会先进袋）；
 *   ② 母球→撞库点 的线路干净；
 *   ③ 撞库点→目标球 的线路干净。
 * 全部满足才算可行，按总路程升序返回（近的更容易成）。
 */
function kickCandidates(dctx: DecisionContext): Vector3[] {
  const T = TableGeometry
  const rails = [
    { axis: "y" as const, sign: 1 },
    { axis: "y" as const, sign: -1 },
    { axis: "x" as const, sign: 1 },
    { axis: "x" as const, sign: -1 },
  ]
  const found: { point: Vector3; cost: number }[] = []
  const cue = dctx.cue.pos

  for (const b of dctx.targets) {
    for (const rail of rails) {
      const mirror = b.pos.clone()
      let line: number
      if (rail.axis === "y") {
        line = rail.sign * T.tableY
        mirror.y = 2 * line - b.pos.y
      } else {
        line = rail.sign * T.tableX
        mirror.x = 2 * line - b.pos.x
      }
      const d = mirror.clone().sub(cue)
      const denom = rail.axis === "y" ? d.y : d.x
      if (Math.abs(denom) < 1e-6) continue
      const t = (line - (rail.axis === "y" ? cue.y : cue.x)) / denom
      if (t <= 0.02 || t >= 1) continue
      const hit = cue.clone().addScaledVector(d, t)
      // 撞库点必须落在库的实心段上：离两端角袋与中袋都要有 3R 余量
      const along = rail.axis === "y" ? Math.abs(hit.x) : Math.abs(hit.y)
      const half = rail.axis === "y" ? T.tableX : T.tableY
      if (along > half - 3 * R) continue
      if (along < 3 * R) continue // 中袋口
      if (rail.axis === "y" && Math.abs(hit.y) < T.tableY - 1e-6) continue
      if (rail.axis === "x" && Math.abs(hit.x) < T.tableX - 1e-6) continue

      if (lineClearance(cue, hit, dctx.allBalls, dctx.cue, b) < 2.05 * R) continue
      if (lineClearance(hit, b.pos, dctx.allBalls, dctx.cue, b) < 2.05 * R)
        continue

      found.push({
        point: mirror,
        cost: cue.distanceTo(hit) + hit.distanceTo(b.pos),
      })
      break // 同一颗球只取第一条可行的库
    }
  }

  found.sort((a, b) => a.cost - b.cost)
  return found.slice(0, 4).map((f) => f.point)
}

/** 安全球力度：距离越远越用力，保证目标球能滚到库边（满足碰库规则） */
function safePower(dist: number): number {
  return Math.min(112 * R, SAFE_POWER + dist * 22 * R)
}

/**
 * 扫描出杆方向：返回「首撞是合法球」的方向单位向量，按被撞球距离升序。
 *
 * 距离越近越容易碰到，也越不容易被中途的球改变路线。返回多个是为了让
 * 上层用克隆台逐个试打 —— 几何上说「这个方向先撞 A」，物理上可能因为
 * 擦边先蹭到 B，试一次就知道。
 */
function scanLegalDirections(
  dctx: DecisionContext,
  limit: number
): Vector3[] {
  const legal = new Set(dctx.targets)
  const found: { dir: Vector3; dist: number }[] = []
  for (let deg = -180; deg < 180; deg += 1.5) {
    const a = (deg * Math.PI) / 180
    const dir = new Vector3(Math.cos(a), Math.sin(a), 0)
    const hit = firstBallOnRay(dctx, dir)
    if (!hit || !legal.has(hit)) continue
    found.push({ dir, dist: dctx.cue.pos.distanceTo(hit.pos) })
  }
  found.sort((a, b) => a.dist - b.dist)
  // 相邻方向往往指向同一颗球、只差零点几度，全部保留没有意义也浪费试打；
  // 按角度去重（3° 内视为同一个方向）。
  const out: Vector3[] = []
  for (const f of found) {
    const dup = out.some((d) => d.angleTo(f.dir) < (3 * Math.PI) / 180)
    if (!dup) out.push(f.dir)
    if (out.length >= limit) break
  }
  return out
}

/**
 * 沿 `dir` 出发最先撞到的球（纯几何射线，球心到射线距离 ≤ 2R 视为会撞）。
 *
 * 与 `lineClearance` 的区别：那个只看「到某个点的线段」，这个看**整条射线**，
 * 因此能回答「朝这个方向打，最先碰到谁」—— 安全球兜底需要的正是这个。
 */
function firstBallOnRay(dctx: DecisionContext, dir: Vector3): Ball | null {
  let best: Ball | null = null
  let bestT = Infinity
  for (const b of dctx.allBalls) {
    const w = b.pos.clone().sub(dctx.cue.pos)
    const t = w.dot(dir)
    // 必须在正前方（背后 0.2R 内也算，母球可能贴着它）
    if (t <= -0.2 * R) continue
    const perp = Math.abs(w.x * dir.y - w.y * dir.x)
    if (perp > 2 * R) continue
    if (t < bestT) {
      bestT = t
      best = b
    }
  }
  return best
}

/** 母球直线可达（净空 ≥ 2R）的最近合法球 */
function pickReachable(dctx: DecisionContext): Ball | null {
  let best: Ball | null = null
  let bestD = Infinity
  for (const b of dctx.targets) {
    // 2.05R 而不是 2R：净空恰为 2R 是「两球边缘相切」，物理引擎的重叠容差
    // 与浮点误差会让它真的擦到 —— 实测这批擦边球就是「首撞非目标」的来源。
    const clr = lineClearance(dctx.cue.pos, b.pos, dctx.allBalls, dctx.cue, b)
    if (clr < 2.05 * R) continue
    const d = dctx.cue.pos.distanceTo(b.pos)
    if (d < bestD) {
      bestD = d
      best = b
    }
  }
  return best
}

function nearestTarget(dctx: DecisionContext): Ball | null {
  let best: Ball | null = null
  let bestD = Infinity
  for (const b of dctx.targets) {
    const d = dctx.cue.pos.distanceTo(b.pos)
    if (d < bestD) {
      bestD = d
      best = b
    }
  }
  return best
}

export interface AimedShot {
  aim: AimEvent
  hit: HitEvent
  /** 首选方向被物理否决、改用了备选（诊断用） */
  switched: boolean
  /** 所有方向都没通过试打，只能硬着头皮打首选（诊断用） */
  fellBack: boolean
}

/**
 * 生成出杆事件，并在克隆台上试打一次做首撞自检。
 *
 * 为什么低档也需要这一步：几何判据（净空 ≥ 2R）在「母球贴着球」「球堆里
 * 球互相挤压」「球贴库」这些情况下会失真 —— 实测 safe 杆的犯规样本里，
 * 几何算出的净空是干净的，物理上母球却先撞到了别的球。试打一次是唯一
 * 不会说谎的检查，成本约等于一次真实模拟（几十毫秒）。
 *
 * 只检查首撞是否为合法目标球，**不检查能不能进** —— 低档就该打丢，
 * 那是难度的一部分。
 */
export function aimWithCheck(
  context: BotShotContext,
  calculator: AimCalculator,
  plan: SimpleShot,
  noise: number,
  powerJitter: number
): AimedShot {
  const points = [plan.aimPoint, ...plan.alternatives]
  const legal = new Set(context.validTargetBalls.map((b) => b.label))

  // 开球不检查：母球必然一头扎进球堆，首撞是哪颗都合法，没必要花一次模拟。
  if (plan.mode !== "break") {
    for (let i = 0; i < points.length; i++) {
      // ① 零噪声试打：noise = 0 不消耗随机数，避免「检查」影响后续出杆的
      //    随机流（同一次运行两次结果不一致就再也做不了 A/B）。
      const probeHit = calculator.generateShot(
        context.table,
        0,
        plan.power,
        points[i],
        new Vector3(0, 0, 0)
      )
      const lbl = probeFirstHit(
        context.table,
        AimEvent.fromJson(probeHit.tablejson.aim)
      )
      if (lbl !== null && legal.has(lbl)) {
        // ② 通过 → 用真实出杆误差重新生成最终事件
        const hit = calculator.generateShot(
          context.table,
          noise,
          jitterPower(plan.power, powerJitter),
          points[i],
          new Vector3(0, 0, 0)
        )
        return {
          aim: AimEvent.fromJson(hit.tablejson.aim),
          hit,
          switched: i > 0,
          fellBack: false,
        }
      }
    }
  }

  const hit = calculator.generateShot(
    context.table,
    noise,
    jitterPower(plan.power, powerJitter),
    plan.aimPoint,
    new Vector3(0, 0, 0)
  )
  return {
    aim: AimEvent.fromJson(hit.tablejson.aim),
    hit,
    switched: false,
    fellBack: plan.mode !== "break",
  }
}
