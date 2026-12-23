/**
 * 自由训练顶部工具条（v2.0.1）
 * ----------------------------------------------------------------------------
 * 常驻在页面顶部（训练模式隐藏比分牌后让出的位置），单行 11 键：
 *   摆球/击球 · 加球 · 删球 · 清空 · 撤销 · 重做 · 保存 · 恢复 · 复位 · 预设 · 设置
 *
 * v2.0.1：吸附/网格这类低频开关收进「设置」弹层，默认折叠，不再常驻占视野。
 * 底部操作区（击球/打点/视角/力度/微调）完全不动 —— 工具条只管布局编辑。
 *
 * 工具条不依赖当前 controller：编辑类操作需要 LayoutEditor，不在编辑态时
 * 会自动切过去；保存/恢复/复位/预设任何时候都可用（球运动中除外）。
 */

import { Container } from "../container/container"
import { LayoutEditor } from "../controller/layouteditor"
import { R } from "../model/physics/constants"
import {
  LayoutStore,
  MAX_SLOTS,
  type LayoutBall,
  type LayoutSlot,
} from "../utils/layoutstore"
import { LAYOUT_PRESETS, presetById } from "../utils/layoutpresets"
import { captureLayout } from "../utils/layoutapply"

const SETTINGS_KEY = "billiards_cn_training_v1"

interface TrainingPrefs {
  snapCushion: boolean
  snapGrid: boolean
  showGrid: boolean
  /** 网格间距 = 该倍数 × 球半径 */
  spacingFactor: number
}

const DEFAULT_PREFS: TrainingPrefs = {
  snapCushion: true,
  snapGrid: true,
  showGrid: true,
  spacingFactor: 2,
}

function loadPrefs(): TrainingPrefs {
  try {
    const raw = globalThis.localStorage?.getItem(SETTINGS_KEY)
    if (!raw) return { ...DEFAULT_PREFS }
    return { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<TrainingPrefs>) }
  } catch {
    return { ...DEFAULT_PREFS }
  }
}

function savePrefs(prefs: TrainingPrefs): void {
  try {
    globalThis.localStorage?.setItem(SETTINGS_KEY, JSON.stringify(prefs))
  } catch {
    // 存不了就算了，不影响本次会话
  }
}

const SPACING_OPTIONS: { factor: number; label: string }[] = [
  { factor: 1, label: "半球" },
  { factor: 2, label: "1 球" },
  { factor: 4, label: "2 球" },
]

export class TrainingToolbar {
  private static instance: TrainingToolbar | null = null

  /** 幂等创建 —— 规则层开局调一次即可，之后常驻。 */
  static ensure(container: Container): TrainingToolbar {
    if (!TrainingToolbar.instance) {
      TrainingToolbar.instance = new TrainingToolbar(container)
    }
    return TrainingToolbar.instance
  }

  private readonly container: Container
  private readonly root: HTMLDivElement
  private panel: HTMLDivElement | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private lastEditing: boolean | null = null
  private prefs: TrainingPrefs = loadPrefs()
  /** 基准布局：最近一次保存/恢复/预设，用于「复位」。 */
  private baseline: LayoutBall[] | null = null
  private toastTimer: ReturnType<typeof setTimeout> | null = null

  private constructor(container: Container) {
    this.container = container
    this.root = document.createElement("div")
    this.root.id = "trainingToolbar"
    this.root.className = "training-toolbar"
    this.root.innerHTML = this.renderToolbar()
    document.body.appendChild(this.root)
    // 训练模式隐藏比分牌（不计分），顶部让给工具条
    document.body.classList.add("training-mode")
    this.root.addEventListener("click", this.onClick)
    this.timer = globalThis.setInterval(() => this.refresh(), 400)
    this.baseline = captureLayout(this.container.table)
    this.refresh()
  }

  private renderToolbar(): string {
    const btn = (act: string, label: string, cls = "") =>
      `<button type="button" class="tb-btn ${cls}" data-act="${act}">${label}</button>`
    // v2.0.1：单行 11 键。吸附/网格/间距收进「设置」弹层，默认折叠。
    return (
      `<div class="tb-row">` +
      btn("edit", "摆球", "tb-edit") +
      btn("add", "加球") +
      btn("remove", "删球") +
      btn("clear", "清空") +
      btn("undo", "撤销") +
      btn("redo", "重做") +
      btn("open-save", "保存") +
      btn("open-restore", "恢复") +
      btn("reset", "复位") +
      btn("open-preset", "预设") +
      btn("open-settings", "设置", "tb-settings") +
      `</div>`
    )
  }

