import { Controller } from "../../controller/controller"
import { Outcome } from "../../model/outcome"
import { Session } from "../../network/client/session"
import { NineBall } from "./nineball"

/**
 * 独牙（Duya · 中式九球）
 * ----------------------------------------------------------------------------
 * v1.23.0 新增，替换大厅里的「三库开伦」入口。
 *
 * 玩法本体就是九球：1~9 号菱形摆球（1 号在前、9 号居中），每杆必须先碰台面
 * 上号码最小的球，合法打进 9 号即赢下本局。与美式九球的差别在**计分**：
 *
 *   · 大金 +10 —— 开球方开球后一杆未换手，直接清台（含传进 9 号）
 *   · 小金  +7 —— 开球杆有球落袋后不换手清台；或开球杆直接把 9 号冲进
 *   · 普胜  +4 —— 其它方式赢下本局
 *   · 犯规     —— 对手 +1；同一局第 3 次犯规，对手再 +2 且本局立即结束
 *
 * 局中进球**不再逐球加分**（九球是每球 +1），全部分数在局末一次性结算，
 * 这样 HUD 上的比分就是独牙赛事口径的「大金/小金/普胜」总分。
 *
 * 状态放在静态字段里：玩家侧规则实例（container.rules）与电脑侧实例
 * （botRules）在同一页面内共享同一局的状态，双方各自只负责自己回合的记账。
 * 新一局由 `rack()` 重置（每局开局都会重建球桌）。
 */
export class Duya extends NineBall {
  override rulename = "duya"

  /** 本局共享状态。 */
  private static st = {
    shots: 0,
    /** 本局开球杆是否有球落袋（决定大金 / 小金） */
    breakPotted: false,
    /** 本局开球杆是否直接把 9 号冲进袋 */
    breakNinePotted: false,
    /** 本局换手次数：0 表示只有开球方上过台 */
    turns: 0,
    playerFouls: 0,
    botFouls: 0,
    /** 本局是否已结算（防重复加分） */
    settled: false,
    /** 本局是否因三次犯规结束（结束时不另加普胜分） */
    endedByFouls: false,
  }

  private static resetRack(): void {
    Duya.st = {
      shots: 0,
      breakPotted: false,
      breakNinePotted: false,
      turns: 0,
      playerFouls: 0,
      botFouls: 0,
      settled: false,
      endedByFouls: false,
    }
  }

  override rack() {
    Duya.resetRack()
    return super.rack()
  }

  // ── 供电脑侧（boteventhandler）与玩家侧共用的记账钩子 ─────────────────

  /** 一杆结束：记录本局第几杆、开球杆是否进球/冲进 9 号。 */
  static noteShot(potted: boolean, ninePotted: boolean): void {
    if (Duya.st.shots === 0) {
      Duya.st.breakPotted = potted
      Duya.st.breakNinePotted = ninePotted
    }
    Duya.st.shots++
  }

  /** 换手（未进球或犯规把球权交给对手）。 */
  static noteTurnChange(): void {
    Duya.st.turns++
  }

  static notePlayerFoul(): number {
    Duya.st.playerFouls++
    Duya.st.turns++
    return Duya.st.playerFouls
  }

  static noteBotFoul(): number {
    Duya.st.botFouls++
    Duya.st.turns++
    return Duya.st.botFouls
  }

  static markEndedByFouls(): void {
    Duya.st.endedByFouls = true
  }

  // ── 玩家侧规则 ───────────────────────────────────────────────────────

  override update(outcome: Outcome[]): Controller {
    const pots = Outcome.pots(outcome)
    const nineBall = this.container.table.balls[9]
    Duya.noteShot(pots.length > 0, nineBall ? pots.includes(nineBall) : false)
    return super.update(outcome)
  }

  /** 局中进球不计分：独牙的分数在局末按大金/小金/普胜一次结算。 */
  protected override addPotScore(_pots: number): void {
    // 故意留空
  }

  /** 犯规杆顺带落袋的球不计分（9 号会被复位，其它球留袋）。 */
  protected override addFoulPotScore(_pots: number): void {
    // 故意留空
  }

  protected override handleMiss(): Controller {
    Duya.noteTurnChange()
    return super.handleMiss()
  }

  protected override handleFoul(outcome: Outcome[], reason: string): Controller {
    const session = Session.getInstance()
    const fouls = Duya.notePlayerFoul()

    // 第 1、2 次犯规：对手 +1；第 3 次：对手 +2 且本局结束（不再另加 +1）
    session.addOpponentScore(fouls >= 3 ? 2 : 1)
    const hud = session.orderedScoresForHud()
    this.container.sendScoreUpdate(hud.p1, hud.p2, 0)

    if (fouls >= 3) {
      Duya.markEndedByFouls()
      this.container.notify({
        type: "Foul",
        title: "三次犯规",
        subtext: "本局结束，对手 +2",
      })
      return this.handleGameEnd(false, "三次犯规，本局判负")
    }

    return super.handleFoul(outcome, reason)
  }

  override handleGameEnd(isWinner: boolean, endSubtext?: string): Controller {
    const st = Duya.st
    if (!st.settled) {
      st.settled = true
      if (!st.endedByFouls) {
        const { points, label } = Duya.winPoints(st)
        const session = Session.getInstance()
        if (isWinner) session.addMyScore(points)
        else session.addOpponentScore(points)
        // 结算前把最终比分推到 HUD/远端，避免结算卡片旁边的比分条还停在 0
        const hud = session.orderedScoresForHud()
        this.container.sendScoreUpdate(hud.p1, hud.p2, 0)
        const line = `独牙 · ${label} +${points}`
        endSubtext = endSubtext ? `${line}\n${endSubtext}` : line
      }
    }
    return super.handleGameEnd(isWinner, endSubtext)
  }

  /**
   * 局末得分判定。
   *
   * 简化点：官方规则里「非开球时 1 号与 9 号都在台面、接手方一杆清台」也算小金；
   * 这里只按「本局是否换过手」区分大金/小金/普胜，覆盖绝大多数对局，判定稳定
   * 且不会因为中途零碎进球误判。
   */
  private static winPoints(st: {
    shots: number
    breakPotted: boolean
    breakNinePotted: boolean
    turns: number
  }): { points: number; label: string } {
    if (st.breakNinePotted) return { points: 7, label: "小金" }
    if (st.turns === 0) {
      // 开球方一杆未换手：开球有球落袋（传进 9 号）为小金，否则为大金
      return st.breakPotted
        ? { points: 7, label: "小金" }
        : { points: 10, label: "大金" }
    }
    return { points: 4, label: "普胜" }
  }
}
