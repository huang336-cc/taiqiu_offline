import type { AimInputs } from "./aiminputs"
import { getCueTheme, Settings } from "../../utils/settings"

/** 松手触发击球的最小力度（低于它视为取消，不击球） */
const MIN_HIT_RATIO = 0.02
/**
 * 相对按下点至少多拉这么多才视为「下拉蓄力 → 松手出杆」。
 * 纯上下调节（把力度调小、或只轻点一下拉杆）松手不击球，避免误发。
 */
const MIN_PULL_TO_SHOOT = 0.03
/** 蓄到满力的震动反馈阈值（仅 Android WebView 等支持 vibrate 的环境） */
const FULL_POWER_RATIO = 0.97

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)

/** #rrggbb → 与另一色做线性插值（t=0 取 a，t=1 取 b） */
function mixHex(a: string, b: string, t: number): string {
  const pa = parseHex(a)
  const pb = parseHex(b)
  if (!pa || !pb) return a
  const c = pa.map((v, i) => Math.round(v + (pb[i] - v) * t))
  return (
    "#" +
    c.map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, "0")).join("")
  )
}
function parseHex(hex: string): number[] | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return null
  let s = m[1]
  if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2]
  return [
    parseInt(s.slice(0, 2), 16),
    parseInt(s.slice(2, 4), 16),
    parseInt(s.slice(4, 6), 16),
  ]
}
function darken(hex: string, t: number): string {
  return mixHex(hex, "#000000", t)
}
function shade(hex: string, t: number): string {
  return mixHex(hex, "#ffffff", t)
}

/**
 * v2.14.0：沉浸模式右侧竖向拉杆（对应视频里的球杆形力度条）。
 * v2.16.0：升级为「真实球杆」外观 —— 皮头 / 先角 / 前节 / 金环 / 后把 / 尾垫
 * 六段式球杆图形，配色随当前球杆主题（CUE_THEMES.swatch）实时同步：
 *   --cue-light / --cue-mid / --cue-dark / --cue-dark-deep / --cue-accent
 *
 * 交互：按住任意位置向下拖 → 球杆后拉蓄力（相对位移，不跳变），
 * 左侧能量柱随力度自下而上生长；松手即出杆（复用 AimInputs.hit() 的同一击球通道）。
 *
 * - 蓄力值直接走 AimInputs.setPowerFromRail()，与底部横向力度条 / 键盘 / 滚轮
 *   共用 cue.aim.power 与同一份 `cuePower` DOM 值，非沉浸模式完全不创建动作。
 * - 取消规则：pointercancel 回退到按下前力度；仅轻点或只往上调小力度时松手不击球。
 * - 松手击球调用 AimInputs.hit()（内部走 cue.setPower + SpaceUp），不另开辟击球路径。
 * - 蓄满力（≥97%）时短震动一次（navigator.vibrate，桌面/不支持环境自动忽略）。
 */
export class PowerRail {
  private readonly rail: HTMLElement | null
  private readonly track: HTMLElement | null
  private readonly fill: HTMLElement | null
  private readonly thumb: HTMLElement | null
  private readonly pct: HTMLElement | null

  private ratio = 0
  private dragging = false
  private moved = false
  private pointerId: number | null = null
  private startY = 0
  private startRatio = 0
  private lastText = ""
  private hapticDone = false

  constructor(private readonly aimInputs: AimInputs) {
    this.rail = document.getElementById("powerRail")
    this.track = document.getElementById("powerRailTrack")
    this.fill = document.getElementById("powerRailFill")
    this.thumb = document.getElementById("powerRailThumb")
    this.pct = document.getElementById("powerRailPct")
    this.refreshTheme()
    this.rail?.addEventListener("pointerdown", this.onPointerDown)
  }

