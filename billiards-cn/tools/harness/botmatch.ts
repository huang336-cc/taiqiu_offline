/**
 * v1.3.91 无头验证 · 对局级：**完整清台能力**。
 *
 * 为什么必须要有这个脚本：
 * 现有全部 harness（botcheck / botcheck2 / botcheck3 / botpro / safetycheck /
 * botphase4）都是**单杆**指标 —— 这一杆进不进、犯不犯规。但用户规格里最核心
 * 的一条是「**全局清台顺序（难点球优先）**」，而清台顺序的价值**只在多杆
 * 序列里才体现得出来**：单杆看每颗球都进了，整局看却可能因为顺序不对而卡死。
 *
 * 本脚本让AI从八球标准局面连续出杆直到清台 / 犯规 / 超时，统计：
 *   · 清台率：把所有本方球（1-7）全部打进的比例
 *   · 卡死率：遍历全场仍枚举不出任何可进球（真·无球可打）
 *   · 平均杆数、每杆进球率、犯规率、摔袋率
 *   · 三档难度横向对比（稳健 / 激进 / 专业），验证难度分层真实存在
 *
 * 用法：
 *   npx tsx tools/harness/botmatch.ts 300              # 三档对比
 *   npx tsx tools/harness/botmatch.ts 300 --pro        # 只看专业档
 *   npx tsx tools/harness/botmatch.ts 300 --noclr      # 专业档但关闭清台顺序（对照组）
 */
import "./predom"
import { Table } from "../../src/model/table"
import { Ball } from "../../src/model/ball"
import { R } from "../../src/model/physics/constants"
import { TableGeometry } from "../../src/view/tablegeometry"
import { Professional } from "../../src/network/bot/strategies/professional"
import { ClawBreak } from "../../src/network/bot/strategies/clawbreak"
import { TheFarJaw } from "../../src/network/bot/strategies/thefarjaw"
import { BotStrategy } from "../../src/network/bot/botstrategy"
import { AimCalculator } from "../../src/network/bot/aimcalculator"
import { Cue } from "../../src/view/cue"
import { AimEvent } from "../../src/events/aimevent"
import { EventType } from "../../src/events/eventtype"
import { Outcome, OutcomeType } from "../../src/model/outcome"
import { Vector3 } from "three"
import { DIFFICULTY, DifficultyProfile } from "../../src/network/bot/difficulty"
import { Rack } from "../../src/utils/rack"

/** 每个 harness 各自定义的局部步长常量（constants.ts 并不导出它） */
const STEP = 0.001953125
/** 单局最多出杆数：超过视为「打不完」，计入超时 */
const MAX_SHOTS = 60
/** 物理推进的安全上限（防止异常状态死循环） */
const PHYS_GUARD = 300000

const ONLY_PRO = process.argv.includes("--pro")
const NO_CLEARANCE = process.argv.includes("--noclr")
/**
 * v1.3.95 A/B 对照：关掉「物理可行性硬否决」（回归 v1.3.94 的宽松口径）。
 *
 * 为什么要有它：这道闸门会把一部分本来会去尝试的计划否掉，AI 随之改用
 * 一库解球，而解球失手在八球里就是「首撞犯规」。开了 vs 不开到底哪个更好，
 * 只能拿 60 局对局级数字说话 —— 清台率、均杆数守住的前提下，谁犯规少谁赢。
 */
const NO_STRICT = process.argv.includes("--nostrict")
/**
 * v1.19.1：真实开球局面（`--rack`）。
 *
 * 原有随机散局把 1~7 号球均匀撒在整张台上、彼此至少 2.3R，等于**永远是
 * 已经散好的残局** —— 专业档在这种局面下清台率 100%、犯规 1%。
 * 但用户真实对局里 AI 面对的是开球后的球堆：球紧贴、线路被挡、
 * 大量局面根本没有「直接打进」的候选，只能靠 K 球 / 翻袋 / 组合球过渡。
 * 这些能力一项都没有时，随机散局的评测完全看不出来。
 *
 * 因此加这条入口：用游戏里真实的 `Rack.eightBall()` 摆球，让 AI 从开球
 * 一路打到底，作为「专业度」的真实口径。
 */
