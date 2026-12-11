import { Container } from "../container/container"
import { WatchShot } from "../controller/watchshot"
import { getButton } from "../utils/dom"
import { VERSION } from "../utils/version"
import { Session } from "../network/client/session"
import { ConcedeEvent } from "../events/concedeevent"

export class Menu {
  container: Container
  share: HTMLButtonElement
  diagram: HTMLButtonElement
  camera: HTMLButtonElement
  farViewBtn: HTMLButtonElement
  concede: HTMLButtonElement
  menu: HTMLButtonElement
  analysis: HTMLButtonElement

  /** v1.23.31：长按远台按钮弹出的距离滑杆 */
  private farZoomPop: HTMLDivElement | null = null
  private farZoomRange: HTMLInputElement | null = null
  private farZoomTimer: number | null = null
  private farZoomLongPressed = false
  /** 长按未松手时继续拖动：记录指针与起始位置 */
  private farZoomDragPointer: number | null = null
  private farZoomDragStartX = 0
  private farZoomDragStartY = 0
  private farZoomDragStartDist = 0
  /**
   * v1.23.47：本次长按调的是哪个距离 —— "top"=俯视高度（纵向滑杆），
   * "far"=全桌机位远近（横向滑杆）。在长按触发瞬间按当前视角锁定，拖动中不变。
   */
  private farZoomTarget: "top" | "far" = "far"

  disabled = true

  constructor(container) {
    this.container = container

    this.share = this.getElement("share")
    this.diagram = this.getElement("diagram")
    this.camera = this.getElement("camera")
    this.farViewBtn = this.getElement("farViewBtn")
    this.concede = this.getElement("concede")
    this.menu = this.getElement("menu")
    this.analysis = this.getElement("analysis")

    this.setShareVisible(false)
    this.setDiagramVisible(false)
    if (this.camera) {
      this.camera.onclick = (_) => {
        this.adjustCamera()
      }
    }
    // v1.18.9：右上角独立全桌视角按钮 —— 短按一键直达 farView，再点回瞄准。
    // v1.23.31：长按改为弹出距离滑杆，滑杆拖动过程连续改变全桌机位远近。
    if (this.farViewBtn) {
      this.farViewBtn.onclick = (_) => {
        if (this.farZoomLongPressed) {
          // 长按已经处理过，浏览器补发的 click 不再切换视角
          this.farZoomLongPressed = false
          return
        }
        const camera = this.container.view.camera
        // v2.0.6：长按弹出的距离滑杆会一直显示，用户再点一次远台按钮通常是
        // 想把它收起。若此时滑杆正开着就只关滑杆、不切视角——否则这一下短按
        // 会 toggleFarView() 把俯视切成全桌，导致下一次长按误判成横向滑杆。
        // 滑杆关着时点按钮仍照常切换视角（功能可达性不变）。
        if (this.farZoomPop && !this.farZoomPop.hasAttribute("hidden")) {
          this.closeFarZoomSlider()
          this.container.lastEventTime = performance.now()
          return
        }
        const isFar = camera.toggleFarView()
        this.farViewBtn.classList.toggle("active", isFar)
        this.closeFarZoomSlider()
        this.container.lastEventTime = performance.now()
      }
      this.setupFarZoomSlider()
    }
    if (this.menu) {
      this.menu.onclick = (_) => {
        this.toggleHelpOverlay()
      }
    }
    const closeBtn = document.getElementById("helpClose")
    if (closeBtn) {
      closeBtn.onclick = () => {
        const overlay = document.getElementById("helpOverlay")
        overlay?.setAttribute("hidden", "true")
      }
    }
    if (this.concede) {
      this.concede.onclick = (_) => {
        this.container.notification.show(
          {
            type: "Info",
            title: "认输本局",
            subtext: "确认后本局判负",
            extra:
              '<button class="notification-btn" data-notification-action="concede-confirm">确认认输</button>' +
              '<button class="notification-btn" data-notification-action="concede-cancel">继续比赛</button>',
            duration: 0,
          },
          0,
          {
            "concede-confirm": () => {
              this.container.notification.clear()
              if (Session.isBotMode()) {
                this.container.updateController(
                  this.container.rules.handleGameEnd(false)
                )
              } else {
                this.container.updateController(
                  this.container.rules.handleGameEnd(false)
                )
                this.container.sendEvent(new ConcedeEvent())
              }
            },
            "concede-cancel": () => this.container.notification.clear(),
          }
        )
      }
    }
  }

  adjustCamera() {
    const camera = this.container.view.camera
    if (
      this.container.controller instanceof WatchShot &&
      camera.mode === camera.topView
    ) {
      camera.cycleModeToAimz(
        this.container.table.balls,
        this.container.table.cue.aim
      )
    } else {
      camera.cycleMode(this.container.table.balls, this.container.table.cue.aim)
    }
    this.container.lastEventTime = performance.now()
  }

