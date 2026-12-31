import type { AimInputs } from "./aiminputs"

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

/**
 * 沉浸模式右侧竖向力度条。
 *
 * v2.18.0：玻璃滑槽 + 球杆前端沿槽下滑。
 * v2.18.1：球杆改为「界面主题」自绘的力度杆（不再跟随 3D 球杆皮肤 --cue-*），
 * 并修复不跟手 —— 拖动距离直接换算成屏幕上球杆的可移动距离（槽高 − 杆高），
 * 手指移 1px 杆就移 1px；手指到顶/到底时同步封顶，不再出现「划一半就到头」。
 *
 * 交互：按住任意位置向下拖 → 力度杆随手下滑蓄力，松手即出杆（复用 AimInputs.hit()）。
 * - 力度值走 AimInputs.setPowerFromRail()，与底部横向力度条 / 键盘 / 滚轮同源。
 * - 取消规则：pointercancel 回退到按下前力度；仅轻点或只往上调小力度时松手不击球。
 * - 蓄满力（≥97%）时短震动一次（navigator.vibrate，不支持的环境忽略）。
 */
export class PowerRail {
  private readonly rail: HTMLElement | null
  private readonly track: HTMLElement | null
  private readonly pct: HTMLElement | null
  private readonly cue: HTMLElement | null
  /** 本次拖动中「力度 0→1」对应的手指移动像素数（= 槽高 − 杆高，与屏幕 1:1） */
  private travel = 220
  /** 拖动开始时槽顶的视口坐标与「手指相对杆顶的抓取偏移」，用于绝对定位式跟随 */
  private trackTop = 0
  private grabOffset = 0
  /** 布局可用（真机）时为 true；jsdom 等无布局环境退回相对位移 */
  private hasGeom = false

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
    this.pct = document.getElementById("powerRailPct")
    this.cue = document.getElementById("powerCue")
    this.rail?.addEventListener("pointerdown", this.onPointerDown)
  }

  /**
   * 力度杆在屏幕上真实能滑过的像素距离 = 槽高 − 杆高。
   * 拖动时按这个距离换算力度，手指与杆 1:1 同步；量不到（隐藏 / 测试环境）时回退 220px。
   */
  private measureTravel(): number {
    const th = this.track?.clientHeight || 0
    const ch = this.cue?.offsetHeight || 0
    if (th > 60 && ch > 0) {
      const d = th - ch
      if (d > 40) return d
    }
    const vh = typeof window !== "undefined" ? window.innerHeight || 640 : 640
    return Math.max(120, Math.min(260, vh * 0.32))
  }

  /** 把当前力度同步到拉杆视觉（由 AimInputs.updatePowerProgress 每帧回灌） */
  sync(ratio: number): void {
    if (!Number.isFinite(ratio)) return
    const r = clamp01(ratio)
    this.ratio = r
    // 力度 = 力度杆沿槽下滑的比例（只写一个 CSS 变量，无重排）。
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
    this.travel = this.measureTravel()
    // v2.18.1：绝对锚定 —— 记住「抓在杆的哪个位置」，之后杆顶 = 手指 Y − 抓取偏移。
    // 这样手指移 1px 杆就移 1px（1:1）；拖过底再往回也立刻跟手，不会白拖一段才动。
    const trackRect = this.track?.getBoundingClientRect()
    const cueRect = this.cue?.getBoundingClientRect()
    this.hasGeom = !!(trackRect && cueRect && trackRect.height > 60 && cueRect.height > 0)
    if (this.hasGeom && trackRect && cueRect) {
      this.trackTop = trackRect.top
      this.travel = Math.max(40, trackRect.height - cueRect.height)
      this.grabOffset = e.clientY - cueRect.top
    }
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
    // v2.18.1：按杆在屏幕上能走的真实距离换算 —— 手指移多少，杆就移多少（1:1 跟手）。
    // 真机走绝对锚定（杆顶 = 手指 Y − 抓取偏移），拖过底/顶后回拖零延迟；
    // 无布局环境退回相对位移，行为等价。
    const ratio = this.hasGeom
      ? clamp01((e.clientY - this.grabOffset - this.trackTop) / this.travel)
      : clamp01(this.startRatio + dy / this.travel)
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
