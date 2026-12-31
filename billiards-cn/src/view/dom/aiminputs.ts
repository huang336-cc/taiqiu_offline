import { Color, Vector3 } from "three"
import { Container } from "../../container/container"
import { Input } from "../../events/input"
import { Session } from "../../network/client/session"
import { Settings } from "../../utils/settings"
import { Overlap } from "../../utils/overlap"
import { isFirstShot } from "../../utils/utils"
import { unitAtAngle } from "../../utils/three-utils"
import { id } from "../../utils/dom"
import { TimeoutButton } from "../timeoutbutton"
import { AngleInput } from "./angleinput"
import { AimSlider } from "./aimslider"
import { maxPower } from "../../model/physics/constants"
import { PowerRail } from "./powerrail"
import { FineStick } from "./finestick"
import { FanDock } from "./fandock"
import { isImmersiveScheme, setHudLocked } from "../control-scheme"

export class AimInputs {
  readonly ballContainerWrapperElement
  readonly ballContainerElement
  readonly cueBallElement: HTMLElement
  readonly cueTipElement: HTMLElement
  readonly powerSliderContainerElement: HTMLElement
  readonly cuePowerElement: HTMLInputElement
  readonly cuePowerPercentElement: HTMLElement | null
  readonly resetSpinElement
  readonly cueTiltElement: AngleInput
  /** Shared button for both "Hit" and "Place Ball" actions. */
  readonly cueHitElement
  /** ② 白球击球点触发按钮（展开上方紧凑面板） */
  readonly cueBallTriggerElement
  /** v1.8.12：击球点圆点透明度设置（展开面板内） */
  private readonly spinDotOpacityElement: HTMLInputElement | null
  private readonly spinDotOpacityValueElement: HTMLElement | null
  /** v1.18.12：白球弹窗整体透明度设置（展开面板内） */
  private readonly cuePopupOpacityElement: HTMLInputElement | null
  private readonly cuePopupOpacityValueElement: HTMLElement | null
  private readonly cuePopupElement: HTMLElement | null
  /** v1.22.8：击球点快捷档按钮（高杆/中杆/低杆），解决手机上「微低杆」只有几像素难拖的问题 */
  private readonly spinPresetElements: HTMLButtonElement[]
  readonly objectBallStyle: CSSStyleDeclaration | undefined
  readonly objectBallOverlap: HTMLElement | null
  readonly container: Container
  readonly overlap: Overlap
  /** 横向瞄准角度滑动条（悬浮 2D UI） */
  aimSlider: AimSlider | undefined

  /* ---------- v2.14.0：沉浸操作方式专属控件 ---------- */
  /** 右侧竖向拉杆（下拉蓄力、松手击球）；仅沉浸模式可见，经典模式只是隐藏的 DOM */
  private powerRail: PowerRail | null = null
  /** 左下常驻白球击球点盘（含小圆点） */
  private readonly spinDockElement: HTMLElement | null
  private readonly spinDockBallElement: HTMLElement | null
  private readonly spinDockDotElement: HTMLElement | null
  /** 左下「抬杆」入口（按住弹抬杆浮层，滑动调节） */
  private readonly tiltDockElement: HTMLElement | null
  /** v2.16.0（P1）：左侧精细瞄准摇杆 */
  fineStick: FineStick | null = null
  /** v2.16.0（P2）：右下扇形快捷入口（杆法预设 + 写实档） */
  private fanDock: FanDock | null = null
  /** v2.16.0：按住白球按钮弹出的大号击球点盘 */
  private readonly spinPadElement: HTMLElement | null
  private readonly spinPadBallElement: HTMLElement | null
  private readonly spinPadDotElement: HTMLElement | null
  /** v2.16.0：按住抬杆按钮弹出的抬杆面板 */
  private readonly tiltPadElement: HTMLElement | null
  private readonly tiltPadValElement: HTMLElement | null
  private readonly tiltPadGaugeElement: HTMLElement | null

  ballWidth = 0
  ballHeight = 0
  tipRadius = 0
  private static readonly TIP_SCALE = 1.3
  private controlsDisabled = true
  private readonly timeoutButton: TimeoutButton | undefined
  /** 电脑对战「回合时间限制」（秒）；0 = 无限制，不显示倒计时 */
  private turnTimerSeconds = 0

  constructor(container: Container) {
    this.container = container
    this.ballContainerWrapperElement = id("ballContainerWrapper")
    this.ballContainerElement = id("ballContainer")
    this.cueBallElement = id("cueBall") as HTMLElement
    this.cueTipElement = id("cueTip") as HTMLElement
    this.powerSliderContainerElement = id("powerSliderContainer") as HTMLElement
    this.cuePowerElement = id("cuePower") as HTMLInputElement
    this.cuePowerPercentElement = id("powerPercent")
    this.resetSpinElement = id("resetSpin") as HTMLButtonElement
    this.cueTiltElement = id("cueTilt") as AngleInput
    this.cueHitElement = id("cueHit") as HTMLButtonElement
    this.cueBallTriggerElement = id("cueBallTrigger") as HTMLButtonElement
    this.spinDotOpacityElement = id("spinDotOpacity") as HTMLInputElement | null
    this.spinDotOpacityValueElement = id("spinDotOpacityValue")
    this.cuePopupOpacityElement = id("cuePopupOpacity") as HTMLInputElement | null
    this.cuePopupOpacityValueElement = id("cuePopupOpacityValue")
    this.cuePopupElement = id("cueballPopup") as HTMLElement | null
    this.spinDockElement = id("spinDock")
    this.spinDockBallElement = id("spinDockBall")
    this.spinDockDotElement = id("spinDockDot")
    this.tiltDockElement = id("tiltDock")
    this.spinPadElement = id("spinPad")
    this.spinPadBallElement = id("spinPadBall")
    this.spinPadDotElement = id("spinPadDot")
    this.tiltPadElement = id("tiltPad")
    this.tiltPadValElement = id("tiltPadVal")
    this.tiltPadGaugeElement = id("tiltPadGauge")
    // v1.22.8：击球点快捷档（高杆/中杆/低杆）—— 白球圆盘下方三个按钮
    this.spinPresetElements = Array.from(
      this.cuePopupElement?.querySelectorAll<HTMLButtonElement>(".spinPreset") ?? []
    )
    // v1.18.14：透明度合为一项——整块白球弹窗一起淡化，圆点跟随，不再单独设 opacity。
    // 清空历史版本可能写入的 cueTip 单独透明度，避免与整块淡化叠加。
    if (this.cueTipElement) this.cueTipElement.style.opacity = ""
    // 初始化白球弹窗整体透明度（读持久化设置）
    this.applyCuePopupOpacity(Settings.get().cuePopupOpacity)
    // v2.16.0：按住浮层（大号白球盘）同样跟随「白球弹窗透明度 / 圆点透明度」设置
    this.applyPadOpacity()
    if (this.cueHitElement) {
      const params = new URLSearchParams(location.search)
      const shotClockSeconds = params.get("shotClock")
      // v1.1.31：电脑对战的「回合时间」选项（?timer=N）直接驱动击球按钮的圆环倒计时，
      // 让用户在游戏内能直观看到设置生效；非电脑模式仍走 shotClock/默认 20 秒。
      // v1.1.32：默认「无限制」（timer=0）时不显示倒计时，仅在用户明确选择 10/20/30 秒时启用。
      const timerSeconds = Number(params.get("timer") ?? "0")
      this.turnTimerSeconds = timerSeconds
      const duration = timerSeconds > 0
        ? timerSeconds * 1000
        : shotClockSeconds
          ? Number(shotClockSeconds) * 1000
          : 0
      this.timeoutButton = new TimeoutButton(this.cueHitElement, {
        duration,
        onComplete: () => {
          this.cueHitElement?.click()
        },
      })
    }
    this.objectBallStyle = id("objectBall")?.style
    this.objectBallOverlap = id("objectBallOverlap")
    this.overlap = new Overlap(this.container.table.balls)
    if (this.cuePowerElement) {
      this.container.table.cue.aim.power =
        Number(this.cuePowerElement.value) * maxPower
      this.updatePowerProgress()
    }
    this.updateTiltSlider(this.container.table.cue.aim.elevation)
    this.addListeners()
    // 必须在 addListeners 之后构造：它内部会读一次当前角度做初始同步
    this.aimSlider = new AimSlider(this.container)
    // v2.14.0：拉杆在 addListeners 之后创建（构造只挂事件，不依赖初始状态）
    this.powerRail = new PowerRail(this)
    this.powerRail.sync(Number(this.cuePowerElement?.value ?? 0))
    this.fineStick = new FineStick(this)
    this.fanDock = new FanDock(this)
    this.updateVisualState(0, 0)
    this.syncAltAction(null)
    if (Session.isSpectator()) {
      this.setDisabled(true)
    }
  }