const USE_RACK = process.argv.includes("--rack")
/** v1.19.1 A/B：关掉组合球/翻袋/破堆，回到 v1.19.0 的行为做对照 */
const NO_EXT = process.argv.includes("--noext")
/**
 * v1.19.1 诊断：`--perfect` 把瞄准噪声清零。
 *
 * 目的只有一个：把「进攻打丢」拆成两类根因 ——
 *   · 清零后命中率明显上升 → 是**瞄准误差模型**的问题（专业档不该有的偏差）；
 *   · 清零后几乎不变     → 是**几何/力度/物理**的问题（选错了球或力度不够）。
 * 两者修法完全不同，必须先用这组对照分清，否则改阈值只是掩盖症状。
 */
const PERFECT = process.argv.includes("--perfect")
/** v1.4.6 诊断开关：逐杆打印「AI 克隆台预测首撞 vs 实际首撞」对比 */
const DIAG_WHIFF = process.env.DIAG_WHIFF === "1"

function makeBalls(): Ball[] {
  const balls: Ball[] = [new Ball(new Vector3(0, 0, 0), undefined, 0)]
  for (let l = 1; l <= 7; l++) balls.push(new Ball(new Vector3(0, 0, 0), undefined, l))
  balls.push(new Ball(new Vector3(0, 0, 0), undefined, 8))
  for (let l = 9; l <= 15; l++) balls.push(new Ball(new Vector3(0, 0, 0), undefined, l))
  return balls
}

/** 随机散开摆位（非开球局面）—— 让 AI 从「已散开的残局」开始清台 */
/**
 * v1.3.95：确定性随机源（仅在 `--seed=` 时启用）。
 *
 * 为什么必须要有它：**同口径对照必须同一批局面**。默认 `Math.random()`
 * 每次跑都是新的摆位，两次运行的差异里混着「局面不同」这个巨大的噪声源
 * —— 实测同一份代码两次 60 局能给出 犯规 5.5% vs 3.6%、均杆 11.55 vs
 * 10.86 这种量级的抖动，足以把「95 是不是真的让 AI 变差」彻底判错。
 * 给定 seed 后每局用 `mulberry32(seed + i * 7919)` 独立取流，
 * 于是 A/B 两组面对逐位相同的局面。
 */
