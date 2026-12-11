import { Vector3, Raycaster, Plane, Vector2 } from "three"
import { ControllerBase } from "./controllerbase"
import { Controller, Input } from "./controller"
import { Aim } from "./aim"
import { Ball } from "../model/ball"
import { Container } from "../container/container"
import { CueMesh } from "../view/cuemesh"
import { GridLines } from "../view/gridlines"
import { TableGeometry } from "../view/tablegeometry"
import { R } from "../model/physics/constants"
import { Rack } from "../utils/rack"
import { t } from "../utils/i18n"
import {
  captureLayout,
  applyLayout,
  nextFreeLabel,
  findFreeSpot,
} from "../utils/layoutapply"
import type { LayoutBall } from "../utils/layoutstore"

/**
 * 自由训练 · 摆球编辑态（v2.0.0）
 * ----------------------------------------------------------------------------
 * 进入这个控制器时相机强制俯视、球杆收起，玩家可以：
 *   · 点球选中、拖动摆位（库边吸附 + 网格吸附，拖动时显示网格线）
 *   · 加球 / 删球 / 清空
 *   · 撤销 / 重做
 *   · 点底部「击球」回到正常瞄准
 *
 * 所有会改变台面的操作前都调用 commit() 记一个撤销点。
 * 布局的捕获与应用统一走 utils/layoutapply，工具条在击球态也能复用。
 */
export class LayoutEditor extends ControllerBase {
  override get name() {
    return "LayoutEditor"
  }

  /** 方向键微调步长（与 PlaceAllBalls 一致）。 */
  readonly placescale = 0.02 * R

  private selected: Ball | null = null
  private dragging = false
  private readonly dragOffset = new Vector3()
  private readonly raycaster = new Raycaster()
  private readonly tablePlane = new Plane(new Vector3(0, 0, 1), 0)
  private removeListeners: (() => void) | null = null
  private grid: GridLines | null = null

  private readonly history: LayoutBall[][] = []
  private readonly future: LayoutBall[][] = []
  private static readonly MAX_HISTORY = 60

  // ── 吸附与网格选项（工具条读写） ───────────────────────────────────────

  /** 靠近库边时自动贴库。 */
  snapCushion = true
  /** 吸附到网格交点。 */
  snapGrid = true
  /** 拖动时显示网格辅助线。 */
  showGridOnDrag = true
  /** 网格间距（米），默认 1 个球直径。 */
  gridSpacing = 2 * R

  constructor(container: Container) {
    super(container)
  }

  override onFirst() {
    const table = this.container.table
    const cue = table.cue

    cue.placeBallMode()
    cue.showHelper(false)
    cue.moveTo(table.cueball.pos)
    this.container.view.camera.forceMode(this.container.view.camera.topView)
    cue.aimInputs.setButtonText(t("hitButton"))
    // 摆球阶段保留玩家已设好的击球点（同 PlaceBall / PlaceAllBalls）
    cue.aimInputs.setDisabled(false, true)

    if (!this.grid) {
      this.grid = new GridLines(this.gridSpacing)
      this.container.view.scene.add(this.grid.group)
    }
    this.grid.setVisible(false)

    this.selected = table.cueball
    this.addPointerListeners()
    this.container.lastEventTime = performance.now()
  }

  // ── 指针交互 ───────────────────────────────────────────────────────────