  addListeners() {
    // v1.3.93：击球点盘改用 pointerdown + setPointerCapture 驱动。
    //
    // 修的问题（用户：「白球击球点滑动不跟手」），原实现有三个叠加缺陷：
    //
    //  ① 只监听 pointermove，没有 pointerdown —— 按下那一刻不会跳到按点，
    //     必须先滑一下才响应，手感上就是「慢半拍」。
    //  ② 没有 setPointerCapture —— 手指滑出白球那 90px 左右的范围后事件
    //     直接断掉，盘面停在半路不动（这是「滑一半卡住」的直接原因）。
    //  ③ `adjustSpin` 用 e.offsetX/offsetY 取坐标 —— offsetX 是相对**事件
    //     目标元素**的偏移，而白球内部还有高光伪元素 .cueBall::before 和
    //     杆头 #cueTip。指针滑到这些子元素上时 e.target 会切换，参照系跟着
    //     变，offsetX 瞬间跳变。正确做法是用 getBoundingClientRect + clientX。
    //
    // 改法：pointerdown 立即定位并捕获指针；pointermove 仅在持有捕获时生效；
    // pointerup/cancel 释放。坐标统一用白球外框 rect 换算。
    if (this.cueBallElement) {
      this.cueBallElement.addEventListener("pointerdown", this.onSpinPointerDown)
      this.cueBallElement.addEventListener("pointermove", this.onSpinPointerMove)
      this.cueBallElement.addEventListener("pointerup", this.onSpinPointerUp)
      this.cueBallElement.addEventListener("pointercancel", this.onSpinPointerUp)
      // 鼠标的单击选点（桌面端）保留：pointerdown 已经处理，避免重复调用
      // 这里不再绑 click，防止「按一下被执行两次」。
    }
    this.resetSpinElement?.addEventListener("click", this.resetSpin)
    // v1.22.8：击球点快捷档
    this.spinPresetElements.forEach((btn) =>
      btn.addEventListener("click", this.onSpinPresetClick)
    )
    this.cueHitElement?.addEventListener("click", this.hit)
    // v1.1.41：力度条改为容器层自定义 pointer 事件
    // —— 原生 input[type=range] 在 Android WebView 上只在 thumb 附近 ±22px 响应触摸，
    // 触摸轨道其他位置不触发；改为容器捕获 pointer，JS 计算 x→value 并写回 input.value。
    // 因此这里只保留 input 的 'input' 事件监听（程序写值后触发），pointerdown/up 移到容器。
    this.cuePowerElement?.addEventListener("input", this.powerChanged)
    if (this.powerSliderContainerElement) {
      const c = this.powerSliderContainerElement
      c.addEventListener("pointerdown", this.onPowerPointerDown)
      c.addEventListener("pointermove", this.onPowerPointerMove)
      c.addEventListener("pointerup", this.onPowerPointerUp)
      c.addEventListener("pointercancel", this.onPowerPointerUp)
      // v1.4.0：capture 中途丢失 → 转 window 兜底继续拖动（不再当松手处理）
      c.addEventListener("lostpointercapture", this.onPowerCaptureLost)
    }
    this.cueTiltElement?.addEventListener("input", this.tiltChanged)
    if (!("ontouchstart" in globalThis)) {
      id("viewP1")?.addEventListener("dblclick", this.hit)
    }
    document.addEventListener("wheel", this.mousewheel, { passive: false })

    // v1.8.12：击球点圆点透明度滑块
    this.spinDotOpacityElement?.addEventListener("input", this.onSpinDotOpacityChange)
    // v1.18.12：白球弹窗整体透明度滑块
    this.cuePopupOpacityElement?.addEventListener("input", this.onCuePopupOpacityChange)
    // v1.1.17：② 白球击球点面板
    this.cueBallTriggerElement?.addEventListener("click", this.toggleCueBallPopup)
    // v2.16.0：左下白球 / 抬杆按钮均为「按住弹浮层、滑动改值、抬手缩回」
    this.spinDockElement?.addEventListener("pointerdown", this.onDockPointerDown)
    this.tiltDockElement?.addEventListener("pointerdown", this.onTiltDockPointerDown)
    id("cueballPopup")?.addEventListener("click", this.onPopupClick)
    document.addEventListener("click", this.onDocClick)
    // v1.3.76：点/滑主界面先收起打点面板，且本次手势不改瞄准（捕获阶段优先）
    document.addEventListener("pointerdown", this.onMainAreaPointerDown, true)
    // v1.2.5：弹窗打开期间，视口尺寸变化（旋转/软键盘）时 JS 重定位，避免溢出
    window.addEventListener("resize", this.repositionIfOpen)
    window.addEventListener("orientationchange", this.repositionIfOpen)
  }

  setButtonText(text: string|null) {
    const label = this.cueHitElement?.querySelector(".seg-label")
    if (label) {
      label.textContent = text
    } else if (this.cueHitElement) {
      this.cueHitElement.innerText = text ?? ""
    }
    this.syncAltAction(text)
  }

  /**
   * v2.14.0：按钮文案切换时同步 body.alt-action。
   * 击球 = 正常瞄准（沉浸模式隐藏底部击球按钮，由拉杆松手出杆）；
   * 其余文案（摆球 / 继续 / 各球号等）= 需要显式确认，沉浸模式把底部栏显示成
   * 一枚实心强调色的确认按钮。
   */
  private syncAltAction(text: string | null) {
    if (typeof document === "undefined" || !document.body) return
    const label = (
      text ?? this.cueHitElement?.querySelector(".seg-label")?.textContent ?? ""
    ).trim()
    const isHit = label === "击球" || label === "Shoot"
    document.body.classList.toggle("alt-action", label.length > 0 && !isHit)
  }

  /* ---------- v1.1.17：② 白球击球点面板 ---------- */
  private toggleCueBallPopup = (e?: Event) => {
    e?.stopPropagation()
    const popup = id("cueballPopup")
    const trigger = this.popupAnchor()
    if (!popup || !trigger) return
    const willOpen = popup.hidden
    popup.hidden = !willOpen
    this.cueBallTriggerElement?.setAttribute("aria-expanded", willOpen ? "true" : "false")
    this.tiltDockElement?.setAttribute("aria-expanded", willOpen ? "true" : "false")
    // v1.2.5：展开后用 JS 根据触发按钮真实位置计算内联 left/bottom，
    // 不再依赖 CSS 的 position:fixed + env()/calc() 视口假设。
    // 小米 13 等 WebView 下该 CSS 假设会漂移导致弹窗超出屏幕边界，
    // JS 计算并夹紧到视口内可彻底规避。
    if (willOpen) {
      this.positionCueBallPopup()
      // v1.5.4：面板 hidden 期间 pointer 事件进不来，红点位置可能停在旧数据；
      // 展开后按当前 aim.offset 补刷一次视觉状态（v1.5.3 引入时是为半径线，
      // 该线已按用户反馈回退，但这次补刷对红点回灌仍然有效，保留）。
      const off = this.container.table.cue?.aim?.offset
      if (off) this.updateVisualState(off.x, off.y)
    }
  }

  /**
   * v1.2.5：把白球操作弹窗定位在触发按钮正上方，并夹紧在视口内，
   * 保证任何机型/分辨率都不溢出屏幕。
   */
  /** 白球操作弹窗的锚点：经典模式是底部「白球」按钮；沉浸模式是左下「抬杆」入口 */
  private popupAnchor(): HTMLElement | null {
    if (isImmersiveScheme() && this.tiltDockElement) return this.tiltDockElement
    return this.cueBallTriggerElement
  }

