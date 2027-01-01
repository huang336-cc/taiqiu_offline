import type { AimInputs } from "./aiminputs"

/** 松手触发击球的最小力度（低于它视为没蓄力，不出杆） */
const MIN_HIT_RATIO = 0.02
/** 蓄到满力的震动反馈阈值（仅 Android WebView 等支持 vibrate 的环境） */
const FULL_POWER_RATIO = 0.97
/**
 * 皮头在槽内的最低位置（占槽高比例）：100% 力度时皮头停在槽高 93% 处，
 * 底部留 7% 余量防止误触；触摸映射按该比例换算，保证皮头与手指同步。
 */
const TIP_MAX_FRACTION = 0.93

/** 撤销按钮尺寸与间距（与 control-scheme.css 的 .power-cancel 保持一致） */
const CANCEL_W = 96
const CANCEL_H = 44
const CANCEL_GAP = 12
const EDGE_MARGIN = 8

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)

/**
 * 沉浸模式右侧竖向力度条。
 *
 * v2.18.1：拖动改为绝对锚定，手指与力度杆 1:1 同步。
 * v2.18.3：槽体改为滑窗，底图是局内真实球杆模型的竖长渲染图。
 * v2.18.4：力度与槽高比例严格对应 —— 手指按在哪一段高度，力度就是百分之多少
 *   （槽顶 = 0%，槽底 = 100%，线性映射）；进入调节后手指可在屏幕任意位置继续
 *   滑动，力度持续跟随；力度条左侧同步出现「撤销」按钮并跟着手指 Y 移动，
 *   滑到按钮上会高亮，此时松手 = 取消（回退按下前力度、不出杆），
 *   其它在任何地方松手都按当前力度出杆。
 *
 * - 力度值走 AimInputs.setPowerFromRail()，与底部横向力度条 / 键盘 / 滚轮同源。
 * - pointercancel（系统打断）回退到按下前力度，绝不击球。
 * - 蓄满力（≥97%）时短震动一次（navigator.vibrate，不支持的环境忽略）。
 */
export class PowerRail {
  private readonly rail: HTMLElement | null
  private readonly track: HTMLElement | null
  private readonly pct: HTMLElement | null
  private readonly cancelEl: HTMLElement | null

  /** 无布局环境（jsdom）下沿用的相对行程像素 */
  private travel = 220
  /** 拖动开始时槽的视口几何：top / 高度 / 力度条左缘 */
  private trackTop = 0
  private trackH = 0
  private railLeft = 0
  /** 布局可用（真机）为 true；jsdom 等无布局环境退回相对位移 */
  private hasGeom = false

  private ratio = 0
  private dragging = false
  private pointerId: number | null = null
  private startY = 0
  private startRatio = 0
  private lastText = ""
  private hapticDone = false
  /** 手指是否正落在撤销按钮上（松手将取消本次出杆） */
  private armed = false

  constructor(private readonly aimInputs: AimInputs) {
    this.rail = document.getElementById("powerRail")
    this.track = document.getElementById("powerRailTrack")
    this.pct = document.getElementById("powerRailPct")
    this.cancelEl = document.getElementById("powerCancel")
    this.rail?.addEventListener("pointerdown", this.onPointerDown)
  }

  private measureTravel(): number {
    const th = this.track?.clientHeight || 0
    if (th > 60) return th
    const vh = typeof window !== "undefined" ? window.innerHeight || 640 : 640
    return Math.max(120, Math.min(260, vh * 0.32))
  }

  /** 把当前力度同步到力度条视觉（由 AimInputs.updatePowerProgress 回灌） */
  sync(ratio: number): void {
    if (!Number.isFinite(ratio)) return
    const r = clamp01(ratio)
    this.ratio = r
    if (this.track) {
      this.track.style.setProperty("--pull", r.toFixed(4))
    }
    const text = Math.round(r * 100) + "%"
    if (this.pct && text !== this.lastText) {
      this.lastText = text
      this.pct.textContent = text
    }
    if (this.rail) {
      this.rail.classList.toggle("is-high", r >= 0.85)
      this.rail.setAttribute("aria-valuenow", String(Math.round(r * 100)))
    }
    // P1 击球反馈：拖拽蓄到满力时轻震一次
    if (this.dragging && r >= FULL_POWER_RATIO && !this.hapticDone) {
      this.hapticDone = true
      try {
        ;(navigator as unknown as { vibrate?: (p: number) => boolean }).vibrate?.(8)
      } catch {
        /* 不支持震动的环境忽略 */
      }
    }
  }

  /**
   * 手指 Y → 力度：真机按「皮头位置」映射 —— 皮头贴住手指（跟手），
   * 手指在槽高 f 处时皮头也在 f，力度 = f / 0.93（皮头到 93% 槽高即 100%）。
   * 无布局环境退回相对位移。
   */
  private ratioForClientY(clientY: number): number {
    if (this.hasGeom) {
      const f = (clientY - this.trackTop) / Math.max(1, this.trackH)
      return clamp01(f / TIP_MAX_FRACTION)
    }
    return clamp01(this.startRatio + (clientY - this.startY) / this.travel)
  }

  /** 保活渲染循环，否则空闲停帧后预测线不会随 holdAim 重绘 */
  private touchLoop() {
    try {
      this.aimInputs.container.lastEventTime = performance.now()
    } catch {
      /* 未初始化完成时忽略 */
    }
  }