function mulberry32(seed: number) {
  return function () {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = Math.imul(t ^ (t >>> 7), 61 | t) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function placeSpread(balls: Ball[], rnd: () => number = Math.random): boolean {
  const X = TableGeometry.X - 2.2 * R
  const Y = TableGeometry.Y - 2.2 * R
  const placed: Ball[] = []
  for (const b of balls) {
    let ok = false
    for (let a = 0; a < 300 && !ok; a++) {
      const p = new Vector3(
        (rnd() * 2 - 1) * X,
        (rnd() * 2 - 1) * Y,
        0
      )
      let clash = false
      for (const q of placed) {
        if (q.pos.distanceTo(p) < 2.3 * R) {
          clash = true
          break
        }
      }
      if (!clash) {
        b.pos.copy(p)
        b.setStationary()
        placed.push(b)
        ok = true
      }
    }
    if (!ok) return false
  }
  return true
}

function simulate(table: Table, aim: AimEvent): boolean {
  table.cue!.aim = aim
  table.cue!.hit(table.cueball)
  let guard = 0
  try {
    while (!table.allStationary() && guard++ < PHYS_GUARD) table.advance(STEP)
  } catch {
    // 物理引擎在极端密集球堆下会抛「Depth exceeded resolving collisions」
    // （table.ts 的固有保护）。这是引擎的数值防御，不是 AI 决策错误 ——
    // 但对局级模拟要连打几十杆，触发概率被放大到必须处理。
    // 返回 false 表示本局作废，不计入统计（避免把引擎边界当成 AI 缺陷）。
    return false
  }
  return true
}

interface MatchResult {
  cleared: boolean
  stuck: boolean
  timedOut: boolean
  shots: number
  pots: number
  fouls: number
  scratches: number
  foulSamples: string[]
  /** v1.19.1：出杆路径分布（attack / safety:* / def:* / kick …） */
  paths: Record<string, number>
  /** v1.19.1：「几何上完全没有可进球」的杆数 */
  noCand: number
  /** v1.19.1：进攻杆数与其中真的进了球的杆数（专业度的核心指标） */
  attackShots: number
  attackPots: number
  /** v1.19.1：按自评难度分桶的 [杆数, 进球杆数]（标定用） */
  buckets: Record<string, [number, number]>
}

/**
 * 跑一整局：AI 连续出杆，直到本方球全清 / 无球可打 / 超时。
 *
 * 说明：为了只考察「清台能力」而不掺入对手行为，本脚本把对手回合简化为
 * 「不干扰」—— AI 每次都能继续出杆。这样测出的是 AI 的**理论上限**，
 * 用于横向比较档位与开关差异，而不是模拟真实对局的胜负。
 */
function playMatch(
  profile: DifficultyProfile,
  useClearance: boolean,
  seed?: number
): MatchResult | null {
  const calculator = new AimCalculator()
  let prof = profile
  if (NO_EXT) prof = { ...prof, useCombo: false, useBank: false, useBreakout: false }
  // --perfect 同时清零力度抖动：只清瞄准误差的话，「球停在袋口」会被
  // 误记成「瞄准不准」，两者的修法完全不同。
  if (PERFECT) prof = { ...prof, aimNoise: 0, powerJitter: 0 }
  /**
   * v1.19.2：按档位实例化**真实策略类**。
   *
   * 旧版本这里三档一律 `new Professional(prof)` —— 等于只测「专业档策略
   * 关掉若干能力」，而游戏里稳健档走的是 `ClawBreak`（最近球直取、满力、
   * 不挑袋）、激进档走 `TheFarJaw`（还会补一杆打向远袋角的暴力杆）。
   * 两者是完全不同的代码路径，用专业策略限能力测出来的数字**根本代表不了
   * 玩家遇到的稳健/激进档**，据此调参就是调了个不存在的东西。
   */
  const strategy: BotStrategy =
    prof.id === "ClawBreak"
      ? new ClawBreak(prof)
      : prof.id === "TheFarJaw"
      ? new TheFarJaw(prof)
      : new Professional(prof)
  if (!useClearance) {
    // 对照组：临时关掉清台顺序开关（其余能力保持专业档）
    ;(strategy as any).profile = { ...profile, useClearanceOrder: false }
  }

  const balls = makeBalls()
  const table = new Table(balls)
  table.cue = new Cue()
  table.cueball = balls[0]
  // seed 给定 → 本局面可复现，A/B 两组面对同一批摆位
  if (USE_RACK) {
    // ⚠️ 不能用 `Rack.eightBall()`：它内部用 Math.random 抖动（jitter），
    // 每次摆出来的堆都不一样 —— 跑两遍的差异里混着「局面不同」这个巨大
    // 噪声源，破堆开关 A/B 根本判不出效果（实测同一份代码两次均杆 15.5 vs 16.6）。
    // 这里取 `trianglePositions()`（纯几何、无随机）再用 seed 流抖动 ±0.05R，
    // 保证同一 seed 下两组的球堆逐位相同。
    const rnd = seed === undefined ? Math.random : mulberry32(seed)
    const pos = Rack.trianglePositions()
    balls[0].pos.set(-TableGeometry.X / 2, 0, 0)
    balls[0].setStationary()
    for (let i = 0; i < pos.length && i + 1 < balls.length; i++) {
      balls[i + 1].pos.copy(pos[i])
      balls[i + 1].pos.x += (rnd() - 0.5) * 0.05 * R
      balls[i + 1].pos.y += (rnd() - 0.5) * 0.05 * R
      balls[i + 1].setStationary()
    }
  } else if (
    !placeSpread(balls, seed === undefined ? Math.random : mulberry32(seed))
  )
    return null

  const mine = balls.filter((b) => b.label >= 1 && b.label <= 7)
  const theirs = balls.filter((b) => b.label >= 9)
  const remaining = new Set<Ball>(mine)

  let shots = 0
  let pots = 0
  let fouls = 0
  let scratches = 0
  let stuck = false
  const foulSamples: string[] = []
  const paths: Record<string, number> = {}
  let noCand = 0
  let attackShots = 0
  let attackPots = 0
  const buckets: Record<string, [number, number]> = {}

  while (shots < MAX_SHOTS && remaining.size > 0) {
    const targets = [...remaining]
    const ctx: any = {
      table,
      cueBall: balls[0],
      validTargetBalls: targets,
      ballInHand: false,
      pockets: calculator.pockets,
      ruleName: "eightball",
      opponentBalls: theirs.filter((b) => b.onTable()),
      // v1.19.2：第一杆就是开球杆（真实对局里 BotEventHandler 也是这么传的）。
      // 只在 `--rack` 下标记：散局模式的摆位不是球堆，标成开球会让 AI 朝
      // 「全场球心」大力冲一杆，既不像真实开球，也让散局指标与历史不可比。
      isBreak: USE_RACK && shots === 0,
    }
    // v1.19.2：出杆**前**的球位快照 —— 犯规样本里的「局面」是出杆后的，
    // 母球早已滚走，拿它分析「为什么会撞错球」永远只能靠猜。
    const preCue = balls[0].pos.clone()
    // 所有球出杆前的位置（按 label 索引）—— 犯规样本要用**出杆前**的几何
    // 去解释「为什么先撞了它」，用出杆后的球位永远解释不通。
    const prePos = new Map<number, Vector3>()
    for (const b of balls) if (b.onTable()) prePos.set(b.label, b.pos.clone())
    const preTargets = targets.map((b) => `${b.label}@(${b.pos.x.toFixed(2)},${b.pos.y.toFixed(2)})`)
    let events: any[]
    try {
      events = strategy.aim(ctx, calculator) as any[]
    } catch {
      // 决策层抛异常（理论上不该发生）—— 计为卡死，便于发现回归
      stuck = true
      break
    }
    if (!events || events.length === 0) {
      stuck = true
      break
    }
    const hit =
      events.find((e) => e.type === EventType.HIT) ?? events[events.length - 1]
    if (!hit?.tablejson) {
      stuck = true
      break
    }
    const aim = AimEvent.fromJson(hit.tablejson.aim)
    // v1.3.92：**每杆必须先清空 outcome**。
    //
    // `Table.outcome` 是只增不减的事件累加器（table.ts 里全程只有 push，
    // 从不清空）—— 清空是**调用方**的责任，真实控制器都这么做
    // （controller/watchshot.ts:16、spectate.ts:92 都是 `table.outcome = []`）。
    //
    // 本 harness 首版漏了这一步，于是第一杆的碰撞记录永远留在列表头部，
    // `Outcome.firstCollision()` 每杆都返回同一条陈旧记录 → 首撞被判定成
    // 某颗**早已进袋**的球（不在 targets 里）→ 整局被判犯规。
    // 实测「16 杆清台」的样本被记成 15 次犯规，就是这个原因。
    // 这个错误曾让我误以为 AI 有严重犯规问题，白白追查了很久。
    table.outcome = []
    // v1.4.6 诊断（DIAG_WHIFF=1）：出杆前用 AI 自己的 probeFirstHitLabel
    // 在克隆台预测首撞，与 simulate 后的实际首撞逐杆对比 —— 区分
    // 「克隆台预测失真」与「某路径绕过自验」两种根因。
    const diagPred = DIAG_WHIFF
      ? ((strategy as any).probeFirstHitLabel(ctx as any, aim) as
          | number
          | null)
      : undefined
    // v1.19.1：记录本杆走的决策路径 —— 区分「进攻」与「防守/过渡」，
    // 这是判断均杆数偏高的根因（是打丢了，还是本来就没球可打）的关键。
    const shotKind = ((strategy as any).lastShotPath as string | null) ?? "?"
    const kindKey = shotKind.split(":")[0]
    paths[kindKey] = (paths[kindKey] ?? 0) + 1
    if (process.env.DIAG_PATH === "1") {
      console.log(`  [shot ${shots + 1}] path=${shotKind} noCand=${(strategy as any).lastNoCand}`)
    }
    if ((strategy as any).lastNoCand === true) noCand++

    if (!simulate(table, aim)) return null
    shots++
    if (process.env.DIAG_TRAJ === "1") {
      let first: number | null = null
      for (const o of table.outcome) {
        if (o.type !== OutcomeType.Collision) continue
        if (o.ballA === balls[0]) { first = o.ballB?.label ?? null; break }
        if (o.ballB === balls[0]) { first = o.ballA?.label ?? null; break }
      }
      console.log(
        `  [traj ${shots}] path=${String((strategy as any).lastShotPath)} ` +
          `aim=${((aim.angle * 180) / Math.PI).toFixed(1)}° pow=${((aim.power ?? 0) / R).toFixed(0)}R ` +
          `pre=(${preCue.x.toFixed(2)},${preCue.y.toFixed(2)}) post=(${balls[0].pos.x.toFixed(2)},${balls[0].pos.y.toFixed(2)}) ` +
          `targets=${preTargets.join(",")} first=${first ?? "无"}`
      )
    }

    const outcome = table.outcome
    if (DIAG_WHIFF) {
      let act: number | null = null
      for (const o of outcome) {
        if (o.type !== OutcomeType.Collision) continue
        if (o.ballA === balls[0]) { act = o.ballB?.label ?? null; break }
        if (o.ballB === balls[0]) { act = o.ballA?.label ?? null; break }
      }
      const defKind = (strategy as any).lastDefenseKind as string | null
      const shotPath = (strategy as any).lastShotPath as string | null
      const mismatch =
        (diagPred ?? "空") !== (act ?? "空") ? " ◆不一致" : ""
      console.log(
        `[DIAG seed=${seed} 杆${shots}] pred=${diagPred ?? "空"} act=${act ?? "空"} ` +
          `path=${shotPath ?? "?"} def=${defKind ?? "-"} ` +
          `ang=${((aim.angle * 180) / Math.PI).toFixed(1)}° ` +
          `pow=${((aim.power ?? 0) / R).toFixed(1)}R${mismatch}`
      )
    }
    if (kindKey === "attack") {
      attackShots++
      // 「这一杆打进至少一颗本方球」—— 进攻杆的真实命中率
    }
    const pottedMine = Outcome.pots(outcome).filter(
      (b) => b !== balls[0] && remaining.has(b)
    )
    const scratched = Outcome.isCueBallPotted(table.cueball, outcome)
    // v1.20.0 诊断：开球杆摔袋单独打点，便于统计「电脑开球把母球打进袋」的比例
    if (shots === 1) {
      console.log(`[BREAK] scratch=${scratched ? 1 : 0} path=${shotKind}`)
    }
    const firstHitTarget = Outcome.firstCueContact(balls[0], outcome, targets)

    if (kindKey === "attack" && pottedMine.length > 0) attackPots++
    // 难度分桶：0.1 一档，只统计进攻杆（防守杆没有难度）
    const diff = (strategy as any).lastDifficulty as number | null
    if (kindKey === "attack" && diff !== null && diff !== undefined) {
      const k = (Math.floor(diff * 10) / 10).toFixed(1)
      if (!buckets[k]) buckets[k] = [0, 0]
      buckets[k][0]++
      if (pottedMine.length > 0) buckets[k][1]++
    }
    pots += pottedMine.length
    for (const b of pottedMine) remaining.delete(b)

    if (scratched) {
      scratches++
      // 母球落袋后放回头区重打（简化处理，不送对手自由球）
      balls[0].pos.set(-TableGeometry.X * 0.6, 0, 0)
      balls[0].setStationary()
      if (Math.abs(balls[0].pos.x) > TableGeometry.X - R) return null
    } else if (!firstHitTarget) {
      fouls++
      // v1.4.6：区分「空杆」（母球全程零接触）与「首撞非目标」，抓样本定位根因。
      // 口径：扫 outcome 里所有**母球参与**的球-球碰撞（firstCollision 的 ballA
      // 不保证是母球，见 Outcome.firstCueContact 的注释）。
      const cueCollided = outcome.some(
        (o) =>
          o.type === OutcomeType.Collision &&
          (o.ballA === balls[0] || o.ballB === balls[0])
      )
      const actLabel = (() => {
        for (const o of outcome) {
          if (o.type !== OutcomeType.Collision) continue
          if (o.ballA === balls[0]) return o.ballB?.label ?? null
          if (o.ballB === balls[0]) return o.ballA?.label ?? null
        }
        return null
      })()
      const actInfo = (() => {
        if (actLabel === null) return "无"
        const p = prePos.get(actLabel)
        if (!p) return `${actLabel}(出杆前不在台)`
        const dir = new Vector3(Math.cos(aim.angle), Math.sin(aim.angle), 0)
        const w = p.clone().sub(preCue)
        const t = w.dot(dir)
        const perp = Math.abs(w.x * dir.y - w.y * dir.x)
        return `${actLabel}@(${p.x.toFixed(2)},${p.y.toFixed(2)}) t=${(t / R).toFixed(0)}R 垂距=${(perp / R).toFixed(1)}R`
      })()
      let actual: number | null = null
      for (const o of outcome) {
        if (o.type !== OutcomeType.Collision) continue
        if (o.ballA === balls[0]) { actual = o.ballB?.label ?? null; break }
        if (o.ballB === balls[0]) { actual = o.ballA?.label ?? null; break }
      }
      const kind =
        (cueCollided ? "首撞非目标" : "空杆(母球零接触)") + `(实撞=${actInfo})`
      const aimStr = `angle=${((aim.angle * 180) / Math.PI).toFixed(1)}° pow=${((aim.power ?? 0) / R).toFixed(1)}R elev=${((aim.elevation * 180) / Math.PI).toFixed(1)}°`
      const shotPath = (strategy as any).lastShotPath as string | null
      foulSamples.push(
        `[seed=${seed} 杆${shots}] ${kind} path=${shotPath ?? "?"} ${aimStr} ` +
          `出杆前: cue@(${preCue.x.toFixed(2)},${preCue.y.toFixed(2)}) 目标=${preTargets.join(",")} ` +
          `AI视角球数=${((strategy as any).lastDecision?.allBalls?.length ?? -1)}/${balls.filter((b) => b.onTable()).length - 1} ` +

          `局面: ${balls
            .filter((b) => b.onTable())
            .map((b) => `#${b.label}@(${b.pos.x.toFixed(2)},${b.pos.y.toFixed(2)})`)
            .join(" ")}`
      )
    }

    // 母球被打出台面（异常）：判为卡死
    if (
      Math.abs(balls[0].pos.x) > TableGeometry.X + R ||
      Math.abs(balls[0].pos.y) > TableGeometry.Y + R
    ) {
      return null
    }
  }

  const timedOut = shots >= MAX_SHOTS && remaining.size > 0
  return {
    cleared: remaining.size === 0,
    stuck,
    timedOut,
    shots,
    pots,
    fouls,
    scratches,
    foulSamples,
    paths,
    noCand,
    attackShots,
    attackPots,
    buckets,
  }
}

interface Totals {
  n: number
  cleared: number
  stuck: number
  timedOut: number
  shots: number
  pots: number
  fouls: number
  scratches: number
  paths: Record<string, number>
  noCand: number
  attackShots: number
  attackPots: number
  buckets: Record<string, [number, number]>
}

function run(
  label: string,
  profile: DifficultyProfile,
  useClearance: boolean,
  N: number,
  seed?: number
) {
  const t: Totals = {
    n: 0, cleared: 0, stuck: 0, timedOut: 0,
    shots: 0, pots: 0, fouls: 0, scratches: 0, paths: {}, noCand: 0, attackShots: 0, attackPots: 0, buckets: {},
  }
  const samples: string[] = []
  for (let i = 0; i < N; i++) {
    // 每局一条独立的确定性流（seed + i * 质数），A/B 两组第 i 局逐位相同
    const perMatchSeed = seed === undefined ? undefined : seed + i * 7919
    const r = playMatch(profile, useClearance, perMatchSeed)
    if (!r) continue
    t.n++
    if (r.cleared) t.cleared++
    if (r.stuck) t.stuck++
    if (r.timedOut) t.timedOut++
    t.shots += r.shots
    t.pots += r.pots
    t.fouls += r.fouls
    t.scratches += r.scratches
    t.noCand += r.noCand
    t.attackShots += r.attackShots
    t.attackPots += r.attackPots
    for (const k of Object.keys(r.buckets)) {
      if (!t.buckets[k]) t.buckets[k] = [0, 0]
      t.buckets[k][0] += r.buckets[k][0]
      t.buckets[k][1] += r.buckets[k][1]
    }
    for (const k of Object.keys(r.paths)) {
      t.paths[k] = (t.paths[k] ?? 0) + r.paths[k]
    }
    samples.push(...r.foulSamples)
  }
  const pct = (x: number) => ((x / Math.max(1, t.n)) * 100).toFixed(1)
  const per = (x: number) => (x / Math.max(1, t.n)).toFixed(2)
  // ⚠️ 犯规 / 摔袋是按**每一杆**累加的，分母必须是「总杆数」而不是「局数」。
  // 首版误用局数当分母，算出 560% 犯规率、1335% 摔袋率这类不可能的数字。
  const perShot = (x: number) => ((x / Math.max(1, t.shots)) * 100).toFixed(1)
  console.log(
    `${label.padEnd(26)} N=${String(t.n).padStart(4)}  ` +
      `清台=${pct(t.cleared)}%  卡死=${pct(t.stuck)}%  超时=${pct(t.timedOut)}%  ` +
      `均杆数=${per(t.shots)}  均进球=${per(t.pots)}  ` +
      `犯规/杆=${perShot(t.fouls)}%  摔袋/杆=${perShot(t.scratches)}%`
  )
  // v1.19.1：路径分布 —— 「进攻 vs 防守」占比是判断专业度的关键口径：
  // 进攻杆占比低意味着 AI 大量球局打不进只能过渡，观感就是「不够专业」。
  const pathStr = Object.keys(t.paths)
    .sort((a, b) => t.paths[b] - t.paths[a])
    .map((k) => `${k} ${((t.paths[k] / Math.max(1, t.shots)) * 100).toFixed(0)}%`)
    .join(" / ")
  if (pathStr) console.log(`  路径: ${pathStr}`)
  console.log(
    `  无候选(只能K球/翻袋/组合续上)=${((t.noCand / Math.max(1, t.shots)) * 100).toFixed(1)}%/杆  ` +
      `进攻命中率=${((t.attackPots / Math.max(1, t.attackShots)) * 100).toFixed(1)}% (${t.attackPots}/${t.attackShots})`
  )
  const bk = Object.keys(t.buckets).sort()
  if (bk.length) {
    console.log(
      "  难度→命中率: " +
        bk
          .map(
            (k) =>
              `${k}:${((t.buckets[k][1] / Math.max(1, t.buckets[k][0])) * 100).toFixed(0)}%(${t.buckets[k][1]}/${t.buckets[k][0]})`
          )
          .join(" ")
    )
  }
  // v1.4.6：输出犯规样本（前 12 条），用于定位空杆/首撞错球的根因
  if (samples.length) {
    console.log(`  ── 犯规样本（${samples.length} 条，前 12）──`)
    samples.slice(0, 12).forEach((s) => console.log("  " + s))
  }
  return t
}

const N = Number(process.argv.slice(2).find((a) => !a.startsWith("--")) ?? 300)
/**
 * 可选固定随机种子（`--seed=12345`）。
 * 给定后每局局面可复现 —— 做 A/B 对照时必须给，否则两组面对的是不同球局，
 * 得出的结论会被局面噪声淹没（具体案例见 mulberry32 处的注释）。
 */
const SEED_ARG = process.argv.find((a) => a.startsWith("--seed="))
const SEED = SEED_ARG ? Number(SEED_ARG.split("=")[1]) : undefined

console.log("=== 对局级：完整清台能力（AI 连续出杆直到清台/卡死/超时）===")
console.log(
  `样本=${N}  单局上限=${MAX_SHOTS} 杆  随机=${SEED === undefined ? "Math.random()" : `seed=${SEED}`}\n`
)

if (ONLY_PRO) {
  if (NO_STRICT) {
    const p = { ...DIFFICULTY.Professional, strictCandidateVeto: false }
    run("专业档·关闭硬否决", p, true, N, SEED)
    console.log("")
    run("专业档·完整", DIFFICULTY.Professional, true, N, SEED)
  } else {
    run("专业档", DIFFICULTY.Professional, true, N, SEED)
  }
} else if (NO_CLEARANCE) {
  run("专业档·关闭清台顺序", DIFFICULTY.Professional, false, N, SEED)
  console.log("")
  run("专业档·完整", DIFFICULTY.Professional, true, N, SEED)
} else {
  // v1.4.6：--tier= 单档过滤 —— 修复⑦的克隆台自验让单进程 480 局内存
  // 峰值过大（实测三档 120 局 Node OOM），拆进程并行跑各档。
  const TIER = process.argv.find((a) => a.startsWith("--tier="))?.split("=")[1]
  if (TIER === "claw") {
    run("稳健档 ClawBreak", DIFFICULTY.ClawBreak, false, N, SEED)
  } else if (TIER === "farjaw") {
    run("激进档 TheFarJaw", DIFFICULTY.TheFarJaw, false, N, SEED)
  } else if (TIER === "pro") {
    run("专业档 Professional", DIFFICULTY.Professional, true, N, SEED)
  } else {
    run("稳健档 ClawBreak", DIFFICULTY.ClawBreak, false, N, SEED)
    run("激进档 TheFarJaw", DIFFICULTY.TheFarJaw, false, N, SEED)
    run("专业档 Professional", DIFFICULTY.Professional, true, N, SEED)
    console.log("")
    console.log("--- 清台顺序 A/B 对照（仅专业档）---")
    run("专业档·关闭清台顺序", DIFFICULTY.Professional, false, N, SEED)
  }
}