  /** 点击目标是否属于弹窗本体或它的锚点按钮（用于「点外面才关闭」判定） */
  private isPopupOwn(target: HTMLElement | null): boolean {
    if (!target) return false
    return !!(
      this.cueBallTriggerElement?.contains(target) ||
      this.tiltDockElement?.contains(target) ||
      id("cueballPopup")?.contains(target)
    )
  }

  private positionCueBallPopup() {
    const popup = id("cueballPopup") as HTMLElement | null
    const anchor = this.popupAnchor()
    if (!popup || !anchor || popup.hidden) return
    // 先确保可见才能拿到真实尺寸
    popup.hidden = false
    const vw = window.innerWidth
    const vh = window.innerHeight
    const margin = 8
    const gap = 10 // 弹窗底边与触发按钮顶边之间的间距
    const pw = popup.offsetWidth || 256

    const tr = anchor.getBoundingClientRect()
    // v2.7.2：游戏画面刘海屏直接全屏、无需左右躲避；白球面板贴视口最左侧。
    // v2.14.0：沉浸模式锚点是左下「抬杆」按钮，弹窗水平居中挂在其正上方，
    // 避免继续贴左缘时盖住整个左下角控件。
    const centeredOnAnchor =
      isImmersiveScheme() && anchor === this.tiltDockElement
    const left = centeredOnAnchor
      ? Math.max(
          margin,
          Math.min(tr.left + tr.width / 2 - pw / 2, Math.max(margin, vw - pw - margin))
        )
      : Math.max(0, Math.min(margin, Math.max(0, vw - pw - margin)))
    // 垂直：弹窗底边贴触发按钮顶边上方 gap 处（fixed 的 bottom = 视口底到弹窗底距离）
    //
    // v1.22.9：这里**不再**因为「上方放不下」而把弹窗整体下移。
    // 旧逻辑 `bottom = vh - ph - margin` 会把底边压到底部栏上（横屏矮屏
    // 480 高、竖排两张卡片时尤其明显），用户截图反馈「展开页遮挡重叠」——
    // 弹窗盖住摆球/白球/相机三颗按钮，抬杆卡片还被裁掉一截。
    // 正确做法：底边永远停在底部栏上方，空间不足时压缩弹窗高度
    // （内部 overflow-y:auto 滚动），绝不侵占底部操作区。
    const bottom = Math.max(margin, vh - tr.top + gap)
    popup.style.position = "fixed"
    popup.style.left = left + "px"
    popup.style.right = "auto"
    popup.style.bottom = bottom + "px"
    popup.style.top = "auto"
    popup.style.transform = "none"
    popup.style.maxWidth = "calc(100vw - 16px)"
    popup.style.maxHeight = Math.max(140, vh - bottom - margin) + "px"
    // 箭头指向触发按钮中心
    const arrow = popup.querySelector(".cueball-popup-arrow") as HTMLElement | null
    if (arrow) {
      const arrowLeft = tr.left + tr.width / 2 - left - 10
      arrow.style.left = Math.max(10, Math.min(arrowLeft, pw - 30)) + "px"
    }
  }

  /** 弹窗打开时随视口变化（旋转/键盘弹出）重定位 */
  private repositionIfOpen = () => {
    const popup = id("cueballPopup") as HTMLElement | null
    if (popup && !popup.hidden) {
      this.positionCueBallPopup()
      // v1.5.3：半径线宽度是 JS 按像素算的，球盘尺寸变了要重算
      const off = this.container.table.cue?.aim?.offset
      if (off) this.updateVisualState(off.x, off.y)
    }
  }

  /** v1.1.18 popup 内点击：仅阻止冒泡（避免被外部点击立即关闭） */
  private onPopupClick = (e: Event) => {
    e.stopPropagation()
  }

  /** 点击面板外部关闭 ② 面板 */
  private onDocClick = (e: Event) => {
    const popup = id("cueballPopup")
    if (!popup || popup.hidden) return
    const t = e.target as HTMLElement
    if (this.isPopupOwn(t)) {
      return
    }
    popup.hidden = true
    this.cueBallTriggerElement?.setAttribute("aria-expanded", "false")
    this.tiltDockElement?.setAttribute("aria-expanded", "false")
  }

  /**
   * @param skipSpinReset v1.8.12：摆球确认后进入瞄准的场景下为 true —— 保留
   *   用户在摆球阶段设好的白球击球点/抬杆角，不在启用控件时复位。
   *   普通回合（缺省 false）维持"启用即复位"规则。
   */
  setDisabled(disabled: boolean, skipSpinReset = false) {
    this.controlsDisabled = disabled || Session.isSpectator()
    // v2.14.0：沉浸模式下控件锁定（对手回合 / 击球 / 回放等）时隐藏操作层
    setHudLocked(this.controlsDisabled)
    // v2.16.0：控件被锁定（击球 / 对手回合等）时收起仍开着的按住浮层
    if (this.controlsDisabled) {
      this.closeHoldPad(this.spinPadElement)
      this.closeHoldPad(this.tiltPadElement)
    }
    // v1.4.0：控件**启用瞬间 = 新回合瞄准开始**，此时复位白球击球点。
    //
    // 用户反馈「每个回合前都要将白球击球点位置重置（v1.3.46 已实现但未
    // 生效）」。v1.3.46 的复位挂在 AimController.enter：aim.offset 清零 +
    // updateAimInput() 刷 UI，数据链路本身没断 —— 真正的残留来自两处
    // **视觉状态**：
    //   ① 杆法档位按钮的 `.active` 高亮从不主动清除 —— 上一杆点了「缩杆」，
    //      这一杆按钮还亮着，玩家自然认为击球点没重置；
    //   ② 摆球类控制器（placeball/placeallballs/drilloptions）进入瞄准
    //      不走 AimController.enter 的 !customShot 分支之前 aim.offset 可能
    //      带着上一杆的打点。
    // 本钩子覆盖**所有**进入瞄准的路径（setDisabled(false) 的全部调用点
    // 都是回合开始），与 enter 的清零互为双保险。
    if (!this.controlsDisabled && !skipSpinReset) {
      this.resetSpinForNewTurn()
    }
    this.updateHitButton()
    this.updatePowerElement()
    this.updateTiltElement()
    this.updateCueBall()
    this.updateBallContainer()
    this.aimSlider?.setDisabled(this.controlsDisabled)
    if (this.objectBallStyle) {
      if (this.controlsDisabled) {
        this.objectBallStyle.visibility = "hidden"
      } else {
        this.showOverlap()
      }
    }
  }

  /**
   * v1.4.0：新回合开始时复位白球击球点（打点 + 抬杆 + 击球点辅助线）。
   * 只在控件启用（回合开始）时由 setDisabled 调用；观战态 controlsDisabled
   * 恒为 true，不会误清回放/观战演示的演示打点。
   *
   * v1.5.4：补充**力度**跨回合复位。取证（tools/render/probe-powerreset.js）
   * 证实 aim.power 与力度条 UI 在回合间完整残留：上一杆拉了 90% 大力，下一
   * 回合不动任何控件直接出杆，用的仍是 90% 力度 —— 白球高速跟进目标球一起
   * 落袋。用户反馈的「轮到我时没重置击球点，白球一起进袋」即此（打点其实已
   * 复位，力度从未复位）。复位值取 35% 轻杆：足以把白球推出可感知的距离，
   * 又几乎没有跟袋风险；首杆（开球）不受影响，保留 65% 的开球默认力度。
   */
  /**
   * v1.5.7（#87）：出杆**当下**就把打点 / 抬杆 / 力度清回基准值。
   *
   * 此前只挂在 setDisabled(false)（控件启用 = 新回合开始）这一条路径上。
   * 它覆盖了绝大多数情况，但只要某条回到回合的路径没经过
   * setDisabled(true)→(false) 这一对翻转，打点就会原样带到下一杆：
   * 玩家上一杆点了高杆，这一杆不动任何控件直接出杆，白球照样跟进落袋 ——
   * 用户报的「轮到我的回合，未调整白球击球点直接击球还是高杆进袋」。
   *
   * 现在在 HitEvent 已经发出之后立刻清零：本杆的参数丝毫不影响（事件里
   * 已经序列化完了），但从这一刻起 aim 就是干净的，任何后续路径都不可能
   * 再把上一杆的杆法带过去。setDisabled(false) 的复位保留作为双保险。
   */
  resetSpinAfterShot() {
    this.resetSpinForNewTurn()
  }