  /** 调节力度期间保持瞄准辅助线可见（与拖动台面/白球盘同一套 begin/end 计数） */
  private holdAim(on: boolean) {
    try {
      const cue = this.aimInputs.container?.table?.cue
      if (!cue) return
      if (on) cue.beginAimInteraction()
      else cue.endAimInteraction()
    } catch {
      /* 未初始化完成时忽略 */
    }
  }

  private applyRatio(ratio: number) {
    if (this.aimInputs.isDisabled()) return
    this.aimInputs.setPowerFromRail(ratio)
    // 应用侧会经 updatePowerProgress 回灌 sync；这里再同步一次兜底
    this.sync(ratio)
  }

  /**
   * 撤销按钮：贴在力度条左侧、垂直跟随手指（夹在槽高范围内）；
   * 手指落进按钮矩形就高亮。
   */
  private updateCancelVisual(x: number, y: number) {
    const btn = this.cancelEl
    if (!btn || !this.hasGeom) return
    const half = CANCEL_H / 2
    const minCy = this.trackTop + half
    const maxCy = this.trackTop + this.trackH - half
    const cy = Math.min(maxCy, Math.max(minCy, y))
    const bx = Math.max(EDGE_MARGIN, this.railLeft - CANCEL_GAP - CANCEL_W)
    const by = cy - half
    btn.style.transform = `translate(${Math.round(bx)}px, ${Math.round(by)}px)`
    const armed = x >= bx && x <= bx + CANCEL_W && y >= by && y <= by + CANCEL_H
    if (armed !== this.armed) {
      this.armed = armed
      btn.classList.toggle("is-armed", armed)
    }
  }

  private showCancel(x: number, y: number) {
    const btn = this.cancelEl
    if (!btn) return
    this.armed = false
    btn.classList.remove("is-armed")
    btn.classList.add("is-visible")
    this.updateCancelVisual(x, y)
  }

  private hideCancel() {
    const btn = this.cancelEl
    if (!btn) return
    this.armed = false
    btn.classList.remove("is-visible", "is-armed")
  }

  private onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return
    if (this.aimInputs.isDisabled()) return
    e.preventDefault()
    e.stopPropagation()
    this.dragging = true
    this.hapticDone = false
    this.pointerId = e.pointerId
    this.startY = e.clientY
    this.startRatio = this.ratio

    const trackRect = this.track?.getBoundingClientRect()
    const railRect = this.rail?.getBoundingClientRect()
    this.hasGeom = !!(trackRect && trackRect.height > 60)
    if (this.hasGeom && trackRect) {
      this.trackTop = trackRect.top
      this.trackH = trackRect.height
      this.travel = Math.max(80, trackRect.height)
      this.railLeft = railRect ? railRect.left : trackRect.left
    } else {
      this.travel = this.measureTravel()
    }

    this.rail?.classList.add("is-dragging")
    this.showCancel(e.clientX, e.clientY)
    // v2.18.9：按住力度条期间显示瞄准辅助线（预测线），并保活渲染循环
    this.holdAim(true)
    this.touchLoop()
    // v2.18.4：按下即按该高度比例设定力度（槽顶=0%，槽底=100%）
    if (this.hasGeom) this.applyRatio(this.ratioForClientY(e.clientY))
    try {
      this.rail?.setPointerCapture(e.pointerId)
    } catch {
      /* 某些 WebView 非主指针会抛错，window 监听兜底 */
    }
    window.addEventListener("pointermove", this.onPointerMove, true)
    window.addEventListener("pointerup", this.onPointerUp, true)
    window.addEventListener("pointercancel", this.onPointerCancel, true)
  }

  private onPointerMove = (e: PointerEvent) => {
    if (!this.dragging || e.pointerId !== this.pointerId) return
    e.preventDefault()
    // 进入调节后手指在全屏任意位置滑动都持续生效（window 捕获层监听）
    this.updateCancelVisual(e.clientX, e.clientY)
    this.applyRatio(this.ratioForClientY(e.clientY))
    this.touchLoop()
  }

  private onPointerUp = (e: PointerEvent) => {
    if (!this.dragging || e.pointerId !== this.pointerId) return
    this.touchLoop()
    if (this.hasGeom) this.updateCancelVisual(e.clientX, e.clientY)
    const armed = this.armed
    const start = this.startRatio
    const ratio = this.ratio
    this.endGesture(e.pointerId)
    if (armed) {
      // 松在撤销按钮上：回退按下前力度、不出杆
      this.aimInputs.setPowerFromRail(start)
      return
    }
    // 其它任意位置松手：按当前力度出杆
    if (ratio >= MIN_HIT_RATIO) {
      this.aimInputs.hit(null)
    }
  }

  private onPointerCancel = (e: PointerEvent) => {
    if (!this.dragging || e.pointerId !== this.pointerId) return
    this.touchLoop()
    const start = this.startRatio
    this.endGesture(e.pointerId)
    // 系统打断（来电 / 手势冲突）：退回按下前力度，绝不击球
    this.aimInputs.setPowerFromRail(start)
  }

  private endGesture(pointerId: number): void {
    this.dragging = false
    this.pointerId = null
    this.holdAim(false)
    this.hideCancel()
    this.rail?.classList.remove("is-dragging")
    try {
      if (this.rail?.hasPointerCapture(pointerId)) {
        this.rail.releasePointerCapture(pointerId)
      }
    } catch {
      /* 无捕获时忽略 */
    }
    window.removeEventListener("pointermove", this.onPointerMove, true)
    window.removeEventListener("pointerup", this.onPointerUp, true)
    window.removeEventListener("pointercancel", this.onPointerCancel, true)
  }
}
