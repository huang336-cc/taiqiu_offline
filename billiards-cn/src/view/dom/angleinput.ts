export class AngleInput extends HTMLElement {
  private _elevation = 0
  private _disabled = false
  private area: HTMLElement | null = null
  /** v2.4.1：拖拽原点（白球中心，视口坐标）。每次按下时按 .ball 实际位置重算，
     兼容紧凑横条布局（球心不再固定为容器宽度的 12%）。 */
  private originX = 0
  private originY = 0

  constructor() {
    super()
    this.onPointerDown = this.onPointerDown.bind(this)
    this.onPointerMove = this.onPointerMove.bind(this)
    this.onPointerUp = this.onPointerUp.bind(this)
  }

  get value(): string {
    return this._elevation.toString()
  }

  set value(val: string) {
    const parsed = Number.parseFloat(val)
    if (!Number.isNaN(parsed)) {
      this.updateElevation(parsed)
    }
  }

  get elevation(): number {
    return this._elevation
  }

  set elevation(val: number) {
    this.updateElevation(val)
  }

  get disabled(): boolean {
    return this._disabled
  }

  set disabled(val: boolean) {
    this._disabled = val
    if (this.area) {
      this.area.style.pointerEvents = val ? "none" : "auto"
      this.area.style.opacity = val ? "0.5" : "1"
    }
  }

  connectedCallback() {
    if (this.innerHTML.trim() === "") {
      const template = document.getElementById(
        "angle-input-template"
      ) as HTMLTemplateElement
      if (template) {
        this.appendChild(template.content.cloneNode(true))
      }
    }
    this.area = this.querySelector("#area") as HTMLElement
    this.updateElevation(Number.parseFloat(this.getAttribute("value") || "0"))
    this.area?.addEventListener(
      "pointerdown",
      this.onPointerDown as EventListener
    )
  }

  disconnectedCallback() {
    this.area?.removeEventListener(
      "pointerdown",
      this.onPointerDown as EventListener
    )
    this.cleanup()
  }

  private onPointerDown(e: PointerEvent) {
    if (this._disabled) return
    this.captureOrigin()
    this.area?.setPointerCapture(e.pointerId)
    this.area?.addEventListener(
      "pointermove",
      this.onPointerMove as EventListener
    )
    this.area?.addEventListener("pointerup", this.onPointerUp as EventListener)
    this.area?.addEventListener(
      "pointercancel",
      this.onPointerUp as EventListener
    )
    this.onPointerMove(e)
  }

  /** 取白球图形中心作为球杆旋转原点；找不到球时退回旧的比例估算 */
  private captureOrigin() {
    const ball = this.querySelector(".ball") as HTMLElement | null
    if (ball) {
      const br = ball.getBoundingClientRect()
      if (br.width > 0 && br.height > 0) {
        this.originX = br.left + br.width / 2
        this.originY = br.top + br.height / 2
        return
      }
    }
    if (this.area) {
      const rect = this.area.getBoundingClientRect()
      const offset = rect.width * 0.12
      this.originX = rect.left + offset
      this.originY = rect.bottom - offset
    }
  }

  private onPointerMove(e: PointerEvent) {
    if (!this.area) return
    // v2.4.1：指针相对白球球心的方向即抬杆方向；只取右上象限，向下/向左夹紧
    const x = Math.max(0, e.clientX - this.originX)
    const y = Math.max(0, this.originY - e.clientY)

    this.updateElevation(Math.atan2(y, x))
  }

  private onPointerUp(e: PointerEvent) {
    this.area?.releasePointerCapture(e.pointerId)
    this.cleanup()
    this.dispatchEvent(new Event("change", { bubbles: true }))
  }

  private cleanup() {
    this.area?.removeEventListener(
      "pointermove",
      this.onPointerMove as EventListener
    )
    this.area?.removeEventListener(
      "pointerup",
      this.onPointerUp as EventListener
    )
    this.area?.removeEventListener(
      "pointercancel",
      this.onPointerUp as EventListener
    )
  }

  private clampElevation(rad: number): number {
    return Math.max(0, Math.min((2 * Math.PI) / 5, rad))
  }

  private updateElevation(rad: number) {
    const clamped = this.clampElevation(rad)
    if (this._elevation === clamped) return

    this._elevation = clamped
    const angleDeg = Math.round(clamped * (180 / Math.PI))
    this.style.setProperty("--angle", angleDeg.toString())

    this.dispatchEvent(new Event("input", { bubbles: true }))
  }
}