  private resetSpinForNewTurn() {
    const cue = this.container.table.cue
    if (cue.aim.offset.x !== 0 || cue.aim.offset.y !== 0) {
      cue.aim.offset.set(0, 0, 0)
    }
    if (cue.aim.elevation !== 0) {
      cue.aim.elevation = 0
    }
    // v1.22.8：力度复位基准由 35% 降到 20%。
    // 用户反馈「中低杆小斯登做不出来，母球一碰就跑太远收不住」——35%(≈1.83m/s)
    // 对「轻推/小斯登」明显偏大。20%(≈1.05m/s) 更接近真实轻杆，配合低杆快捷档
    // 就能做出母球撞后只平移一小段的效果。首杆（开球）仍用 HTML 的 65% 大力。
    if (!isFirstShot(this.container.recorder)) {
      const resetPower = 0.2 * maxPower
      if (Math.abs(cue.aim.power - resetPower) > 1e-9) {
        cue.aim.power = resetPower
      }
    }
    // 数据清零后统一刷 UI：红点回中、仰角滑杆归零、力度条回落、辅助线随之隐藏
    // （updateAimInput 内部不检查 disabled，可在此安全调用）
    cue.updateAimInput()
  }

  private updateBallContainer() {
    if (this.ballContainerWrapperElement) {
      this.ballContainerWrapperElement.classList.toggle(
        "is-disabled",
        this.controlsDisabled
      )
    }
    if (this.ballContainerElement) {
      this.ballContainerElement.classList.toggle(
        "is-disabled",
        this.controlsDisabled
      )
    }
  }

  private updateHitButton() {
    if (this.cueHitElement) {
      this.cueHitElement.disabled = this.controlsDisabled
      if (this.controlsDisabled) {
        this.timeoutButton?.cancel()
      } else {
        const useShotClock =
          !this.container.isSinglePlayer || Session.isBotMode()
        if (useShotClock) {
          // v1.1.32：仅在「回合时间限制」被明确设置（>0）时启动倒计时；
          // 默认「无限制」（turnTimerSeconds=0）不显示倒计时圆环。
          if (this.turnTimerSeconds > 0) {
            this.timeoutButton?.startTimer()
          }
        }
      }
    }
  }

  private updatePowerElement() {
    if (this.powerSliderContainerElement) {
      this.powerSliderContainerElement.classList.toggle(
        "is-disabled",
        this.controlsDisabled
      )
    }
    if (this.cuePowerElement) {
      this.cuePowerElement.disabled = this.controlsDisabled
      this.cuePowerElement.classList.toggle(
        "is-disabled",
        this.controlsDisabled
      )
    }
  }

  private updateTiltElement() {
    if (this.cueTiltElement) {
      this.cueTiltElement.disabled = this.controlsDisabled
    }
    if (this.resetSpinElement) {
      this.resetSpinElement.disabled = this.controlsDisabled
    }
  }

  private updateCueBall() {
    if (this.cueBallElement) {
      this.cueBallElement.style.pointerEvents = this.controlsDisabled
        ? "none"
        : "auto"
      this.cueBallElement.classList.toggle("is-disabled", this.controlsDisabled)
    }
  }

  isDisabled(): boolean {
    return this.controlsDisabled
  }

  /**
   * 白球击球点展开面板（cueballPopup）当前是否处于展开状态。
   * 展开期间屏蔽画布拖拽 / 点球瞄准，避免用户滑动屏幕调整打点时
   * 误触旋转瞄准方向；只有收起面板后才能重新滑动屏幕瞄准。
   */
  isCueBallPopupOpen(): boolean {
    const popup = id("cueballPopup") as HTMLElement | null
    return !!popup && !popup.hidden
  }

  /**
   * v1.3.76：收起白球击球点面板。
   * @returns 原本是否处于展开态（调用方可据此判断「这次点击是不是用来关面板的」）
   */
  closeCueBallPopup(): boolean {
    const popup = id("cueballPopup") as HTMLElement | null
    if (!popup || popup.hidden) return false
    popup.hidden = true
    this.cueBallTriggerElement?.setAttribute("aria-expanded", "false")
    this.tiltDockElement?.setAttribute("aria-expanded", "false")
    this.autoClosedAt = performance.now()
    return true
  }

  /**
   * v1.3.76：本次手势是否应完全屏蔽瞄准（仅「手指还按着」这一段）。
   *
   * 用户点击/滑动主界面只是为了把展开的打点面板收起来，不该顺带把瞄准
   * 角度也转跑（旧行为：面板虽然不响应，但画布拖拽照样改角度，
   * 等于「关面板 = 白瞄一次」）。用于画布拖拽这条路径。
   */
  isAimSuppressed(): boolean {
    return this.aimSuppressed
  }

  /**
   * v1.3.76：点球对准（tap）用的宽松版。
   * tap 是在 pointerup **之后**才派发的，那时 `aimSuppressed` 已经复位，
   * 因此额外给一个 350ms 的冷却窗口，覆盖「这一次关面板的点击」。
   * 只影响点球对准，不影响拖拽 —— 玩家关完面板想立刻拖屏瞄准不受影响。
   */
  isAimTapSuppressed(): boolean {
    return this.aimSuppressed || performance.now() - this.autoClosedAt < 350
  }

  /** 手势期间屏蔽瞄准（pointerdown 置位，pointerup 复位） */
  private aimSuppressed = false
  /** 最近一次「点主界面自动收起面板」的时刻 */
  private autoClosedAt = -1e9

  /**
   * v1.3.76：主界面（3D 画布 / 球桌）上的按下 —— 先把展开的打点面板收起来，
   * 并且**整段手势都不改瞄准角度**，收起之后的下一次手势才恢复瞄准。
   *
   * 挂在 document 的捕获阶段，保证早于 interact.js（画布拖拽）与
   * drawing.ts（点球对准）拿到事件；命中主界面时直接掐断冒泡，
   * 让这两条瞄准路径本次根本收不到事件。
   */
  private onMainAreaPointerDown = (e: Event) => {
    if (!this.isCueBallPopupOpen()) return
    const t = e.target as HTMLElement | null
    if (this.isPopupOwn(t)) return
    // 面板外的任何位置都收起面板（力度条 / 击球按钮等同样适用）
    this.closeCueBallPopup()
    this.aimSuppressed = true
    window.addEventListener("pointerup", this.onMainAreaPointerUp, true)
    window.addEventListener("pointercancel", this.onMainAreaPointerUp, true)
    // 只有落在 3D 主界面（#viewP1 内的画布）才掐断冒泡：
    // 其它 UI（按钮 / 滑条）仍要正常响应这一次点击。
    const view = id("viewP1")
    if (view && t && view.contains(t)) {
      e.stopPropagation()
    }
  }

  private onMainAreaPointerUp = () => {
    this.aimSuppressed = false
    window.removeEventListener("pointerup", this.onMainAreaPointerUp, true)
    window.removeEventListener("pointercancel", this.onMainAreaPointerUp, true)
  }

  /** item 1：标记「正在瞄准」开始（按住滑条）。 */
  private beginAim = () => {
    this.container.table.cue.beginAimInteraction()
  }

  /** item 1：标记「正在瞄准」结束（松开滑条）。 */
  private endAim = () => {
    this.container.table.cue.endAimInteraction()
  }

  /** item 1：瞬时交互（滚轮 / 点球）→ 给辅助线一个短暂的可见窗口。 */
  private flashAim = () => {
    this.container.table.cue.flashAimInteraction()
  }

