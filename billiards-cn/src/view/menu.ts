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

  disabled = true

  constructor(container: Container) {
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
    // v2.16.0：右上角按钮改为「释放视角」（自由观察）开关 —— 点一下接管当前
    // 画面：单指旋转、双指拖动平移、捏合/滚轮缩放，再点一下回到进入前的机位。
    // （旧「全桌视角」仍在底部 #camera 的多态循环里可达，机位本身不变。）
    if (this.farViewBtn) {
      this.farViewBtn.onclick = (_) => {
        const camera = this.container.view.camera
        const on = camera.toggleLookView()
        this.farViewBtn.classList.toggle("active", on)
        this.container.lastEventTime = performance.now()
      }
      this.container.view.camera.onLookViewChange = (on) => {
        this.farViewBtn?.classList.toggle("active", on)
      }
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

  getElement(id: string): HTMLButtonElement {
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
