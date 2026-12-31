import type { AimInputs } from "./aiminputs"

const DEG = Math.PI / 180
/** 摇杆帽的视觉位移上限（px） */
const MAX_OFFSET_PX = 20
/** 微调灵敏度：横向拖 240px ≈ ±3°（与底部细瞄准条同量级、略快） */
const FINE_RATE = (3 * DEG) / 240

/**
 * v2.16.0（沉浸 P1）：左侧精细瞄准摇杆。
 *
 * 交互：按住横向拖动 → 以按下瞬间的瞄准角为基准连续微调（相对增量），
 * 松手摇杆帽回中（角度保持）。方向符号实时取 AimSlider.viewSign() 的滞后
 * 判定（与底部细瞄准条同一套 0°/180° 奇异区保护），因此任何视角下
 * 「向右拖 = 瞄准线在屏幕上向右转」。
 */
export class FineStick {
  private readonly el: HTMLElement | null
  private readonly knob: HTMLElement | null
  private pointerId: number | null = null
  private startX = 0
  private startAngle = 0
  private sign = 1

  constructor(private readonly aim: AimInputs) {
    this.el = document.getElementById("fineStick")
    this.knob = document.getElementById("fineStickKnob")
    this.el?.addEventListener("pointerdown", this.onPointerDown)
  }

  private onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return
    if (this.aim.isDisabled()) return
    e.preventDefault()
    e.stopPropagation()
    const cue = this.aim.container.table.cue
    this.pointerId = e.pointerId
    this.startX = e.clientX
    this.startAngle = cue.aim.angle
    this.sign = this.aim.aimSlider?.viewSign() ?? 1
    this.el?.classList.add("is-active")
    try {
      this.el?.setPointerCapture(e.pointerId)
    } catch {
      /* 合成指针 / 已释放指针忽略 */
    }
    cue.beginAimInteraction()
    window.addEventListener("pointermove", this.onPointerMove, true)
    window.addEventListener("pointerup", this.onPointerUp, true)
    window.addEventListener("pointercancel", this.onPointerUp, true)
  }

  private onPointerMove = (e: PointerEvent) => {
    if (e.pointerId !== this.pointerId) return
    if (this.aim.isDisabled()) return
    e.preventDefault()
    const dx = e.clientX - this.startX
    // 拖动中视角随瞄准转动，实时取滞后符号（与 AimSlider 一致）
    if (this.aim.aimSlider) this.sign = this.aim.aimSlider.viewSign()
    const cue = this.aim.container.table.cue
    cue.setAimAngle(
      this.startAngle + dx * FINE_RATE * this.sign,
      this.aim.container.table
    )
    if (this.knob) {
      const off = Math.max(-MAX_OFFSET_PX, Math.min(MAX_OFFSET_PX, dx * 0.35))
      this.knob.style.setProperty("--sx", off.toFixed(1) + "px")
    }
    this.aim.container.lastEventTime = performance.now()
  }

  private onPointerUp = (e: PointerEvent) => {
    if (e.pointerId !== this.pointerId) return
    this.pointerId = null
    this.el?.classList.remove("is-active")
    this.knob?.style.setProperty("--sx", "0px")
    this.aim.container.table.cue.endAimInteraction()
    try {
      if (this.el?.hasPointerCapture(e.pointerId)) {
        this.el.releasePointerCapture(e.pointerId)
      }
    } catch {
      /* 无捕获时忽略 */
    }
    window.removeEventListener("pointermove", this.onPointerMove, true)
    window.removeEventListener("pointerup", this.onPointerUp, true)
    window.removeEventListener("pointercancel", this.onPointerUp, true)
  }
}