  /* ---------- v1.1.41：力度条容器自定义 pointer 事件 ---------- */
  private onPowerPointerDown = (e: PointerEvent) => {
    if (this.controlsDisabled) return
    if (!this.powerSliderContainerElement || !this.cuePowerElement) return
    e.preventDefault()
    const el = this.powerSliderContainerElement
    try {
      el.setPointerCapture(e.pointerId)
    } catch {
      /* 某些嵌入式 WebView 在非 primary pointer 上 setPointerCapture 会抛错，忽略 */
    }
    // v1.4.0：记录本次手势的 pointerId；capture 未成功时挂 window 兜底监听。
    // 此前 setPointerCapture 失败被静默吞掉，而 onPowerPointerMove 的
    // hasPointerCapture 守卫会把**所有**后续 move 丢弃 —— 力度条只响应
    // 按下那一下，之后手指怎么滑都不动，用户感知就是「力度条不跟手」。
    this.powerPointerId = e.pointerId
    if (!el.hasPointerCapture(e.pointerId)) {
      this.attachPowerWindowFallback()
    }
    // v1.3.93：按下时才量一次轨道几何，拖动全程复用（见 powerTrackRect）
    this.powerSliderDragging = true
    this.measurePowerTrack()
    this.beginAim()
    this.updatePowerFromPointer(e)
  }

  private onPowerPointerMove = (e: PointerEvent) => {
    if (this.controlsDisabled) return
    if (!this.powerSliderContainerElement || !this.cuePowerElement) return
    // v1.4.0：守卫改为 pointerId 校验。capture 正常时事件只会来自容器内，
    // fallback 模式下容器监听收不到滑出容器的 move，两者互不干扰；
    // 关键是不再因 hasPointerCapture 为 false 而丢掉合法的拖动事件。
    if (this.powerPointerId !== e.pointerId) return
    e.preventDefault()
    this.updatePowerFromPointer(e)
  }

  private onPowerPointerUp = (e: PointerEvent) => {
    const el = this.powerSliderContainerElement
    if (el && el.hasPointerCapture(e.pointerId)) {
      try {
        el.releasePointerCapture(e.pointerId)
      } catch {
        /* 无捕获时忽略 */
      }
    }
    // v1.4.0：摘掉 window 兜底监听并复位手势状态
    this.powerPointerId = null
    this.detachPowerWindowFallback()
    // v1.3.93：松手后回到「按 input 量化值」的常规路径，并丢弃缓存的几何。
    // 丢弃是为了让下次按下重新量 —— 期间可能旋转过屏幕 / 改变过窗口大小。
    this.powerSliderDragging = false
    this.powerTrackRect = null
    this.endAim()
  }

  // ---- v1.4.0：力度条 window 兜底监听 ----
  //
  // 两个触发场景：
  //   ① pointerdown 时 setPointerCapture 直接失败（部分 Android WebView
  //      在非 primary pointer / 触摸被浏览器判定为滚动的边缘情况）；
  //   ② 拖动中途 capture 被 WebView 静默释放（lostpointercapture）——
  //      此前监听直接把它当 pointerup 处理，拖动被强制结束，
  //      表现为「滑到一半力度条就不动了」。
  // 兜底 = window 捕获阶段挂 move/up/cancel，手指滑出容器也能持续收到。
  private powerPointerId: number | null = null
  private powerWindowFallback = false

  private attachPowerWindowFallback() {
    if (this.powerWindowFallback) return
    this.powerWindowFallback = true
    window.addEventListener("pointermove", this.onPowerPointerMoveWindow, true)
    window.addEventListener("pointerup", this.onPowerPointerUpWindow, true)
    window.addEventListener("pointercancel", this.onPowerPointerUpWindow, true)
  }

  private detachPowerWindowFallback() {
    if (!this.powerWindowFallback) return
    this.powerWindowFallback = false
    window.removeEventListener("pointermove", this.onPowerPointerMoveWindow, true)
    window.removeEventListener("pointerup", this.onPowerPointerUpWindow, true)
    window.removeEventListener("pointercancel", this.onPowerPointerUpWindow, true)
  }

  private onPowerPointerMoveWindow = (e: PointerEvent) => {
    if (e.pointerId !== this.powerPointerId) return
    this.updatePowerFromPointer(e)
  }

  private onPowerPointerUpWindow = (e: PointerEvent) => {
    if (e.pointerId !== this.powerPointerId) return
    this.onPowerPointerUp(e)
  }

  /**
   * v1.4.0：拖动中途 capture 丢失 —— 不再结束拖动，转入 window 兜底继续。
   * （旧实现把 lostpointercapture 直接绑到 onPowerPointerUp，WebView 手势
   * 判定一抖动就强制松手。）
   */
  private onPowerCaptureLost = (e: PointerEvent) => {
    if (!this.powerSliderDragging || e.pointerId !== this.powerPointerId) return
    this.attachPowerWindowFallback()
  }

  /**
   * v1.3.93：力度条轨道的几何缓存。
   *
   * 修的问题：`updatePowerFromPointer` 原先**每次 pointermove 都调
   * `getBoundingClientRect()`**。pointermove 在触摸屏上可达 120Hz，
   * 而 getBoundingClientRect 会强制浏览器同步重算布局（forced reflow）。
   * 更糟的是 `.power-track` 是 flex 子项、宽度会随右侧百分比文字变宽变窄，
   * 每次读到的 rect 可能抖动 —— 既慢又不准。用户感知就是「滑动不跟手」。
   *
   * 修法：在 pointerdown 时量一次并缓存，拖动全程复用；
   * 窗口尺寸变化（旋转/缩放）时失效重取。
   */
  private powerTrackRect: { left: number; width: number } | null = null
  /** v1.3.93：力度条是否正在被拖动（拖动中走精确比例通道，绕过 input 量化） */
  private powerSliderDragging = false
  /**
   * v1.3.93：拖动期间由球杆回灌的精确力度比例，用于切断「写值→回调→回写」回环。
   * 见 updatePowerSlider 的说明。
   */
  private lastAppliedRatio: number | null = null

  private measurePowerTrack() {
    const el = this.powerSliderContainerElement
    if (!el) return
    const track = el.querySelector(".power-track") as HTMLElement | null
    const rect = (track ?? el).getBoundingClientRect()
    if (rect.width <= 0) {
      this.powerTrackRect = null
      return
    }
    this.powerTrackRect = { left: rect.left, width: rect.width }
  }

  /** 根据 pointer 坐标把轨道宽度映射到 [0,1]，写回 input.value 并触发 powerChanged */
  private updatePowerFromPointer(e: PointerEvent) {
    const el = this.powerSliderContainerElement
    const input = this.cuePowerElement
    if (!el || !input) return
    // v1.2.4：触摸坐标必须映射到【视觉轨道 .power-track】的矩形，而不是外层容器。
    // 外层容器包含左侧 78px 百分比文字 + 14px 内边距，而 8 球与橙红填充都以
    // .power-track 宽度为基准（left:var(--p)），两者坐标系不同会导致
    // 「实际力度位置在手指右侧（不跟手）」。改用 track 的 left/width 后，
    // 触点与 8 球位置一一对应，力度条真正跟手。
    //
    // v1.3.93：改为用缓存的 rect（见 powerTrackRect）。缓存为空时（首次
    // pointerdown 未经 measure、或窗口刚变化）补量一次，保证不返回错误值。
    if (!this.powerTrackRect) this.measurePowerTrack()
    const cached = this.powerTrackRect
    if (!cached) return
    const x = e.clientX - cached.left
    const ratio = Math.max(0, Math.min(1, x / cached.width))
    if (this.powerSliderDragging) {
      // v1.3.93：拖动中跳过 input.value 的字符串量化。
      // 原生 input[type=range] 的 step="0.01" 会把写回值量化到 100 档，
      // 快速拖动时力度呈阶梯跳变、手感发涩。这里直接把精确比例交给 cue，
      // value 只作为「非拖动场景（键盘/程序写入）」的回退通道。
      this.applyPowerRatio(ratio)
      return
    }
    input.value = ratio.toString()
    this.powerChanged()
  }

  /**
   * v2.14.0：供沉浸模式竖向拉杆调用 —— 精确设置力度比例并刷新全部视觉。
   * 内部复用 applyPowerRatio（与横向力度条拖动同一通道，不绕过任何限位/回灌）。
   */
  setPowerFromRail(ratio: number) {
    if (this.controlsDisabled) return
    this.applyPowerRatio(Math.max(0, Math.min(1, ratio)))
  }