  /**
   * v2.16.0：按当前球杆主题同步真实球杆的配色变量。
   * swatch 形如 `linear-gradient(135deg,#e3c79a 0%,#6a4a1a 100%)`，
   * 取首尾两色作球杆的浅色（前节）/深色（后把），中间自动插值。
   */
  refreshTheme(themeId?: string): void {
    let def: { swatch?: string; accent?: number }
    try {
      def = getCueTheme(themeId || Settings.get().cueTheme) as unknown as {
        swatch?: string
        accent?: number
      }
    } catch {
      return
    }
    const el = this.track || this.rail
    if (!el) return
    const colors = String(def.swatch || "").match(/#[0-9a-fA-F]{3,6}/g) || []
    const light = colors[0] && parseHex(colors[0]) ? colors[0] : "#e3c79a"
    const dark = colors[1] && parseHex(colors[1]) ? colors[1] : "#6a4a1a"
    el.style.setProperty("--cue-light", shade(light, 0.12))
    el.style.setProperty("--cue-mid", mixHex(light, dark, 0.45))
    el.style.setProperty("--cue-dark", dark)
    el.style.setProperty("--cue-dark-deep", darken(dark, 0.45))
    if (typeof def.accent === "number" && Number.isFinite(def.accent)) {
      el.style.setProperty(
        "--cue-accent",
        "#" + (def.accent & 0xffffff).toString(16).padStart(6, "0")
      )
    }
  }

  /** 把当前力度同步到拉杆视觉（由 AimInputs.updatePowerProgress 每帧回灌） */
  sync(ratio: number): void {
    if (!Number.isFinite(ratio)) return
    const r = clamp01(ratio)
    this.ratio = r
    // v2.16.0：能量柱 / 球杆位移都走 CSS 变量（--p / --pull），只改 transform / 变量，无重排
    if (this.track) {
      this.track.style.setProperty("--p", r.toFixed(4))
      this.track.style.setProperty("--pull", r.toFixed(4))
    }
    if (this.fill) this.fill.style.transform = `scaleY(${r.toFixed(4)})`
    if (this.thumb) this.thumb.style.bottom = (r * 100).toFixed(2) + "%"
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

  private onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return
    if (this.aimInputs.isDisabled()) return
    e.preventDefault()
    e.stopPropagation()
    this.dragging = true
    this.moved = false
    this.hapticDone = false
    this.pointerId = e.pointerId
    this.startY = e.clientY
    this.startRatio = this.ratio
    this.rail?.classList.add("is-dragging")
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
    const dy = e.clientY - this.startY
    if (Math.abs(dy) >= 3) this.moved = true
    // 拉杆行程：屏高 36%，夹在 [140, 300] px —— 0.3s 左右可拉满，又不会一点就满
    const h = typeof window !== "undefined" ? window.innerHeight || 640 : 640
    const travel = Math.max(140, Math.min(300, h * 0.36))
    const ratio = clamp01(this.startRatio + dy / travel)
    if (this.aimInputs.isDisabled()) return
    this.aimInputs.setPowerFromRail(ratio)
    // 应用侧会经 updatePowerProgress 回灌 sync；这里再显式同步一次，
    // 保证内部 ratio 与视觉在短路路径（禁用/异常）下也一致。
    this.sync(ratio)
  }

  private onPointerUp = (e: PointerEvent) => {
    if (!this.dragging || e.pointerId !== this.pointerId) return
    const next = this.ratio
    const start = this.startRatio
    const moved = this.moved
    this.endGesture(e.pointerId)
    if (!moved) {
      // 只是点一下拉杆：不改变力度、不出杆
      this.aimInputs.setPowerFromRail(start)
      return
    }
    // 下拉蓄力（比按下点明显更大）且达到最小力度才松手出杆
    if (next - start >= MIN_PULL_TO_SHOOT && next >= MIN_HIT_RATIO) {
      this.aimInputs.hit(null)
    }
  }

  private onPointerCancel = (e: PointerEvent) => {
    if (!this.dragging || e.pointerId !== this.pointerId) return
    const start = this.startRatio
    this.endGesture(e.pointerId)
    // 系统打断（来电 / 手势冲突）：退回按下前力度，绝不击球
    this.aimInputs.setPowerFromRail(start)
  }

  private endGesture(pointerId: number): void {
    this.dragging = false
    this.moved = false
    this.pointerId = null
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
