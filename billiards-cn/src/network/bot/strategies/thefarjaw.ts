import { GameEvent } from "../../../events/gameevent"
import { AimCalculator } from "../aimcalculator"
import { BotShotContext, BotStrategy } from "../botstrategy"
import { TableGeometry } from "../../../view/tablegeometry"
import { ThreeStrategy } from "./threecushionstrategy"
import { DifficultyProfile, DIFFICULTY } from "../difficulty"
import { buildDecisionContext } from "../decision/shotcontext"
import { aimWithCheck, planSimpleShot } from "../decision/simple"

/**
 * 激进档（CPU(Aggressive)）。
 *
 * v1.19.2 重写。旧实现除了「算一杆最近的球→最佳袋口」之外，还会**再补一杆
 * 瞄准远侧袋角**（`farKnuckleAimEvent`），最后实际执行的是那一杆
 * `MAX_SHOT_POWER = 110R` 的暴力杆 —— 这是早期「远袋角」表演玩法的遗留。
 * 在八球里它等于：瞄准袋角打飞 + 母球满台乱跑。
 * 真实开球局面实测：**首撞非目标 13.2%/杆、摔袋 12.1%/杆、均杆 20.8**。
 *
 * 现在它的性格是「准度高 + 敢搏 + 不会走位」：
 *   · 会枚举所有「球 × 袋口」并按难度挑最优（不再是「最近那颗」）；
 *   · 难度阈值放到 0.86 —— 半机会球它也打，这是它比稳健档快的原因；
 *   · 会防摔袋（`avoidScratch`）但不会为了走位收力；
 *   · 没球可打时**硬打最容易的一杆**（敢搏），而不是轻碰放机会；
 *   · 完全不做防守 / 组合球 / 翻袋 / 破堆 —— 那些是专业档的手段。
 */
export class TheFarJaw implements BotStrategy {
  // 显式标注 string（而非让 TS 推断成字面量类型 "TheFarJaw"），
  // 否则子类 Professional 的 name = "Professional" 会因字面量类型
  // 不兼容而报 TS2416。
  readonly name: string = "TheFarJaw"
  /** v1.3.58：难度档位，默认激进档 */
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

  constructor(profile: DifficultyProfile = DIFFICULTY.TheFarJaw) {
    this.profile = profile
  }

  aim(context: BotShotContext, calculator: AimCalculator): GameEvent[] {
    if (!TableGeometry.hasPockets) {
      return new ThreeStrategy(
        AimCalculator.MAX_SHOT_POWER,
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

    // 激进档：阈值宽（0.86，半机会球也打）+ 硬搏（forceAttack）。
    // 注意它没有走位能力 —— `planSimpleShot` 里 positionPlay 只影响选袋，
    // 不做母球控制。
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