  // ── 状态 ───────────────────────────────────────────────────────────────

  private get editor(): LayoutEditor | null {
    const c = this.container.controller
    return c instanceof LayoutEditor ? c : null
  }

  private get busy(): boolean {
    return !this.container.table.allStationary()
  }

  /** 不在编辑态时切过去，返回编辑器。 */
  private ensureEditor(): LayoutEditor | null {
    const existing = this.editor
    if (existing) return existing
    if (this.busy) return null
    this.container.updateController(new LayoutEditor(this.container))
    return this.editor
  }

  /** 把当前偏好同步给编辑器。 */
  private syncPrefs(ed: LayoutEditor): void {
    ed.snapCushion = this.prefs.snapCushion
    ed.snapGrid = this.prefs.snapGrid
    ed.showGridOnDrag = this.prefs.showGrid
    ed.setGridSpacing(this.prefs.spacingFactor * R)
  }

  private refresh(): void {
    const editing = this.editor !== null
    const busy = this.busy
    const ed = this.editor

    if (ed) this.syncPrefs(ed)

    if (editing === this.lastEditing && !this.root.dataset.ready) {
      // 首次渲染也要走一遍下面的状态同步
    }
    this.lastEditing = editing

    const setDisabled = (act: string, disabled: boolean) => {
      const el = this.root.querySelector(
        `[data-act="${act}"]`
      ) as HTMLButtonElement | null
      if (el) el.disabled = disabled
    }

    const editBtn = this.root.querySelector(
      `[data-act="edit"]`
    ) as HTMLButtonElement | null
    if (editBtn) {
      editBtn.textContent = editing ? "击球" : "摆球"
      editBtn.classList.toggle("active", editing)
    }

    // 编辑类操作：球在动时不可用；撤销/重做还要看栈
    setDisabled("edit", busy)
    setDisabled("add", busy)
    setDisabled("remove", busy || !editing)
    setDisabled("clear", busy)
    setDisabled("undo", busy || !ed?.canUndo)
    setDisabled("redo", busy || !ed?.canRedo)

    // 布局类操作：球在动时不可用
    setDisabled("open-save", busy)
    setDisabled("open-restore", busy)
    setDisabled("reset", busy || this.baseline === null)
    setDisabled("open-preset", busy)

    // v2.0.1：网格开关已收进「设置」弹层，主条不再有 grid 常驻按钮。
    // 有自定义（关掉过任一吸附/网格）时给设置键一个提示点。
    const settingsBtn = this.root.querySelector(
      `[data-act="open-settings"]`
    ) as HTMLButtonElement | null
    if (settingsBtn) {
      const customized =
        !this.prefs.snapCushion ||
        !this.prefs.snapGrid ||
        !this.prefs.showGrid ||
        this.prefs.spacingFactor !== DEFAULT_PREFS.spacingFactor
      settingsBtn.classList.toggle("modified", customized)
    }

    this.root.dataset.ready = "1"
  }

  // ── 点击分发 ───────────────────────────────────────────────────────────

  private onClick = (e: Event) => {
    const target = (e.target as HTMLElement).closest(
      "[data-act]"
    ) as HTMLElement | null
    if (!target) return
    const act = target.dataset.act ?? ""
    const id = target.dataset.id ?? ""

    // 打开面板的动作不先关面板
    if (!act.startsWith("open-")) this.closePanel()

    switch (act) {
      case "edit":
        this.toggleEdit()
        break
      case "add":
        this.addBall()
        break
      case "remove":
        this.removeBall()
        break
      case "clear":
        this.clearAll()
        break
      case "undo":
        this.editor?.undo()
        break
      case "redo":
        this.editor?.redo()
        break
      case "reset":
        this.reset()
        break
      case "open-save":
        this.openSavePanel()
        break
      case "open-restore":
        this.openRestorePanel()
        break
      case "open-preset":
        this.openPresetPanel()
        break
      case "open-settings":
        this.openSettingsPanel()
        break
      case "show-grid":
        this.prefs.showGrid = !this.prefs.showGrid
        savePrefs(this.prefs)
        this.openSettingsPanel()
        break
      case "panel-close":
        break
      case "slot-save":
        this.saveNew()
        break
      case "slot-overwrite":
        this.overwrite(id)
        break
      case "slot-load":
        this.loadSlot(id)
        break
      case "slot-del":
        this.deleteSlot(id)
        break
      case "preset-apply":
        this.applyPreset(id)
        break
      case "snap-cushion":
        this.prefs.snapCushion = !this.prefs.snapCushion
        savePrefs(this.prefs)
        this.openSettingsPanel()
        break
      case "snap-grid":
        this.prefs.snapGrid = !this.prefs.snapGrid
        savePrefs(this.prefs)
        this.openSettingsPanel()
        break
      case "spacing": {
        const factor = Number(target.dataset.v)
        if (Number.isFinite(factor) && factor > 0) {
          this.prefs.spacingFactor = factor
          savePrefs(this.prefs)
        }
        this.openSettingsPanel()
        break
      }
    }
    this.refresh()
  }

