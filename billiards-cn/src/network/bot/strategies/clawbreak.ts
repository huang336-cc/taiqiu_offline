import { GameEvent } from "../../../events/gameevent"
import { AimCalculator } from "../aimcalculator"
import { BotShotContext, BotStrategy } from "../botstrategy"
import { TableGeometry } from "../../../view/tablegeometry"
import { ThreeStrategy } from "./threecushionstrategy"
import { DifficultyProfile, DIFFICULTY } from "../difficulty"
import { buildDecisionContext } from "../decision/shotcontext"
import { aimWithCheck, planSimpleShot } from "../decision/simple"

/**
 * 稳健档（CPU(Steady)）。
 *
 * v1.19.2 重写。旧实现是「挑最近的合法球 → 瞄它的球心 → 90R 满推」，
 * 这条代码路径根本不看袋口，也不看线路上有没有别的球：
 * 真实开球局面实测 **首撞非目标 11.6%/杆、摔袋 8.9%/杆、均杆 25.3**。
 * 玩家看到的就是「电脑随便一撞，然后把自由球送给我」。
 *
 * 现在它仍然**弱**（噪声大、力度不稳、不走位、不防守），但**不再犯傻**：
 * 会挑一个真能进的袋口，没球可打时轻碰一颗合法球，而不是硬撞。
 * 强弱由准度决定，而不是由「打不打袋口」决定。
 */
export class ClawBreak implements BotStrategy {
  readonly name = "ClawBreak"
  /** v1.3.58：难度档位，默认稳健档 */
  protected readonly profile: DifficultyProfile

  /** v1.19.2：诊断字段（harness 统计路径与难度用） */
  public lastShotPath: string | null = null
  public lastDifficulty: number | null = null
  public lastNoCand = false
  /** 本杆的决策上下文快照（诊断用：harness 需要复核「AI 看到的局面」） */
  public lastDecision: ReturnType<typeof buildDecisionContext> | null = null
  /** 试打自检：是否改用备选方向 / 是否全部失败 */
  public lastSwitched = false
  public lastFellBack = false

  constructor(profile: DifficultyProfile = DIFFICULTY.ClawBreak) {
    this.profile = profile
  }

  aim(context: BotShotContext, calculator: AimCalculator): GameEvent[] {
    if (!TableGeometry.hasPockets) {
      return new ThreeStrategy(
        AimCalculator.DEFAULT_SHOT_POWER,
        this.profile
      ).aim(context, calculator)
    }

    if (context.validTargetBalls.length === 0) {
      return []
    }

    const dctx = buildDecisionContext(context, this.profile, calculator, {
      ruleName: (context.ruleName as string) ?? "eightball",
      opponentBalls: context.opponentBalls,
      onEightBall: context.onEightBall,
      isBreak: context.isBreak,
      potStreak: context.potStreak,
    })

    // 稳健档：只打「有把握」的球（难度 ≤ 0.66）。超了就不打 ——
    // 这是它「稳」的地方，也是它清台慢的原因（该搏的球它不搏）。
    // 没球可打时轻碰合法球，不硬来。
    // 不设难度门槛：稳健档的问题是「打不准」，不是「不敢打」。
    // 设了门槛它就频繁转成「轻碰一杆」，实测 safe 杆占 19%、其中大半是
    // 有球可打但被判定「太难」—— 玩家看到的是电脑明明有球不打，在台面上推。
    // 让它该打就打，打丢是噪声（0.03 rad）的事。
    this.lastDecision = dctx
    const plan = planSimpleShot(dctx, { maxDifficulty: 1 })
    this.lastNoCand = plan.mode === "safe"
    this.lastShotPath = plan.mode
    this.lastDifficulty = plan.cand ? plan.cand.difficulty : null

    // v1.19.2：出杆前在克隆台上试打一次，确认首撞确实是合法球
    // （几何净空在贴球/球堆/贴库局面会失真，见 decision/simple.ts 注释）。
    // v1.19.2：误差按难度缩放 —— 简单球更稳、难球更容易丢。
    // 固定噪声会让「袋口正对的直球」也按同样精度打，实测自评难度 0.2 的球
    // 只有 58% 命中，玩家会觉得「这么简单的球都打不进，太假了」。
    // 难度 0.2 → ×0.73，难度 0.6 → ×1.09，符合业余选手的真实分布。
    const noise =
      this.profile.aimNoise * (0.55 + 0.9 * (plan.cand?.difficulty ?? 0.5))
    const shot = aimWithCheck(
      context,
      calculator,
      plan,
      noise,
      this.profile.powerJitter
    )
    this.lastSwitched = shot.switched
    this.lastFellBack = shot.fellBack
    return [shot.aim, shot.hit]
  }
}
