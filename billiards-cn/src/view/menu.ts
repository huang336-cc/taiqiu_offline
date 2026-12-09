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
  private farZoomDragStartDist = 0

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
      const { min, max } = this.container.view.camera.farDistanceRange()
      const t = Number(range.value) / 100
      this.container.view.camera.setFarDistance(min + (max - min) * t)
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
        this.farZoomDragPointer = e.pointerId
        this.farZoomDragStartX = e.clientX
        this.farZoomDragStartDist = this.container.view.camera.getFarDistance()
        this.openFarZoomSlider()
      }, 420)
    })
    btn.addEventListener("pointerup", clear)
    btn.addEventListener("pointercancel", clear)
    btn.addEventListener("pointerleave", () => this.clearFarZoomTimer())
    btn.addEventListener("contextmenu", (e) => e.preventDefault())

    // 「继续滑动」：长按弹出滑杆后手指不抬起，继续向左滑即拉远、向右滑回最短。
    // 抬起后滑杆仍可用常规拖动方式操作（见上面 range 的 input 监听）。
    globalThis.addEventListener(
      "pointermove",
      (e) => {
        if (this.farZoomDragPointer !== e.pointerId) return
        const { min, max } = this.container.view.camera.farDistanceRange()
        const t = Math.max(0, Math.min(1, (this.farZoomDragStartX - e.clientX) / 200))
        const dist = this.farZoomDragStartDist + (max - this.farZoomDragStartDist) * t
        this.container.view.camera.setFarDistance(dist)
        if (this.farZoomRange) {
          const actual = this.container.view.camera.getFarDistance()
          this.farZoomRange.value = String(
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

  private clearFarZoomTimer() {
    if (this.farZoomTimer !== null) {
      globalThis.clearTimeout(this.farZoomTimer)
      this.farZoomTimer = null
    }
  }

  private openFarZoomSlider() {
    const camera = this.container.view.camera
    if (camera.mode !== camera.farView) {
      camera.toggleFarView()
      this.farViewBtn.classList.add("active")
    }
    const { min, max } = camera.farDistanceRange()
    const t = (camera.getFarDistance() - min) / (max - min || 1)
    if (this.farZoomRange) {
      this.farZoomRange.value = String(
        Math.round(Math.max(0, Math.min(1, t)) * 100)
      )
    }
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