  // ── 动作 ───────────────────────────────────────────────────────────────

  private toggleEdit(): void {
    if (this.busy) return
    const ed = this.editor
    if (ed) {
      this.container.updateController(ed.exitToAim())
    } else {
      this.container.updateController(new LayoutEditor(this.container))
    }
  }

  private addBall(): void {
    const ed = this.ensureEditor()
    if (!ed) return
    if (!ed.addBall()) {
      this.toast(`球号已用完（最多 ${15} 颗）`)
    }
  }

  private removeBall(): void {
    const ed = this.editor
    if (!ed) return
    if (!ed.removeSelected()) {
      this.toast("母球不能删")
    }
  }

  private clearAll(): void {
    const ed = this.ensureEditor()
    if (!ed) return
    ed.clearAll()
    this.toast("已清空")
  }

  /** 复位：回到基准布局（最近一次保存/恢复/预设）。 */
  private reset(): void {
    if (!this.baseline) return
    const ed = this.ensureEditor()
    if (!ed) return
    ed.apply(this.baseline)
    this.toast("已复位到布局")
  }

  private saveNew(): void {
    const input = this.panel?.querySelector(
      "#tpSlotName"
    ) as HTMLInputElement | null
    const name = input?.value ?? ""
    const balls = captureLayout(this.container.table)
    const slot = LayoutStore.save(name, balls)
    if (!slot) {
      this.toast("保存失败（存储不可用）")
      return
    }
    this.baseline = balls
    this.toast(`已保存「${slot.name}」`)
    this.closePanel()
  }

  private overwrite(id: string): void {
    const slot = LayoutStore.get(id)
    if (!slot) return
    const balls = captureLayout(this.container.table)
    LayoutStore.overwrite(id, balls)
    this.baseline = balls
    this.toast(`已覆盖「${slot.name}」`)
    this.closePanel()
  }

  private loadSlot(id: string): void {
    const slot = LayoutStore.get(id)
    if (!slot) return
    const ed = this.ensureEditor()
    if (!ed) return
    ed.apply(slot.balls)
    this.baseline = slot.balls.map((b) => ({ ...b }))
    this.toast(`已载入「${slot.name}」`)
    this.closePanel()
  }

  private deleteSlot(id: string): void {
    LayoutStore.remove(id)
    this.openRestorePanel()
  }

  private applyPreset(id: string): void {
    const preset = presetById(id)
    if (!preset) return
    const ed = this.ensureEditor()
    if (!ed) return
    const balls = preset.build()
    ed.apply(balls)
    this.baseline = balls.map((b) => ({ ...b }))
    this.toast(`已摆好「${preset.name}」`)
    this.closePanel()
  }

  // ── 面板 ───────────────────────────────────────────────────────────────

  private openPanel(html: string): void {
    this.closePanel()
    const panel = document.createElement("div")
    panel.className = "training-panel"
    panel.innerHTML = html
    // 面板挂在 body 下、不在工具条根元素内，必须自己绑一份事件委托，
    // 否则面板里的按钮点了没反应。
    panel.addEventListener("click", this.onClick)
    document.body.appendChild(panel)
    this.panel = panel
  }

  private closePanel(): void {
    this.panel?.remove()
    this.panel = null
  }

