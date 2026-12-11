/**
 * 自由训练网格辅助线（v2.0.0）
 * ----------------------------------------------------------------------------
 * 拖动摆球时显示，松开后隐藏。间距与「网格吸附」一致 ——
 * 看到的格子就是球会吸附到的位置。
 *
 * 用细长 PlaneGeometry 而不是 LineSegments：WebGL 下线宽恒为 1px，
 * 高分屏上几乎看不见（aimline.ts 出于同样原因改用 mesh）。
 */

import { Group, Mesh, PlaneGeometry, MeshBasicMaterial } from "three"
import { R } from "../model/physics/constants"
import { TableGeometry } from "./tablegeometry"

export class GridLines {
  readonly group = new Group()
  private readonly material: MeshBasicMaterial
  private spacing: number

  /** @param spacing 网格间距（米）。默认 1 个球直径。 */
  constructor(spacing: number = 2 * R) {
    this.spacing = spacing
    this.material = new MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
    })
    this.rebuild()
    this.group.visible = false
  }

  get currentSpacing(): number {
    return this.spacing
  }

  /** 按当前桌型与间距重建网格（桌型或间距变化后调用）。 */
  rebuild(spacing?: number): void {
    if (spacing !== undefined) this.spacing = spacing
    // 清掉旧网格
    while (this.group.children.length > 0) {
      const child = this.group.children[0] as Mesh
      child.geometry?.dispose()
      this.group.remove(child)
    }

    const { tableX, tableY } = TableGeometry
    const thickness = R * 0.06
    // 贴在台呢上方一点：球心在 z=0，台呢在 z=-R
    const z = -R * 0.98

    const nx = Math.floor(tableX / this.spacing)
    for (let i = -nx; i <= nx; i++) {
      const line = new Mesh(
        new PlaneGeometry(thickness, tableY * 2),
        this.material
      )
      line.position.set(i * this.spacing, 0, z)
      this.group.add(line)
    }

    const ny = Math.floor(tableY / this.spacing)
    for (let j = -ny; j <= ny; j++) {
      const line = new Mesh(
        new PlaneGeometry(tableX * 2, thickness),
        this.material
      )
      line.position.set(0, j * this.spacing, z)
      this.group.add(line)
    }
  }

  setVisible(visible: boolean): void {
    this.group.visible = visible
  }

  get isVisible(): boolean {
    return this.group.visible
  }
}
