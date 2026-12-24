import { Input } from "./input"
import interact from "interactjs"
import { EdgeSpinController } from "./edgespin"
import { gestureConfig, GestureConfig, GestureSensitivity } from "./gesture-config"

/** interact.js 拖拽/缩放手势事件中本类实际读取的字段 */
interface GestureEvent {
  client: { x: number; y: number }
  rect: { height: number }
  ctrlKey?: boolean
  dx: number
  dy: number
}

/**
 * 画布指针拖动瞄准 / 贴边自转 / 缩放手势输入（v2.6.0 由 Keyboard 更名）。
 * 旧类名 Keyboard 与实际职责不符，这里按真实职责命名并拆出 edgeSpin。
 */
export class PointerDragInput {
  pressed: Record<string, number> = {}
  released: Record<string, number> = {}
  private readonly flipX: boolean
  private config: GestureConfig
  private readonly edgeSpin: EdgeSpinController

  /** 画布拖动的起止回调（辅助线仅在玩家拖动瞄准时显示） */
  onDragStart?: () => void
  onDragEnd?: () => void

  /** 本次手势是否应被完全忽略（既不改瞄准角、也不回调起止） */
  shouldIgnoreDrag?: () => boolean
  private dragSuppressed = false

  getEvents() {
    // 每帧补一次贴边自转增量，与拖拽位移同通道消费
    const spinDx = this.edgeSpin.frameDelta()
    if (spinDx !== 0) {
      const k = this.released as Record<string, number>
      k["movementX"] = (k["movementX"] ?? 0) + spinDx
      k["movementY"] = 0
    }
    const result: Input[] = []

    Object.keys(this.released).forEach((key) =>
      result.push(new Input(this.released[key], key + "Up"))
    )

    this.released = {}
    return result
  }

  constructor(element: HTMLCanvasElement, _opts: { disabled?: boolean } = {}) {
    this.flipX = new URLSearchParams(globalThis.location?.search).has("flip")
    this.config = gestureConfig()
    this.edgeSpin = new EdgeSpinController(this.flipX, this.config)
    this.addHandlers(element)
  }

  /** 设置页切换瞄准灵敏度后实时生效 */
  applySensitivity(level: unknown): void {
    this.config = gestureConfig(level)
    this.edgeSpin.setConfig(this.config)
  }

  getSensitivity(): GestureSensitivity {
    return this.config.sensitivity
  }

  mousetouch = (e: GestureEvent) => {
    const k = this.released
    const topHalf = e.client.y < e.rect.height / 2
    const factor = (topHalf || e.ctrlKey ? this.config.topHalfFactor : 1) * this.config.sensitivity
    const dx = e.dx * factor * (this.flipX ? -1 : 1)
    const dy = e.dy * this.config.verticalFactor * this.config.sensitivity
    k["movementY"] = (k["movementY"] ?? 0) + dy
    k["movementX"] = (k["movementX"] ?? 0) + dx
    if (Math.abs(k["movementX"]) > Math.abs(k["movementY"])) {
      k["movementY"] = 0
    }
    this.edgeSpin.trackPointer(e)
  }

  private addHandlers(element: HTMLCanvasElement) {
    element.addEventListener("dragstart", (e) => e.preventDefault())

    // 悬浮 2D 控件（横向瞄准滑动条）位于 #viewP1 之内，
    // 若不排除，在其上拖动会同时触发画布拖动瞄准，角度被叠加两次。
    const ignoreFrom = ".aim-angle-bar, #helpOverlay"

    interact(element).draggable({
      mouseButtons: 1,
      ignoreFrom,
      listeners: {
        start: (e) => {
          if (this.shouldIgnoreDrag?.()) {
            this.dragSuppressed = true
            return
          }
          this.dragSuppressed = false
          this.edgeSpin.begin(e)
          this.onDragStart?.()
        },
        move: (e) => {
          if (this.dragSuppressed) return
          this.mousetouch(e)
        },
        end: () => {
          this.edgeSpin.end()
          if (this.dragSuppressed) {
            this.dragSuppressed = false
            return
          }
          this.onDragEnd?.()
        },
      },
    })
    interact(element).gesturable({
      ignoreFrom,
      onstart: (e) => {
        if (this.shouldIgnoreDrag?.()) {
          this.dragSuppressed = true
          return
        }
        this.dragSuppressed = false
        this.edgeSpin.begin(e)
        this.onDragStart?.()
      },
      onmove: (e) => {
        if (this.dragSuppressed) return
        e.dx /= this.config.gestureDivisor
        this.mousetouch(e)
      },
      onend: () => {
        this.edgeSpin.end()
        if (this.dragSuppressed) {
          this.dragSuppressed = false
          return
        }
        this.onDragEnd?.()
      },
    })
  }
}