  /** v1.3.93：绕过 input 量化，直接把 [0,1] 比例下发给球杆并刷新视觉 */
  private applyPowerRatio(ratio: number) {
    this.flashAim()
    this.lastAppliedRatio = ratio
    this.container.table.cue.setPower(ratio)
    // 精确比例写进 DOM 只是为了视觉与后续读取一致，这里用 toFixed(4) 而非
    // 依赖 step 量化，避免「手感准了但数字显示跳档」。
    if (this.cuePowerElement) {
      this.cuePowerElement.value = ratio.toFixed(4)
    }
    this.updatePowerProgress(ratio)
  }

  /* ---------- v1.3.93：击球点盘的 pointer 事件 ---------- */
  private onSpinPointerDown = (e: PointerEvent) => {
    if (this.controlsDisabled) return
    // preventDefault：阻止 Android WebView 把手势判定成滚动/长按选择，
    // 否则会在拖动中途派发 pointercancel 把滑动打断（力度条早已这么做，
    // 击球点盘此前漏了这一步）。
    e.preventDefault()
    try {
      this.cueBallElement?.setPointerCapture(e.pointerId)
    } catch {
      /* 非 primary pointer 上可能抛错，忽略 */
    }
    // v1.5.4：拖动打点期间显示 3D 路线（白球行进线 + 母球碰后预测线 +
    // 被击球去袋虚线）。此前打点盘没有挂 beginAimInteraction，isAiming()
    // 恒为 false，AimLine 在拖打点时从不绘制 —— 用户看到的「调整击球点
    // 时看不到白球和被击球的路线」。按住即进入瞄准交互，松手结束；
    // 拖动中每帧 setSpin → updateTargetLine，路线实时随打点变化。
    this.container.table.cue.beginAimInteraction()
    this.adjustSpin(e)
  }

  private onSpinPointerMove = (e: PointerEvent) => {
    if (this.controlsDisabled) return
    // 仅在持有捕获时响应：pointerdown 已把指针锁给白球，
    // 因此这里不再需要判断 e.buttons（触摸事件里它恒为 0）。
    if (this.cueBallElement?.hasPointerCapture(e.pointerId)) {
      e.preventDefault()
      this.adjustSpin(e)
    }
  }

  private onSpinPointerUp = (e: PointerEvent) => {
    const el = this.cueBallElement
    if (el && el.hasPointerCapture(e.pointerId)) {
      try {
        el.releasePointerCapture(e.pointerId)
      } catch {
        /* 无捕获时忽略 */
      }
    }
    // v1.5.4：与 onSpinPointerDown 的 beginAimInteraction 配对；pointercancel
    // 也走这里，计数不会泄漏。
    this.container.table.cue.endAimInteraction()
  }

  readDimensions() {
    this.ballWidth = this.cueBallElement?.offsetWidth ?? 0
    this.ballHeight = this.cueBallElement?.offsetHeight ?? 0
    this.tipRadius = (this.cueTipElement?.offsetWidth ?? 0) / 2
  }

  /**
   * v1.3.93：把指针位置换算成击球点偏移。
   *
   * 与旧版的唯一实质区别是坐标来源：不再用 e.offsetX/offsetY（参照系会随
   * 事件目标在子元素间跳变），改为白球外框的 getBoundingClientRect + clientX。
   * 这样无论指针压在高光伪元素、杆头还是白球本体上，算出来的都是同一个
   * 以白球中心为原点的归一化坐标。
   */
  adjustSpin(e: PointerEvent) {
    if (this.controlsDisabled || !this.cueBallElement) return
    this.applySpinFromPointer(this.cueBallElement, e)
  }

  /**
   * v2.14.0：把某个白球盘（弹窗大圆盘 / 左下常驻盘）上的指针位置换算成击球点偏移。
   * 统一点击与拖动两条路径，两处盘面共用同一套换算（含 avoid=false 说明）。
   */
  private applySpinFromPointer(el: HTMLElement, e: PointerEvent) {
    this.readDimensions()
    const rect = el.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const halfW = rect.width / 2
    const halfH = rect.height / 2
    // v1.2.5：弹出面板里选击球点属于「打点偏好」设置，不应被球桌几何的
    // 避免逻辑（avoidCueTouchingOtherBall）强制上移，否则白球贴球时下半部分
    // 选不中。故传入 avoid=false，让玩家能自由选择任意打点（含低杆/下半部分）。
    this.container.table.cue.setSpin(
      new Vector3(
        -(e.clientX - rect.left - halfW) / halfW / AimInputs.TIP_SCALE,
        -(e.clientY - rect.top - halfH) / halfH / AimInputs.TIP_SCALE
      ),
      this.container.table,
      false
    )
    this.container.lastEventTime = performance.now()
  }

  /* ---------- v2.16.0：左下白球 / 抬杆按钮 —— 按住弹大浮层、滑动改值、抬手缩回 ---------- */
  private dockPointerId: number | null = null
  private dockDownX = 0
  private dockDownY = 0
  private dockStartX = 0
  private dockStartY = 0
  private dockMoved = false
  private lastDockTapAt = -1e9
  private tiltPointerId: number | null = null
  private tiltDownY = 0
  private tiltStartElev = 0
  /** 抬杆可调上限（与 AngleInput 的 72° 一致） */
  private static readonly TILT_MAX = (2 * Math.PI) / 5
  /** 抬杆拖动全量程（px）：上滑 150px = 0° → 72° */
  private static readonly TILT_TRAVEL = 150

  /**
   * 把浮层定位在「手指右上方」：底边高于手指 12px、左边在手指右侧 16px，
   * 并夹在视口安全区内（右侧/顶部放不下时回退到屏幕边缘）。
   */
  private openHoldPad(el: HTMLElement | null, x: number, y: number): void {
    if (!el) return
    if (el.hidden) el.hidden = false
    const rect = el.getBoundingClientRect()
    const w = rect.width || (el === this.spinPadElement ? 172 : 184)
    const h = rect.height || (el === this.spinPadElement ? 172 : 140)
    const vw = (typeof window !== "undefined" && window.innerWidth) || 360
    const vh = (typeof window !== "undefined" && window.innerHeight) || 640
    const margin = 8
    let left = Math.max(margin, x + 16)
    if (left + w > vw - margin) left = Math.max(margin, vw - w - margin)
    let top = y - h - 12
    if (top + h > vh - margin) top = Math.max(margin, vh - h - margin)
    if (top < margin) top = margin
    el.style.left = Math.round(left) + "px"
    el.style.top = Math.round(top) + "px"
    el.setAttribute("aria-hidden", "false")
    el.classList.add("is-open")
  }

  private closeHoldPad(el: HTMLElement | null): void {
    if (!el) return
    el.classList.remove("is-open")
    el.setAttribute("aria-hidden", "true")
  }

  private onDockPointerDown = (e: PointerEvent) => {
    if (this.controlsDisabled || !this.spinDockBallElement) return
    if (e.pointerType === "mouse" && e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    this.dockPointerId = e.pointerId
    this.dockDownX = e.clientX
    this.dockDownY = e.clientY
    this.dockStartX = this.container.table.cue.aim.offset.x
    this.dockStartY = this.container.table.cue.aim.offset.y
    this.dockMoved = false
    try {
      this.spinDockElement?.setPointerCapture(e.pointerId)
    } catch {
      /* 捕获失败时由 window 监听兜底 */
    }
    this.spinDockElement?.classList.add("is-dragging")
    this.openHoldPad(this.spinPadElement, e.clientX, e.clientY)
    // 与弹窗圆盘一致：拖动打点期间显示 3D 击球路线
    this.container.table.cue.beginAimInteraction()
    window.addEventListener("pointermove", this.onDockPointerMove, true)
    window.addEventListener("pointerup", this.onDockPointerUp, true)
    window.addEventListener("pointercancel", this.onDockPointerUp, true)
  }

  private onDockPointerMove = (e: PointerEvent) => {
    if (e.pointerId !== this.dockPointerId || !this.spinDockBallElement) return
    if (this.controlsDisabled) return
    e.preventDefault()
    const dx = e.clientX - this.dockDownX
    const dy = e.clientY - this.dockDownY
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) this.dockMoved = true
    // 相对位移映射：滑满浮层白球的一整条直径 = 打点满量程（与弹窗圆盘同一灵敏度）
    const rect = this.spinPadBallElement?.getBoundingClientRect()
    const half = rect && rect.width > 0 ? rect.width / 2 : 74
    const nx = this.dockStartX - dx / half / AimInputs.TIP_SCALE
    const ny = this.dockStartY - dy / half / AimInputs.TIP_SCALE
    this.container.table.cue.setSpin(
      new Vector3(nx, ny, 0),
      this.container.table,
      false
    )
    this.container.lastEventTime = performance.now()
  }

