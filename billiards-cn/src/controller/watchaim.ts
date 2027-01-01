import { AimEvent } from "../events/aimevent"
import { HitEvent } from "../events/hitevent"
import { BreakEvent } from "../events/breakevent"
import { StartAimEvent } from "../events/startaimevent"
import { WatchShot } from "./watchshot"
import { Aim } from "./aim"
import { ControllerBase } from "./controllerbase"
import { Container } from "../container/container"
import { isImmersiveScheme } from "../view/control-scheme"

export class WatchAim extends ControllerBase {
  override get name() {
    return "WatchAim"
  }

  constructor(container: Container) {
    super(container)
    this.container.table.cueball = this.container.rules.otherPlayersCueBall()
    // v1.3.58：上一杆击球后球杆已被收起，轮到对手瞄准时把杆重新亮出来
    this.container.table.cue.aimMode()
    this.container.table.cue.moveTo(this.container.table.cueball.pos)
    const camera = this.container.view.camera
    // v2.18.10：先退出击球运镜，再切俯视。
    //
    // 病史（电脑回合视角乱转/卡顿）：v2.18.5 让经典模式也进入 shotView 后，
    // WatchAim 是在「相机仍停在 shotView（mainMode=shotView）」时构造的：
    //   · 沉浸走 forceMode，无条件覆盖，正常；
    //   · 经典走 suggestMode，内部守卫 `mainMode === aimView` 不成立 → 整次
    //     切俯视被吞掉；随后 updateController 里的 applyShotPresentation 再
    //     exitShotView 把机位退回 aimView。于是电脑回合全程停在「杆后瞄准」
    //     机位，相机跟着电脑每一帧的瞄准角摆来摆去，再在出杆时突然推入运镜。
    if (camera.isShotView()) camera.exitShotView()
    if (isImmersiveScheme()) {
      // v2.14.0：沉浸模式对手回合用俯视全局观察（与击球运镜区分开）
      camera.forceMode(camera.topView)
    } else {
      camera.suggestMode(camera.topView)
    }
  }

  override onFirst() {
    this.container.table.cue.aimInputs.setDisabled(true)
    this.container.view.clearLines()
  }

  override handleAim(event: AimEvent) {
    this.container.table.cue.aim = event
    this.container.table.cueball.pos.copy(event.pos)
    // v1.5.4（#71）：对手正在摆自由球（白球跟随其 aim 移动）。若上一杆
    // 本端把白球判为出界（offTable=true → 渲染隐藏），这里必须恢复显示，
    // 否则对手摆球时本端看白球是隐身的。
    this.container.table.cueball.offTable = false
    this.container.table.cue.updateAimInput()
    return this
  }

  /**
   * v1.8.4：收到「轮到你」的 StartAimEvent 却还停在观战瞄准时，切回自己的
   * 瞄准态。
   *
   * 正常换手是由 WatchShot 接住这条事件的；但重连快照恢复时，客机会先被
   * WatchEvent 带进 WatchAim（为了拿到球位），如果当前其实是客机的回合，
   * 就必须能从这里切回 Aim，否则重连后一直看着"自己不能打"。
   */
  override handleStartAim(_: StartAimEvent) {
    this.container.rules.startTurn()
    return new Aim(this.container)
  }

  override handleBreak(event: BreakEvent) {
    if (event.init && event.init.length > 0) {
      this.container.table.updateFromShortSerialised(event.init)
    }
    return this
  }

  override handleHit(event: HitEvent) {
    this.container.table.updateFromSerialised(event.tablejson)
    this.container.table.cue.updateAimInput()

    return new WatchShot(this.container, event)
  }
}
