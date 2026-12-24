/**
 * v2.6.0：贴边自转控制器（从 Keyboard 拆分）。
 * 手指顶到屏幕左右边缘带且保持拖动时，按帧注入等效横向位移，
 * 让瞄准角可以继续转动；离开边缘带或松手即停。
 */
import { GestureConfig } from "./gesture-config"

export class EdgeSpinController {
  private dragging = false
  private pointerX = 0
  private viewportW = 0
  private readonly flipX: boolean
  private readonly config: GestureConfig

  constructor(flipX: boolean, config: GestureConfig) {
    this.flipX = flipX
    this.config = config
  }

  setConfig(config: GestureConfig): void {
    Object.assign(this.config, config)
  }

  begin(e: { client?: { x?: number } } | undefined): void {
    this.dragging = true
    this.viewportW = globalThis.innerWidth ?? 0
    if (e?.client && typeof e.client.x === "number") {
      this.pointerX = e.client.x
    }
  }

  end(): void {
    this.dragging = false
  }

  trackPointer(e: { client?: { x?: number } } | undefined): void {
    if (e?.client && typeof e.client.x === "number") {
      this.pointerX = e.client.x
    }
  }

  /** 返回本帧应注入的等效 movementX（0 表示不在边缘带内） */
  frameDelta(): number {
    if (!this.dragging) return 0
    const vw = this.viewportW || (globalThis.innerWidth ?? 0)
    if (vw <= 0) return 0
    const { edgeMinPx, edgeFraction, edgeSpinPx, sensitivity } = this.config
    const zone = Math.max(edgeMinPx, vw * edgeFraction)
    let dir = 0
    let depth = 0
    if (this.pointerX <= zone) {
      dir = -1
      depth = 1 - this.pointerX / zone
    } else if (this.pointerX >= vw - zone) {
      dir = 1
      depth = 1 - (vw - this.pointerX) / zone
    }
    if (dir === 0 || depth <= 0) return 0
    const speed = edgeSpinPx * (0.6 + 1.4 * Math.min(1, depth)) * sensitivity
    return dir * speed * (this.flipX ? -1 : 1)
  }
}
