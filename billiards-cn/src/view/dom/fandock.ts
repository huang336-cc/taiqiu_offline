import { Vector3 } from "three"
import type { AimInputs } from "./aiminputs"
import { Settings } from "../../utils/settings"

/**
 * v2.16.0（沉浸 P2）：右下扇形快捷入口。
 *
 * 5 片扇叶沿 90° 弧展开（上 → 左）：
 *   · 高杆 / 中杆 / 低杆：一键落位到 ±0.25 杆法（与旧弹窗快捷档同档位）
 *   · 复位：加塞 / 高杆全部归零（等价白球双击复位）
 *   · 写实：一键关闭「球杆延长线 + 进球预测线」（无辅助线写实档），再点恢复
 *
 * 只在沉浸模式显示（位于 #immersionControls 内，经典模式整层 display:none）。
 */
export class FanDock {
  private readonly dock: HTMLElement | null
  private readonly trigger: HTMLButtonElement | null
  private readonly petals: HTMLButtonElement[]
  private open = false

  constructor(private readonly aim: AimInputs) {
    this.dock = document.getElementById("fanDock")
    this.trigger = document.getElementById("fanTrigger") as HTMLButtonElement | null
    this.petals = Array.from(
      document.querySelectorAll<HTMLButtonElement>(".fan-petal")
    )
    this.trigger?.addEventListener("click", this.onTrigger)
    this.petals.forEach((p) => p.addEventListener("click", this.onPetal))
    document.addEventListener("pointerdown", this.onDocDown, true)
  }

  private onTrigger = (e: Event) => {
    e.stopPropagation()
    this.setOpen(!this.open)
  }

  private onDocDown = (e: Event) => {
    if (!this.open) return
    const t = e.target as Node | null
    if (t && this.dock && this.dock.contains(t)) return
    this.setOpen(false)
  }

  private setOpen(on: boolean): void {
    this.open = on
    this.dock?.classList.toggle("is-open", on)
    this.trigger?.setAttribute("aria-expanded", on ? "true" : "false")
    if (on) this.sync()
  }

  private onPetal = (e: Event) => {
    e.stopPropagation()
    const btn = e.currentTarget as HTMLButtonElement
    const kind = btn.dataset.fan
    this.setOpen(false)
    if (this.aim.isDisabled()) return
    const cue = this.aim.container.table.cue
    const table = this.aim.container.table
    if (kind === "high" || kind === "center" || kind === "low") {
      const y = kind === "high" ? 0.25 : kind === "low" ? -0.25 : 0
      cue.setSpin(new Vector3(0, y, 0), table, false)
      this.aim.updateVisualState(0, y)
      this.sync()
    } else if (kind === "reset") {
      this.aim.resetSpin(null)
      this.sync()
    } else if (kind === "real") {
      this.toggleRealistic()
    }
    this.aim.container.lastEventTime = performance.now()
  }

  /** 写实档：当前不是写实 → 关闭两条辅助线；当前已是写实 → 恢复 */
  private toggleRealistic(): void {
    const s = Settings.get()
    const isRealistic = s.aimAssist === false && s.aimLine === false
    const next = isRealistic
    Settings.set("aimAssist", next)
    Settings.set("aimLine", next)
    // 标记「这是写实档关的」：进入对局时自动恢复，避免对局里预测线打不开
    Settings.set("fanRealistic", !next)
    try {
      const cue = this.aim.container.table.cue
      cue.showHelper(next)
      if (!next) cue.hideTargetLine()
      else cue.updateTargetLine(this.aim.container.table)
      cue.updateAimInput()
    } catch {
      /* 尚未初始化完成时忽略 */
    }
    this.sync()
  }

  /** 按当前杆法与辅助线设置刷新扇叶高亮（updateVisualState 每帧变化时调用） */
  sync(): void {
    let y = 0
    try {
      y = this.aim.container.table.cue?.aim?.offset?.y ?? 0
    } catch {
      y = 0
    }
    let real = false
    try {
      const s = Settings.get()
      real = s.aimAssist === false && s.aimLine === false
    } catch {
      real = false
    }
    this.petals.forEach((p) => {
      const k = p.dataset.fan
      const on =
        k === "high"
          ? y >= 0.08
          : k === "low"
            ? y <= -0.08
            : k === "center"
              ? Math.abs(y) < 0.08
              : k === "real"
                ? real
                : false
      p.classList.toggle("is-on", on)
    })
  }
}