  private onDockPointerUp = (e: PointerEvent) => {
    if (e.pointerId !== this.dockPointerId) return
    const cancelled = e.type === "pointercancel"
    const moved = this.dockMoved
    this.dockPointerId = null
    this.dockMoved = false
    this.spinDockElement?.classList.remove("is-dragging")
    this.closeHoldPad(this.spinPadElement)
    this.container.table.cue.endAimInteraction()
    try {
      if (this.spinDockElement?.hasPointerCapture(e.pointerId)) {
        this.spinDockElement.releasePointerCapture(e.pointerId)
      }
    } catch {
      /* 无捕获时忽略 */
    }
    window.removeEventListener("pointermove", this.onDockPointerMove, true)
    window.removeEventListener("pointerup", this.onDockPointerUp, true)
    window.removeEventListener("pointercancel", this.onDockPointerUp, true)
    if (cancelled || moved) return
    // 双击回中：第一下只是落点，第二下紧跟着把击球点复位到中心
    const now = performance.now()
    if (now - this.lastDockTapAt < 340) {
      this.lastDockTapAt = -1e9
      this.resetSpin(null)
    } else {
      this.lastDockTapAt = now
    }
  }

  /* ---------- v2.16.0：抬杆按钮（按住弹面板，上下滑动调节） ---------- */
  private onTiltDockPointerDown = (e: PointerEvent) => {
    if (this.controlsDisabled) return
    if (e.pointerType === "mouse" && e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    this.tiltPointerId = e.pointerId
    this.tiltDownY = e.clientY
    this.tiltStartElev = this.container.table.cue.aim.elevation
    try {
      this.tiltDockElement?.setPointerCapture(e.pointerId)
    } catch {
      /* 捕获失败由 window 监听兜底 */
    }
    this.tiltDockElement?.classList.add("is-active")
    this.openHoldPad(this.tiltPadElement, e.clientX, e.clientY)
    this.updateTiltPad(this.tiltStartElev)
    window.addEventListener("pointermove", this.onTiltPointerMove, true)
    window.addEventListener("pointerup", this.onTiltPointerUp, true)
    window.addEventListener("pointercancel", this.onTiltPointerUp, true)
  }

  private onTiltPointerMove = (e: PointerEvent) => {
    if (e.pointerId !== this.tiltPointerId) return
    if (this.controlsDisabled) return
    e.preventDefault()
    const dy = e.clientY - this.tiltDownY
    const max = AimInputs.TILT_MAX
    const next =
      this.tiltStartElev - (dy / AimInputs.TILT_TRAVEL) * max
    const elev = Math.max(0, Math.min(max, next))
    this.container.table.cue.setElevation(elev)
    this.updateTiltPad(this.container.table.cue.aim.elevation)
    this.container.lastEventTime = performance.now()
  }

  private onTiltPointerUp = (e: PointerEvent) => {
    if (e.pointerId !== this.tiltPointerId) return
    this.tiltPointerId = null
    this.tiltDockElement?.classList.remove("is-active")
    this.closeHoldPad(this.tiltPadElement)
    try {
      if (this.tiltDockElement?.hasPointerCapture(e.pointerId)) {
        this.tiltDockElement.releasePointerCapture(e.pointerId)
      }
    } catch {
      /* 无捕获时忽略 */
    }
    window.removeEventListener("pointermove", this.onTiltPointerMove, true)
    window.removeEventListener("pointerup", this.onTiltPointerUp, true)
    window.removeEventListener("pointercancel", this.onTiltPointerUp, true)
  }

  /** 同步抬杆浮层：角度数字 + 示意杆的倾角（--tilt 由 CSS 驱动） */
  private updateTiltPad(elev: number) {
    const deg = (Math.max(0, elev) * 180) / Math.PI
    if (this.tiltPadValElement) {
      this.tiltPadValElement.textContent = Math.round(deg) + "°"
    }
    this.tiltPadGaugeElement?.style.setProperty("--tilt", deg.toFixed(1) + "deg")
  }

  /** v2.16.0：按住浮层继承「白球弹窗透明度 / 圆点透明度」两个既有设置 */
  private applyPadOpacity() {
    const s = Settings.get()
    this.applyCuePopupOpacity(s.cuePopupOpacity)
    this.applySpinDotOpacity(s.spinDotOpacity ?? 1)
  }

  /** v2.16.0：球杆主题变更时同步右侧竖向球杆的配色（由 Cue.applyCueTheme 调用） */
  refreshCueTheme(themeId?: string) {
    this.powerRail?.refreshTheme(themeId)
  }

  resetSpin = (_: any) => {
    if (this.controlsDisabled) {
      return
    }
    this.container.table.cue.setSpin(new Vector3(0, 0, 0), this.container.table)
    this.updateVisualState(0, 0)
    this.container.lastEventTime = performance.now()
  }

  /**
   * v1.22.8：击球点快捷档。
   *
   * 手机上把白球圆盘拖到「中心下方 10%」只有约 5 像素，极难精确选中「中低杆」，
   * 常见是拖成中杆（完全不动）或低杆过头（大幅回缩）。三个按钮直接落位到
   * 标准档位：配合较轻的力度即可稳定做出「中低杆小斯登 / 母球平移走位」。
   *
   * 档位取 ±0.25（约满杆 55%）：低杆既不至于一碰就大幅回缩，又能明显区别于
   * 中杆；中杆按钮等价于复位。
   */
  private onSpinPresetClick = (e: Event) => {
    if (this.controlsDisabled) return
    const kind = (e.currentTarget as HTMLElement).dataset.spin
    const y = kind === "high" ? 0.25 : kind === "low" ? -0.25 : 0
    this.container.table.cue.setSpin(
      new Vector3(0, y, 0),
      this.container.table,
      false
    )
    this.updateVisualState(0, y)
    this.container.lastEventTime = performance.now()
  }

  /** 依据当前 offset.y 高亮对应快捷档（拖拽圆盘 / 点按钮 / 复位都会同步） */
  private syncSpinPresetActive(y: number) {
    this.spinPresetElements.forEach((btn) => {
      const k = btn.dataset.spin
      const on =
        k === "center" ? Math.abs(y) < 0.08 : k === "low" ? y <= -0.08 : y >= 0.08
      btn.classList.toggle("is-active", on)
    })
  }

  /**
   * v1.8.12：把击球点圆点透明度应用到 UI（#cueTip）并写回滑块/数值标签。
   * opacity 为 0~1；滑块是 10~100 的整数百分比。
   */
  private applySpinDotOpacity(opacity: number) {
    const clamped = Math.min(1, Math.max(0.1, Number.isFinite(opacity) ? opacity : 1))
    if (this.cueTipElement) {
      this.cueTipElement.style.opacity = String(clamped)
    }
    // v2.16.0：按住弹出的大号白球盘小圆点同步透明度
    if (this.spinPadDotElement) {
      this.spinPadDotElement.style.opacity = String(clamped)
    }
    const pct = Math.round(clamped * 100)
    if (this.spinDotOpacityElement) {
      this.spinDotOpacityElement.value = String(pct)
    }
    if (this.spinDotOpacityValueElement) {
      this.spinDotOpacityValueElement.textContent = pct + "%"
    }
  }

  /** 滑块 input 事件：实时应用 + 持久化 */
  private onSpinDotOpacityChange = () => {
    const el = this.spinDotOpacityElement
    if (!el) return
    const opacity = Number(el.value) / 100
    this.applySpinDotOpacity(opacity)
    Settings.set("spinDotOpacity", opacity)
  }

  /**
   * v1.18.12：白球弹窗整体透明度。opacity 直接作用于整个 #cueballPopup，
   * 背景/边框/文字/滑块/圆点一起淡化，不遮挡球台视野。范围 0.2~1。
   */
  private applyCuePopupOpacity(opacity: number) {
    const clamped = Math.min(1, Math.max(0.2, Number.isFinite(opacity) ? opacity : 1))
    if (this.cuePopupElement) {
      this.cuePopupElement.style.opacity = String(clamped)
    }
    // v2.16.0：按住弹出的大号白球盘同步透明度
    if (this.spinPadBallElement) {
      this.spinPadBallElement.style.opacity = String(clamped)
    }
    const pct = Math.round(clamped * 100)
    if (this.cuePopupOpacityElement) {
      this.cuePopupOpacityElement.value = String(pct)
    }
    if (this.cuePopupOpacityValueElement) {
      this.cuePopupOpacityValueElement.textContent = pct + "%"
    }
  }

  /** v1.18.12：白球弹窗整体透明度滑块：实时应用 + 持久化 */
  private onCuePopupOpacityChange = () => {
    const el = this.cuePopupOpacityElement
    if (!el) return
    const opacity = Number(el.value) / 100
    this.applyCuePopupOpacity(opacity)
    Settings.set("cuePopupOpacity", opacity)
  }

  updateVisualState(x: number, y: number) {
    const px = (-(x * AimInputs.TIP_SCALE) / 2 + 0.5) * 100
    const py = (-(y * AimInputs.TIP_SCALE) / 2 + 0.5) * 100
    const elt = this.cueTipElement?.style
    if (elt) {
      // Use percentages so the tip scales automatically with the ball
      elt.left = px.toString() + "%"
      elt.top = py.toString() + "%"
      elt.transform = "translate(-50%, -50%)"
    }
    // v2.14.0：左下常驻白球盘的小圆点与弹窗盘保持同一位置
    const dockDot = this.spinDockDotElement?.style
    if (dockDot) {
      dockDot.left = px.toString() + "%"
      dockDot.top = py.toString() + "%"
    }
    // v2.16.0：按住弹出的大号白球盘小圆点同步
    const padDot = this.spinPadDotElement?.style
    if (padDot) {
      padDot.left = px.toString() + "%"
      padDot.top = py.toString() + "%"
    }
    // v1.22.8：快捷档高亮随击球点同步
    this.syncSpinPresetActive(y)
    // v2.16.0：扇形快捷（高/低杆 / 写实档）高亮同步
    this.fanDock?.sync()
    this.showOverlap()
  }

  showOverlap() {
    if (this.objectBallStyle) {
      const table = this.container.table
      if (table.cue) {
        const dir = unitAtAngle(table.cue.aim.angle)
        const closest = this.overlap.getOverlapOffset(table.cueball, dir)
        if (closest) {
          this.readDimensions()
          this.objectBallStyle.visibility = "visible"
          this.objectBallStyle.left =
            (closest.overlap * this.ballWidth) / 2 +
            this.cueBallElement.offsetLeft +
            "px"
          this.objectBallStyle.backgroundColor = new Color(0, 0, 0)
            .lerp(closest.ball.ballmesh.color, 0.5)
            .getStyle()
          if (this.objectBallOverlap) {
            const overlapPercent = Math.round(
              (1 - Math.min(Math.abs(closest.overlap) / 2, 1)) * 100
            )
            this.objectBallOverlap.innerText = overlapPercent + "%"
          }
        } else {
          this.objectBallStyle.visibility = "hidden"
          if (this.objectBallOverlap) {
            this.objectBallOverlap.innerText = ""
          }
        }
      }
    }
  }

  /** 角度数据回灌到横向滑动条（Cue 在任何角度变化后调用） */
  updateAimAngleSlider() {
    this.aimSlider?.sync()
  }

  /** 设置面板改了「横向瞄准滑动条」开关后重新应用显隐 */
  applyAimSliderVisibility() {
    this.aimSlider?.applyVisibility()
  }

  private updatePowerProgress(ratioOverride?: number) {
    if (this.cuePowerElement) {
      const ratio =
        ratioOverride ?? Number(this.cuePowerElement.value)
      // v2.14.0：右侧竖向拉杆与横向力度条共用同一份力度值
      this.powerRail?.sync(ratio)
      const percent = ratio * 100
      // v1.1.29：--p 设在容器上，轨道填充与 8 球滑块共用同一进度
      this.powerSliderContainerElement?.style.setProperty("--p", percent + "%")
      // v1.4.0：整数百分比没有变化就不写 innerText —— 文字内容一变，
      // flex 兄弟的宽度重排会拖累同帧的 move 处理（120Hz 触摸采样下
      // 每次 move 都重排一次，是「拖动手感发涩」的最后一处来源）。
      const text = Math.round(percent) + "%"
      if (this.cuePowerPercentElement && this.lastPowerText !== text) {
        this.lastPowerText = text
        this.cuePowerPercentElement.innerText = text
      }
    }
  }
  /** v1.4.0：力度百分比文字缓存（内容不变不写 DOM） */
  private lastPowerText: string | null = null

  powerChanged = (_?: unknown) => {
    if (this.controlsDisabled) {
      return
    }
    this.flashAim()
    this.container.table.cue.setPower(Number(this.cuePowerElement.value))
    this.updatePowerProgress()
  }

  tiltChanged = (_: any) => {
    if (this.controlsDisabled || !this.cueTiltElement) {
      return
    }
    this.container.table.cue.setElevation(this.cueTiltElement.elevation)
    this.container.lastEventTime = performance.now()
  }

  updatePowerSlider(power: number) {
    if (!this.cuePowerElement) return
    // v1.3.93：拖动中切断回环。
    //
    // 原先的调用链是个闭环：
    //   pointermove → updatePowerFromPointer（写 input.value → powerChanged）
    //     → cue.setPower() → cue.updateAimInput() → aimInputs.updatePowerSlider()
    //     → 又写一次 input.value + updatePowerProgress()
    //
    // 结果每次 pointermove 都跑两遍 DOM 写 + 两遍 style.setProperty，
    // 拖动越频繁越卡，表现为「跟不上手指」。
    //
    // 拖动期间力度值已由 applyPowerRatio 精确下发，球杆的回灌值与它同源，
    // 再写一遍 DOM 纯属重复劳动。用 1e-4 容差判断：只有真正不同（例如
    // 球杆内部按物理约束 clamp 过）才回写，保证不丢修正。
    if (this.powerSliderDragging && this.lastAppliedRatio !== null) {
      if (Math.abs(power - this.lastAppliedRatio) < 1e-4) return
    }
    this.cuePowerElement.value = String(power)
    this.updatePowerProgress()
  }

  updateTiltSlider(elevation: number) {
    if (this.cueTiltElement) {
      this.cueTiltElement.elevation = elevation
    }
    // v2.16.0：抬杆浮层的角度读数 / 示意杆同步（任意来源的抬杆变化都走这里）
    this.updateTiltPad(elevation)
  }

  hit = (_: any) => {
    if (this.controlsDisabled) {
      return
    }
    this.container.table.cue.setPower(Number(this.cuePowerElement?.value))
    this.container.inputQueue.push(new Input(0, "SpaceUp"))
  }

  /**
   * The "Hit" animation logic for the slider.
   * v1.2.11 #F8：改为 no-op。原先击球后先清 0 再补间回目标值，
   * 用户要求击球后维持原百分比进度不动，故不再做任何视觉动画。
   * 签名保留以防其它引用。
   */
  animateSliderHit() {
    // v1.2.11 #F8：不再先清 0 再回弹，维持用户设定百分比
  }

  mousewheel = (e: { ctrlKey: any; preventDefault: () => void; deltaY: number }) => {
    if (e.ctrlKey) {
      e.preventDefault()
      return
    }
    if (this.controlsDisabled) {
      return
    }
    if (this.cuePowerElement) {
      this.flashAim()
      this.cuePowerElement.value = (
        Number(this.cuePowerElement.value) -
        Math.sign(e.deltaY) / 10
      ).toString()
      this.container.table.cue.setPower(Number(this.cuePowerElement.value))
      this.updatePowerProgress()
      this.container.lastEventTime = performance.now()
    }
  }
}
