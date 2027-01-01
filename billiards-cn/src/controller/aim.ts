import { BreakEvent } from "../events/breakevent"
import { Controller, HitEvent, Input } from "./controller"
import { ControllerBase } from "./controllerbase"
import { PlayShot } from "./playshot"
import { Replay } from "./replay"
import { gameOverButtons } from "../utils/gameover"
import { Settings } from "../utils/settings"
import { Session } from "../network/client/session"
import { t } from "../utils/i18n"
import { Tutorial } from "../view/tutorial"
import { smartDefaultPower } from "../utils/smartpower"
import { isFirstShot } from "../utils/utils"
import { Container } from "../container/container"
import { isImmersiveScheme } from "../view/control-scheme"

/**
 * Aim using input events.
 *
 */
export class Aim extends ControllerBase {
  override get name(): string {
    return "Aim"
  }
  /**
   * v1.8.12：摆球确认路径需保留用户设好的白球击球点（加塞/高低杆）与抬杆角。
   * 正常换手、开球等路径为 false，维持"每回合击球点复位"规则。
   * onFirst 里据此跳过控件启用时的复位。
   */
  private readonly preserveSpinOnFirst: boolean
  /** v1.23.30：本回合目标球，供 onFirst 里设置智能力度用 */
  private smartTarget: any = null

  constructor(container: Container, preserveSpin = false) {
    super(container)
    this.preserveSpinOnFirst = preserveSpin
    const table = this.container.table

    table.cue.aimMode()
    // 瞄准辅助线可在设置中关闭
    table.cue.showHelper(Settings.get().aimAssist)
    table.cueball = this.container.rules.cueball

    const params = new URLSearchParams(globalThis.location?.search)
    let customShot = false
    if (params.has("initShot")) {
      const shot = JSON.parse(params.get("initShot")!)
      if (shot) {
        if (typeof shot.cueBallId === "number") {
          table.cueball = table.balls[shot.cueBallId] || table.cueball
        }
        table.cue.aim.angle = shot.angle ?? table.cue.aim.angle
        table.cue.aim.power = shot.power ?? table.cue.aim.power
        if (shot.offset) {
          table.cue.aim.offset.set(shot.offset.x ?? 0, shot.offset.y ?? 0, 0)
        }
        table.cue.aim.elevation = shot.elevation ?? 0
        customShot = true
      }
    }

    table.cue.aim.i = table.balls.indexOf(table.cueball)
    table.cue.moveTo(table.cueball.pos)
    if (!customShot) {
      const target = this.container.rules.nextCandidateBall()
      this.smartTarget = target
      table.cue.aimAtNext(table.cueball, target)

      // v1.3.46：每次进入瞄准状态时复位白球击球点（加塞/高低杆），
      // 包括玩家击球后、电脑击球后、自由球摆球后等所有非自定义初始球局场景。
      // v1.8.12：摆球确认路径（preserveSpin=true）保留击球点与抬杆角，
      // 不再无条件清零。其余路径（换手/开球/击球后）维持复位规则。
      if (!preserveSpin) {
        table.cue.aim.elevation = 0
      }
      // 注意：此刻 aimInputs 仍处于上一杆 playShot() 设的 disabled 状态，
      // 若调用 setSpin() 会被其内部 isDisabled() 检查提前 return，复位不生效。
      // 故直接清零击球点偏移并刷新 UI（updateAimInput 内部的 updateVisualState
      // 不检查 disabled，能可靠地把白球击球点回到中心）。
      if (!preserveSpin) {
        table.cue.aim.offset.set(0, 0, 0)
      }
      table.cue.updateAimInput()
    }
    const camera = this.container.view.camera
    // v2.18.10：与 WatchAim 对称 —— 先退出击球运镜，避免经典模式里
    // suggestMode(aimView) 被 mainMode=shotView 的守卫吞掉（靠后续
    // forceMove 兜底才没暴露，但顺序上仍应先收敛到目标机位）。
    if (camera.isShotView()) camera.exitShotView()
    if (isImmersiveScheme()) {
      // v2.14.0：沉浸模式每个回合都回到杆后第一人称。
      // forceMode 会复位 userPinned，保证上一杆的运镜/手动视角不会带到新回合。
      camera.forceMode(camera.aimView)
    } else {
      camera.suggestMode(camera.aimView)
    }
    // v1.2.33：进入瞄准视角后立即把相机摆到位，避免从俯视/摆球视角 lerp 期间
    // 相机停留在白球附近、纵向 FOV 被白球/球杆占满，导致玩家看不到前方被击球。
    this.container.view.camera.forceMove(table.cue.aim)
    // 横向滑动条的「居中 = 初始正向瞄准」基准：进入瞄准状态时锁定当前角度
    table.cue.setAimBase(table.cue.aim.angle)
    table.cue.updateAimInput()
    table.cue.updateTargetLine(table)
  }