  /**
   * v1.23.31：长按右上角远台按钮 → 弹出距离滑杆。
   *
   * - 短按（<420ms）仍是原来的「进入/退出全桌视角」；
   * - 长按先确保进入全桌视角，再把当前距离映射成滑杆位置；
   * - 滑杆 0 = 最短距离（旧默认构图，整桌 + 桌腿），100 = 最远；
   * - 拖动期间持续写 camera.farCam.dist，画面每帧跟随，松手即停。
   */
  private setupFarZoomSlider() {
    const btn = this.farViewBtn
    if (!btn) return

    const pop = document.createElement("div")
    pop.id = "farZoomSlider"
    pop.className = "far-zoom-slider"
    pop.setAttribute("hidden", "")
    pop.innerHTML = `
      <div class="far-zoom-title">远台距离</div>
      <input class="far-zoom-range" type="range" min="0" max="100" step="1" value="0" aria-label="远台距离" />
      <div class="far-zoom-scale"><span>近</span><span>远</span></div>
    `
    document.body.appendChild(pop)
    this.farZoomPop = pop
    const range = pop.querySelector("input") as HTMLInputElement
    this.farZoomRange = range

    range.addEventListener("input", () => {
      // 轨道金色填充跟随数值（纵向滑杆自定义 appearance 后需手动同步）
      this.syncFarZoomFill(Number(range.value))
      const camera = this.container.view.camera
      const t = Number(range.value) / 100
      if (this.farZoomTarget === "top") {
        // v1.23.47：俯视视角——调 CameraTop.zoomFactor（纵向滑杆）
        const { min, max } = camera.topDistanceRange()
        camera.setTopDistance(min + (max - min) * t)
      } else {
        const { min, max } = camera.farDistanceRange()
        camera.setFarDistance(min + (max - min) * t)
      }
      this.container.lastEventTime = performance.now()
    })
    // 滑杆在 view.element 内，别让全桌手势/滚轮改力度抢走事件
    range.addEventListener("pointerdown", (e) => e.stopPropagation())
    range.addEventListener("wheel", (e) => e.stopPropagation(), { passive: true })

    const clear = () => {
      this.clearFarZoomTimer()
      if (this.farZoomDragPointer !== null) this.farZoomDragPointer = null
    }
    btn.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return
      this.farZoomLongPressed = false
      this.clearFarZoomTimer()
      this.farZoomTimer = globalThis.setTimeout(() => {
        this.farZoomTimer = null
        this.farZoomLongPressed = true
        const camera = this.container.view.camera
        // v2.0.7：farZoomTarget 只决定调俯视高度还是全桌远近（功能语义）；
        // 滑杆方向统一为纵向，与视角无关。
        this.farZoomTarget = camera.mode === camera.topView ? "top" : "far"
        this.farZoomDragPointer = e.pointerId
        this.farZoomDragStartX = e.clientX
        this.farZoomDragStartY = e.clientY
        this.farZoomDragStartDist =
          this.farZoomTarget === "top"
            ? camera.getTopDistance()
            : camera.getFarDistance()
        this.openFarZoomSlider()
      }, 420)
    })
    btn.addEventListener("pointerup", clear)
    btn.addEventListener("pointercancel", clear)
    btn.addEventListener("pointerleave", () => this.clearFarZoomTimer())
    btn.addEventListener("contextmenu", (e) => e.preventDefault())

    // 「继续滑动」：长按弹出滑杆后手指不抬起，继续滑动即改变距离。
    //   v2.0.7：滑杆统一纵向——向上滑拉远、向下滑拉近（俯视/全桌手感一致）。
    // 抬起后滑杆仍可用常规拖动方式操作（见上面 range 的 input 监听）。
    globalThis.addEventListener(
      "pointermove",
      (e) => {
        if (this.farZoomDragPointer !== e.pointerId) return
        const camera = this.container.view.camera
        const isTop = this.farZoomTarget === "top"
        const { min, max } = isTop
          ? camera.topDistanceRange()
          : camera.farDistanceRange()
        // 位移取 [0,1]：统一纵滑杆看 Y（上滑为正）；调俯视还是全桌由 isTop 决定
        const delta = (this.farZoomDragStartY - e.clientY) / 200
        const t = Math.max(0, Math.min(1, delta))
        const dist = this.farZoomDragStartDist + (max - this.farZoomDragStartDist) * t
        if (isTop) camera.setTopDistance(dist)
        else camera.setFarDistance(dist)
        if (this.farZoomRange) {
          const actual = isTop ? camera.getTopDistance() : camera.getFarDistance()
          this.setFarZoomValue(
            Math.round(((actual - min) / (max - min || 1)) * 100)
          )
        }
        this.container.lastEventTime = performance.now()
      },
      true
    )
    globalThis.addEventListener("pointerup", (e) => {
      if (this.farZoomDragPointer === e.pointerId) this.farZoomDragPointer = null
    }, true)
    globalThis.addEventListener("pointercancel", (e) => {
      if (this.farZoomDragPointer === e.pointerId) this.farZoomDragPointer = null
    }, true)

    // 点滑杆和按钮以外的地方收起滑杆
    globalThis.addEventListener(
      "pointerdown",
      (e) => {
        const t = e.target as Node | null
        if (t && !pop.contains(t) && !btn.contains(t)) {
          this.closeFarZoomSlider()
        }
      },
      true
    )
  }

  /** 统一设置滑杆数值，并同步轨道金色填充（纵向自定义 appearance 后需手动） */
  private setFarZoomValue(v: number) {
    if (!this.farZoomRange) return
    const clamped = Math.max(0, Math.min(100, v))
    this.farZoomRange.value = String(clamped)
    this.syncFarZoomFill(clamped)
  }

  /** 轨道填充比例 = 数值百分比；仅纵向（俯视）面板用到该 CSS 变量 */
  private syncFarZoomFill(v: number) {
    this.farZoomPop?.style.setProperty(
      "--far-zoom-fill",
      `${Math.max(0, Math.min(100, v))}%`
    )
  }

  private clearFarZoomTimer() {
    if (this.farZoomTimer !== null) {
      globalThis.clearTimeout(this.farZoomTimer)
      this.farZoomTimer = null
    }
  }

  private openFarZoomSlider() {
    const camera = this.container.view.camera
    const isTop = this.farZoomTarget === "top"
    if (!isTop && camera.mode !== camera.farView) {
      // 全桌模式沿用旧行为：先切进全桌视角再弹滑杆。
      // 俯视模式不切视角——保持在俯视，只调它的高度。
      camera.toggleFarView()
      this.farViewBtn.classList.add("active")
    }
    const { min, max } = isTop
      ? camera.topDistanceRange()
      : camera.farDistanceRange()
    const current = isTop ? camera.getTopDistance() : camera.getFarDistance()
    const t = (current - min) / (max - min || 1)
    if (this.farZoomRange) {
      this.setFarZoomValue(Math.round(Math.max(0, Math.min(1, t)) * 100))
      this.farZoomRange.setAttribute(
        "aria-label",
        isTop ? "俯视距离" : "远台距离"
      )
    }
    // 标题文案随视角切换；滑杆方向统一纵向（v2.0.7），刻度"近/远"两种视角一致
    const title = this.farZoomPop?.querySelector(".far-zoom-title")
    if (title) title.textContent = isTop ? "俯视距离" : "远台距离"
    this.farZoomPop?.classList.add("far-zoom-vertical")
    this.farZoomPop?.removeAttribute("hidden")
    this.container.lastEventTime = performance.now()
  }

  private closeFarZoomSlider() {
    this.farZoomPop?.setAttribute("hidden", "")
  }

  getElement(id): HTMLButtonElement {
    return getButton(id)!
  }

  setShareVisible(visible: boolean) {
    if (!this.share) {
      return
    }
    this.share.hidden = !visible
    this.share.disabled = !visible
  }

  setDiagramVisible(visible: boolean) {
    if (!this.diagram) {
      return
    }
    this.diagram.hidden = !visible
    this.diagram.disabled = !visible
  }

  setConcedeVisible(visible: boolean) {
    if (this.concede) {
      this.concede.hidden = !visible
      this.concede.disabled = !visible
    }
  }

  setAnalysisVisible(visible: boolean) {
    if (this.analysis) {
      this.analysis.hidden = !visible
      this.analysis.disabled = !visible
    }
  }

  toggleHelpOverlay() {
    const overlay = document.getElementById("helpOverlay")
    if (overlay) {
      const isHidden = overlay.hasAttribute("hidden")
      if (isHidden) {
        // v1.21.3：齿轮是「设置」入口，直接打开设置标签页（此前会停在操作说明）
        this.showOverlay("help.html?tab=settings")
      } else {
        overlay.setAttribute("hidden", "true")
      }
    }
  }

  showOverlay(url: string) {
    const overlay = document.getElementById("helpOverlay")
    if (overlay) {
      const iframe = overlay.querySelector("iframe")
      if (iframe) {
        // v1.20.2：带上构建戳，避免浏览器按 Last-Modified 启发式缓存旧版帮助页
        // （v1.20.1 局内音量滑块删除后，旧缓存会让玩家仍看到音量条）
        const sep = url.indexOf("?") >= 0 ? "&" : "?"
        iframe.setAttribute("src", `${url}${sep}v=${VERSION}`)
      }
      overlay.removeAttribute("hidden")
    }
  }
}
