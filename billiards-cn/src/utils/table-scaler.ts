import { Box3, Mesh, Object3D, Vector3 } from "three"

export const modelExtentX = 16000
export const modelExtentY = 9200

export function scaleTableModel(
  scene: Object3D,
  stretchX: number,
  stretchY: number
): void {
  const group = scene.children[0]
  if (!group) return

  const gsx = group.scale.x
  const gsy = group.scale.y

  scene.traverse((child) => {
    const mesh = child as Mesh
    if (!mesh.isMesh || !mesh.geometry) return

    let geometry = mesh.geometry
    if (!geometry.attributes.position) return

    // Clone to avoid modifying shared geometry (GLTF shares geometry between meshes)
    geometry = geometry.clone()

    if (geometry.index) {
      geometry = geometry.toNonIndexed()
    }
    mesh.geometry = geometry
    const position = geometry.attributes.position

    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i)
      const y = position.getY(i)
      if (x > modelExtentX * 0.75) {
        position.setX(i, x + 2 * stretchX)
      } else if (x > modelExtentX * 0.25) {
        position.setX(i, x + stretchX)
      }
      if (y > modelExtentY * 0.75) {
        position.setY(i, y + 2 * stretchY)
      } else if (y > modelExtentY * 0.25) {
        position.setY(i, y + stretchY)
      }
    }

    position.needsUpdate = true
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
  })

  // Re-center: vertex shifts move model center by ~stretch in local coords.
  // Compensate by shifting the Group node back.
  group.position.x -= stretchX * gsx
  group.position.y -= stretchY * gsy
}

/**
 * 量出模型某一类部件（默认库边）在世界坐标里的长宽。
 *
 * v1.20.7：光靠 `tableModelStretchBySize` 的经验值，模型实际尺寸与物理台面
 * （`TableGeometry.tableX/Y`）对不上 —— 斯诺克模型被拉成 3.57×1.84，
 * 而物理可运动区域只有 3.38×1.65，于是台呢比库边大一圈、袋口也错位。
 * 这里在拉伸之后实测一次，反推还差多少顶点位移。
 */
export function measureModelSpan(
  scene: Object3D,
  materialPattern: RegExp = /cushion/i
): { x: number; y: number; unit: number } | null {
  scene.updateMatrixWorld(true)
  const box = new Box3()
  let unit = 0
  let found = false

  scene.traverse((child) => {
    const mesh = child as Mesh
    if (!mesh.isMesh || !mesh.geometry) return
    const materials = Array.isArray(mesh.material)
      ? mesh.material
      : [mesh.material]
    if (!materials.some((m) => materialPattern.test(m?.name ?? ""))) return
    if (!mesh.geometry.attributes.position) return
    mesh.geometry.computeBoundingBox()
    const bb = mesh.geometry.boundingBox
    if (!bb) return
    box.union(bb.clone().applyMatrix4(mesh.matrixWorld))
    if (!unit) {
      const e = mesh.matrixWorld.elements
      // 世界坐标 / 顶点坐标 的换算系数（取 x 轴缩放）
      unit = Math.hypot(e[0], e[1], e[2])
    }
    found = true
  })

  if (!found || !unit) return null
  const size = box.getSize(new Vector3())
  return { x: size.x, y: size.y, unit }
}

/**
 * 把模型长宽精确贴合到物理台面。
 *
 * 位移仍走 `scaleTableModel` 的分段规则（中段平移 1 份、端部平移 2 份），
 * 因此袋口/库边不会被压扁 —— 只是各段被整体推近或推远。
 */
export function fitTableModel(
  scene: Object3D,
  targetX: number,
  targetY: number
): boolean {
  /**
   * 迭代收敛：`scaleTableModel` 是按顶点区间分档位移的，模型被大幅缩小
   * （如 6ft 档）后部分顶点会掉出「端部」阈值区间，一次位移只走一半，
   * 所以这里量一次、补一次，最多 4 轮。12ft 档通常第 1 轮就到位。
   */
  for (let pass = 0; pass < 4; pass++) {
    const span = measureModelSpan(scene)
    if (!span) return false
    const dx = (targetX - span.x) / 2 / span.unit
    const dy = (targetY - span.y) / 2 / span.unit
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return true
    scaleTableModel(scene, dx, dy)
  }
  return true
}