  override onFirst() {
    this.container.table.showTraces(false)
    this.container.view.clearLines()
    this.container.table.cue.aimInputs.setButtonText(t("hitButton"))
    // 分步实操新手引导：仅首次安装自动显示，或带 tutorial=1 强制显示
    //
    // v1.5.1：`tutorial=1` 只是「本次进入应当强制显示」的一次性开关，
    // 它**不能压过**「引导已经看过」这个事实。此前 URL 上残留 tutorial=1
    // （重开对局会把参数原样带回）时，Tutorial.start(true) 会绕过内部的
    // hasSeenGuide 判断，只靠 shownThisGame 去重 —— 而该标志是页面级内存变量，
    // 重开后必然归零，于是「继续对战」每开一局都重新弹一次新手引导。
    // 修正方式：force 的前提就是还没看过引导。
    // v2.0.0：自由训练跳过引导 —— 引导会锁定全部控件，训练模式一进来就要摆球。
    const skipTutorial = this.container.rules.skipTutorial?.() ?? false
    const forceTutorial =
      !skipTutorial &&
      new URLSearchParams(globalThis.location?.search).get("tutorial") === "1" &&
      !Settings.hasSeenGuide()
    // v1.2.6：把 aimInputs 暴露给 Tutorial，用于步骤 1 期间锁定控件。
    // 仅在有 cue 引用时注册，避免教程与对局耦合。
    ;(globalThis as any).__AimInputs = this.container.table.cue.aimInputs
    // v1.2.7 #D1：force 教程模式下，仅在「尚未看过引导」时预先禁用控件。
    // 看过之后（首杆结束、Tutorial.finish 已 markSeenGuide），重新进入 Aim 不应
    // 再禁用——否则控件被永久锁死、游戏画面静止、无法继续击球。
    // 引导步骤 1 的 lockControls(true) 仍会负责在「重新打开新手引导」重新显示时锁定控件。
    // v1.8.12：摆球确认路径（preserveSpinOnFirst=true）跳过复位，保住击球点。
    this.container.table.cue.aimInputs.setDisabled(forceTutorial, this.preserveSpinOnFirst)
    // v1.23.30：setDisabled(false) 会把力度复位到 20% 基准，故智能力度放在其后设置。
    // 仅玩家可控瞄准路径、非首杆、非观战/回放时生效；首杆沿用 HTML 的 65% 开球力度。
    if (
      !isFirstShot(this.container.recorder) &&
      !Session.isSpectator() &&
      !this.container.replayMode &&
      !forceTutorial &&
      this.smartTarget
    ) {
      const suggested = smartDefaultPower(
        this.container.table,
        this.smartTarget.pos ?? null
      )
      if (Number.isFinite(suggested)) {
        this.container.table.cue.aim.power = suggested
        this.container.table.cue.updateAimInput()
      }
    }
    // v1.1.11：与 Tutorial.start 内部判断保持一致，用 hasSeenGuide()（含独立 key 兜底）。
    // 避免真机主 key 写入失败时，seenGuide 内存判定与 start 内部不一致导致每杆重显。
    // v1.5.1：forceTutorial 已蕴含「未看过引导」，此处不再用 forceTutorial 二次
    // 触发（否则每局重开都会再弹一次）。
    if (!Settings.hasSeenGuide() && !skipTutorial) {
      Tutorial.start(forceTutorial)
    }
  }

  override handleInput(input: Input): Controller {
    switch (input.key) {
      case "Space":
        this.container.table.cue.setPower(input.t * this.scale)
        break
      case "SpaceUp":
        return this.playShot()
      default:
        if (!this.commonKeyHandler(input)) {
          return this
        }
    }

    this.container.sendEvent(this.container.table.cue.aim)
    return this
  }

  override handleBreak(breakEvent: BreakEvent): Controller {
    if (!breakEvent.shots || breakEvent.shots.length === 0) {
      // Broken multiplayer state: both players think they're active.
      // Sync table state and show error notification.
      if (breakEvent.init && breakEvent.init.length > 0) {
        this.container.table.updateFromShortSerialised(breakEvent.init)
      }
      this.container.notifyLocal(
        {
          type: "Info",
          title: "出现异常",
          subtext: "请返回主菜单重新开始",
          extra: gameOverButtons.lobby,
          icon: "⚠️",
        },
        0
      )
      return this
    }
    return new Replay(
      this.container,
      breakEvent.init,
      breakEvent.shots,
      breakEvent.retry,
      1500,
      breakEvent.diagram
    )
  }

  playShot() {
    this.container.inputQueue.length = 0
    // 出杆瞬间立刻收起全部辅助线，不等下一帧
    this.container.table.cue.hideTargetLine()
    this.container.table.cue.aimInputs.setDisabled(true)
    // 完成击球 → 结束新手引导
    Tutorial.notifyShot()
    const hitEvent = new HitEvent(this.container.table.serialiseHit())
    this.container.sendEvent(hitEvent)
    // ⚠️ 顺序不能反：PlayShot 的**构造函数**里就调 hit() → table.hit() 用
    // 当前 cue.aim 击球（elevation 决定跳不跳）。所以必须先 new PlayShot，
    // 出杆这一下已经打完了，才允许清 aim —— 否则抬杆角被提前清成 0，
    // 跳球直接失效（实机探针 probe-jump157-real.js 实测：各仰角落点全同、
    // 峰值全 0，就是踩了这个坑）。
    const next = new PlayShot(this.container)
    // v1.5.7（#87）：本杆参数已经用完了 —— 立刻把打点 / 抬杆 / 力度清回基准。
    // 此后无论经由哪条路径回到玩家回合（正常换手、进球后连续回合、犯规后
    // 自由球、回放返回），都不可能再带着上一杆的高杆出杆。
    this.container.table.cue.aimInputs.resetSpinAfterShot()
    return next
  }
}