  private toTable(clientX: number, clientY: number): Vector3 | null {
    const canvas = this.container.view.element as HTMLElement
    const camera = this.container.view.camera.camera
    const rect = canvas.getBoundingClientRect()
    const ndc = new Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    )
    this.raycaster.setFromCamera(ndc, camera)
    const hit = new Vector3()
    return this.raycaster.ray.intersectPlane(this.tablePlane, hit)
      ? hit
      : null
  }

  /** 找离落点最近、且在容差内的球。 */
  private pickBall(p: Vector3): Ball | null {
    let best: Ball | null = null
    let bestDist = 2 * R * 1.4
    this.container.table.balls.forEach((b) => {
      if (!b.onTable() || b.offTable) return
      const d = b.pos.distanceTo(p)
      if (d < bestDist) {
        best = b
        bestDist = d
      }
    })
    return best
  }

  private addPointerListeners() {
    const canvas = this.container.view.element as HTMLElement

    const onPointerDown = (e: PointerEvent) => {
      const p = this.toTable(e.clientX, e.clientY)
      if (!p) return
      const ball = this.pickBall(p)
      if (!ball) return
      this.commit()
      this.selected = ball
      this.dragOffset.copy(ball.pos).sub(p)
      this.dragging = true
      try {
        canvas.setPointerCapture(e.pointerId)
      } catch {
        // 某些 WebView 不支持指针捕获，忽略即可
      }
      if (this.showGridOnDrag) this.grid?.setVisible(true)
    }

    const onPointerMove = (e: PointerEvent) => {
      if (!this.dragging || !this.selected) return
      const p = this.toTable(e.clientX, e.clientY)
      if (!p) return
      this.moveBallTo(this.selected, p.add(this.dragOffset))
    }

    const stopDrag = (e: PointerEvent) => {
      if (!this.dragging) return
      this.dragging = false
      try {
        canvas.releasePointerCapture(e.pointerId)
      } catch {
        // 同上
      }
      this.grid?.setVisible(false)
      CueMesh.indicateValid(true)
    }

    canvas.addEventListener("pointerdown", onPointerDown)
    canvas.addEventListener("pointermove", onPointerMove)
    canvas.addEventListener("pointerup", stopDrag)
    canvas.addEventListener("pointercancel", stopDrag)

    this.removeListeners = () => {
      canvas.removeEventListener("pointerdown", onPointerDown)
      canvas.removeEventListener("pointermove", onPointerMove)
      canvas.removeEventListener("pointerup", stopDrag)
      canvas.removeEventListener("pointercancel", stopDrag)
    }
  }

  /**
   * 把球移到目标位置（先吸附、再夹限），重叠时拒绝移动并给出红色提示。
   */
  private moveBallTo(ball: Ball, target: Vector3) {
    const table = this.container.table
    const snapped = this.snap(target)
    if (table.overlapsAny(snapped, ball)) {
      CueMesh.indicateValid(false)
      return
    }
    ball.pos.copy(snapped)
    ball.setStationary()
    ball.offTable = false
    ball.updateMesh(0)
    table.cue.moveTo(table.cueball.pos)
    CueMesh.indicateValid(true)
    this.container.lastEventTime = performance.now()
  }

  /**
   * 吸附：先网格取整，再夹限到球心可达边界，最后库边吸附（库边优先）。
   */
  private snap(p: Vector3): Vector3 {
    const out = p.clone()
    out.z = 0
    const { tableX, tableY } = TableGeometry

    if (this.snapGrid) {
      const s = this.gridSpacing
      out.x = Math.round(out.x / s) * s
      out.y = Math.round(out.y / s) * s
    }

    out.x = Math.min(tableX, Math.max(-tableX, out.x))
    out.y = Math.min(tableY, Math.max(-tableY, out.y))

    if (this.snapCushion) {
      const threshold = R * 1.5
      if (Math.abs(out.x - tableX) < threshold) out.x = tableX
      else if (Math.abs(out.x + tableX) < threshold) out.x = -tableX
      if (Math.abs(out.y - tableY) < threshold) out.y = tableY
      else if (Math.abs(out.y + tableY) < threshold) out.y = -tableY
    }

    return out
  }

  // ── 键盘 ───────────────────────────────────────────────────────────────

  override handleInput(input: Input): Controller {
    switch (input.key) {
      case "ArrowLeft":
        this.nudge(-input.t * this.placescale, 0)
        break
      case "ArrowRight":
        this.nudge(input.t * this.placescale, 0)
        break
      case "ArrowUp":
        this.nudge(0, input.t * this.placescale)
        break
      case "ArrowDown":
        this.nudge(0, -input.t * this.placescale)
        break
      case "movementXUp":
      case "movementYUp":
        break
      case "SpaceUp":
      case "EnterUp":
        return this.exitToAim()
      default:
        this.commonKeyHandler(input)
    }
    return this
  }

  private nudge(dx: number, dy: number) {
    const ball = this.selected
    if (!ball) return
    this.moveBallTo(ball, ball.pos.clone().add(new Vector3(dx, dy, 0)))
  }

  // ── 公开操作（工具条调用） ─────────────────────────────────────────────

  get selectedBall(): Ball | null {
    return this.selected
  }

  get canUndo(): boolean {
    return this.history.length > 0
  }

  get canRedo(): boolean {
    return this.future.length > 0
  }

  /** 当前台面快照。 */
  snapshot(): LayoutBall[] {
    return captureLayout(this.container.table)
  }

  /** 记一个撤销点（会清空重做栈）。 */
  commit(): void {
    this.history.push(this.snapshot())
    if (this.history.length > LayoutEditor.MAX_HISTORY) {
      this.history.shift()
    }
    this.future.length = 0
  }

  undo(): boolean {
    const prev = this.history.pop()
    if (!prev) return false
    this.future.push(this.snapshot())
    applyLayout(this.container, prev)
    this.reselectCue()
    return true
  }

  redo(): boolean {
    const next = this.future.pop()
    if (!next) return false
    this.history.push(this.snapshot())
    applyLayout(this.container, next)
    this.reselectCue()
    return true
  }

  /** 加一颗新球（1~15 里第一个空号），放在台面中部不重叠处并选中。 */
  addBall(): Ball | null {
    const table = this.container.table
    const label = nextFreeLabel(table)
    if (label === undefined) return null
    this.commit()
    const spot = findFreeSpot(table, new Vector3(0, 0, 0))
    const ball = new Ball(
      spot,
      Rack.BALL_COLORS[label] ?? "#ffffff",
      label
    )
    table.addBall(ball)
    ball.setStationary()
    ball.updateMesh(0)
    this.selected = ball
    this.container.lastEventTime = performance.now()
    return ball
  }

  /** 删掉选中的球（母球不可删）。 */
  removeSelected(): boolean {
    const ball = this.selected
    if (!ball || ball === this.container.table.cueball) return false
    this.commit()
    const removed = this.container.table.removeBall(ball)
    this.reselectCue()
    this.container.lastEventTime = performance.now()
    return removed
  }

  /** 一键清空：只留母球。 */
  clearAll(): void {
    this.commit()
    applyLayout(this.container, [
      { label: 0, x: -TableGeometry.X / 2, y: 0 },
    ])
    this.reselectCue()
  }

  /** 应用一套布局（预设 / 存档 / 复位）。 */
  apply(target: LayoutBall[]): void {
    this.commit()
    applyLayout(this.container, target)
    this.reselectCue()
  }

  /** 改网格间距并重建网格线。 */
  setGridSpacing(spacing: number): void {
    this.gridSpacing = spacing
    this.grid?.rebuild(spacing)
  }

  /** 离开编辑态，回到正常瞄准。 */
  exitToAim(): Controller {
    this.cleanup()
    const table = this.container.table
    table.cue.aimInputs.setButtonText(t("hitButton"))
    this.container.view.camera.forceMode(this.container.view.camera.aimView)
    this.container.lastEventTime = performance.now()
    // 保留玩家已设好的击球点（同 PlaceAllBalls.placed）
    return new Aim(this.container, true)
  }

  private reselectCue(): void {
    this.selected = this.container.table.cueball
    this.container.table.cue.moveTo(this.container.table.cueball.pos)
  }

  private cleanup(): void {
    this.removeListeners?.()
    this.removeListeners = null
    this.dragging = false
    this.grid?.setVisible(false)
  }
}