  private slotRow(slot: LayoutSlot, act: string, withDelete: boolean): string {
    const count = slot.balls.length
    return (
      `<div class="tp-row">` +
      `<button type="button" class="tp-item" data-act="${act}" data-id="${slot.id}">` +
      `<b>${escapeHtml(slot.name)}</b><em>${count} 球</em></button>` +
      (withDelete
        ? `<button type="button" class="tp-del" data-act="slot-del" data-id="${slot.id}" aria-label="删除">✕</button>`
        : "") +
      `</div>`
    )
  }

  private openSavePanel(): void {
    const slots = LayoutStore.list()
    const html =
      `<div class="tp-head"><span>保存布局</span>` +
      `<button type="button" class="tp-close" data-act="panel-close">✕</button></div>` +
      `<input id="tpSlotName" class="tp-input" type="text" maxlength="12" placeholder="布局名称（可留空）" />` +
      `<button type="button" class="tp-primary" data-act="slot-save">保存为新布局</button>` +
      (slots.length
        ? `<div class="tp-sub">或覆盖已有（${slots.length}/${MAX_SLOTS}）</div>` +
          slots.map((s) => this.slotRow(s, "slot-overwrite", false)).join("")
        : `<div class="tp-empty">还没有保存过布局</div>`)
    this.openPanel(html)
  }

  private openRestorePanel(): void {
    const slots = LayoutStore.list()
    const html =
      `<div class="tp-head"><span>恢复布局</span>` +
      `<button type="button" class="tp-close" data-act="panel-close">✕</button></div>` +
      (slots.length
        ? slots.map((s) => this.slotRow(s, "slot-load", true)).join("")
        : `<div class="tp-empty">还没有保存过布局</div>`)
    this.openPanel(html)
  }

  private openPresetPanel(): void {
    const html =
      `<div class="tp-head"><span>预设球型</span>` +
      `<button type="button" class="tp-close" data-act="panel-close">✕</button></div>` +
      LAYOUT_PRESETS.map(
        (p) =>
          `<button type="button" class="tp-item" data-act="preset-apply" data-id="${p.id}">` +
          `<b>${p.name}</b></button>`
      ).join("")
    this.openPanel(html)
  }

  /**
   * v2.0.1：吸附/网格统一收进「设置」弹层，默认折叠。
   * 点任一开关就地重绘，保持面板展开。
   */
  private openSettingsPanel(): void {
    const toggle = (act: string, label: string, on: boolean) =>
      `<button type="button" class="tp-item tp-toggle ${on ? "on" : ""}" data-act="${act}">` +
      `<b>${label}</b><em>${on ? "开" : "关"}</em></button>`
    const html =
      `<div class="tp-head"><span>摆球设置</span>` +
      `<button type="button" class="tp-close" data-act="panel-close">✕</button></div>` +
      toggle("show-grid", "拖动显示网格线", this.prefs.showGrid) +
      toggle("snap-cushion", "库边吸附", this.prefs.snapCushion) +
      toggle("snap-grid", "网格吸附", this.prefs.snapGrid) +
      `<div class="tp-sub">网格间距</div>` +
      `<div class="tp-row">` +
      SPACING_OPTIONS.map(
        (o) =>
          `<button type="button" class="tp-item tp-toggle ${
            this.prefs.spacingFactor === o.factor ? "on" : ""
          }" data-act="spacing" data-v="${o.factor}"><b>${o.label}</b></button>`
      ).join("") +
      `</div>` +
      `<div class="tp-empty">设置自动保存，下次进入仍生效</div>`
    this.openPanel(html)
  }

  // ── 提示 ───────────────────────────────────────────────────────────────

  private toast(text: string): void {
    let el = document.getElementById("trainingToast")
    if (!el) {
      el = document.createElement("div")
      el.id = "trainingToast"
      el.className = "training-toast"
      document.body.appendChild(el)
    }
    el.textContent = text
    el.classList.add("show")
    if (this.toastTimer !== null) globalThis.clearTimeout(this.toastTimer)
    this.toastTimer = globalThis.setTimeout(() => {
      el?.classList.remove("show")
    }, 1600)
  }

  /** 供 teardown 调用。 */
  destroy(): void {
    if (this.timer !== null) globalThis.clearInterval(this.timer)
    this.timer = null
    this.closePanel()
    this.root.remove()
    TrainingToolbar.instance = null
  }
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}
