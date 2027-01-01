import {
  Scene,
  Vector3,
  Vector2,
  Raycaster,
  Plane,
  Line,
  BufferGeometry,
  LineBasicMaterial,
  Color,
  Camera,
} from "three"
import { LineData } from "../events/chatevent"
import { Ball } from "../model/ball"
import { R } from "../model/physics/constants"

export class Drawing {
  private readonly scene: Scene
  private readonly canvas: HTMLCanvasElement
  private readonly camera: () => Camera
  private readonly raycaster = new Raycaster()
  private readonly tablePlane = new Plane(new Vector3(0, 0, 1), 0)
  private readonly lines: Line[] = []
  private readonly balls: () => Ball[]


  onLineDrawn?: (line: LineData) => void
  onBallTap?: (ball: Ball) => void

  constructor(scene: Scene, canvas: HTMLCanvasElement, camera: () => Camera, balls: () => Ball[]) {
    this.scene = scene
    this.canvas = canvas
    this.camera = camera
    this.balls = balls
    this.addListeners()
  }

  private addListeners() {
    if (!this.canvas) return
    this.canvas.addEventListener("pointerdown", this.onPointerDown)
  }

  private toTable(clientX: number, clientY: number): Vector3 | null {
    const rect = this.canvas.getBoundingClientRect()
    const ndc = new Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    )
    this.raycaster.setFromCamera(ndc, this.camera())
    const hit = new Vector3()
    return this.raycaster.ray.intersectPlane(this.tablePlane, hit) ? hit : null
  }

  /**
   * 指针按下：
   * - 左键 / 触摸：点击球体自动将球杆对准该球（点击瞄准）
   * - 右键：起笔画战术线
   *
   * 注意：此前这里误写成两个同名的 onPointerDown 字段，后者直接覆盖前者，
   * 导致「点击球自动对准」完全失效。必须合并为一个处理函数。
   */
  private onPointerDown = (e: PointerEvent) => {
    // v2.4.7：移除已失效的右键战术线分支（其 pointermove/pointerup 处理器
    // 早已被删除，只剩 pointerdown 置位却永远不会收尾）。保留左键/触摸
    // 点击球体自动瞄准。
    if (e.button !== 0) return
    const closest = this.findBallAt(e.clientX, e.clientY)
    if (closest) {
      this.onBallTap?.(closest)
    }
  }

  /**
   * v2.19.1：按屏幕坐标拾取台面上的球（2.2R 容差，手指点击精度有限）。
   * 释放视角的点球对准（far-gestures 吞掉事件后走这条路径）与瞄准态点球共用。
   */
  findBallAt(clientX: number, clientY: number): Ball | null {
    const point = this.toTable(clientX, clientY)
    if (!point) return null
    const balls = this.balls()
    const cueball = balls[0]
    let closest: Ball | null = null
    let closestDist = Infinity
    for (const ball of balls) {
      if (ball === cueball) continue
      if (!ball.onTable()) continue
      const d = ball.pos.distanceTo(point)
      if (d < R * 2.2 && d < closestDist) {
        closestDist = d
        closest = ball
      }
    }
    return closest
  }

  addLine(data: LineData) {
    const p1 = new Vector3(data.p1.x, data.p1.y, 0.001) // Slightly above table
    const p2 = new Vector3(data.p2.x, data.p2.y, 0.001)
    const geometry = new BufferGeometry().setFromPoints([p1, p2])
    const material = new LineBasicMaterial({
      color: new Color(data.colour),
      opacity: 0.25,
      linewidth: 2,
      transparent: true,
    })
    const line = new Line(geometry, material)
    this.scene.add(line)
    this.lines.push(line)
  }

  undo() {
    const line = this.lines.pop()
    if (line) {
      this.scene.remove(line)
      line.geometry.dispose()
      ;(line.material as LineBasicMaterial).dispose()
    }
  }

  clear() {
    this.lines.forEach((line) => {
      this.scene.remove(line)
      line.geometry.dispose()
      ;(line.material as LineBasicMaterial).dispose()
    })
    this.lines.length = 0
  }
}
