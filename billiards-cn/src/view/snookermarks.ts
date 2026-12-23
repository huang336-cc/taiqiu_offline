import {
  Box3,
  CanvasTexture,
  DoubleSide,
  LinearFilter,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  SRGBColorSpace,
  Vector3,
} from "three"
import { Rack } from "../utils/rack"
import { textureAnisotropy } from "../utils/webgl"

const MARK_NAME = "snooker-cloth-marks"
const CANVAS_W = 2048
const CANVAS_H = 1024

/**
 * 斯诺克台面标记（baulk line + D 区 + 6 个彩球点）。
 *
 * 为什么单独做一层：`snooker.min.gltf` 是一张通用绿台模型，台呢上没有任何
 * 斯诺克特有的标线；八球/九球观感尚可，斯诺克却一眼就"不是斯诺克台"。
 * 画进台呢贴图不行 —— 那张贴图是 repeat(2,2) 平铺的，整台唯一的线会被
 * 复制成四条。所以用一张独立、repeat(1,1) 的透明覆盖层，按世界坐标定位。
 *
 * 坐标系：u 沿长边（x，−为开球区），v 沿短边（y）。所有元素位置都直接取
 * `Rack.snookerColourPositions()` / `Rack.baulk`，与摆球、复位用的是同一套
 * 物理坐标，不会出现"点在这里、球摆在那里"。
 */
export function addSnookerMarks(scene: Object3D, clothColor: number): void {
  const old = scene.getObjectByName(MARK_NAME)
  if (old) {
    old.parent?.remove(old)
    const oldMesh = old as Mesh
    oldMesh.geometry?.dispose()
    const mat = oldMesh.material as MeshBasicMaterial | undefined
    mat?.map?.dispose()
    mat?.dispose()
  }

  const cloth = findClothMesh(scene)
  if (!cloth) return
  const box = worldBox(cloth)
  if (!box) return

  /**
   * 模型组的 scale 是 0.003067×0.0655 ≈ 2e-4，直接把世界坐标的平面加到
   * 组里会被缩成 6.5% 大小（首版实测：尺寸 3.39m 的覆盖层实际只有 22cm，
   * 完全看不见）。这里把世界包围盒逆变换回模型组的局部空间，平面尺寸和
   * 位置都按局部单位给，随球台移动/缩放自动跟随。
   */
  scene.updateMatrixWorld(true)
  const inv = new Matrix4().copy(scene.matrixWorld).invert()
  const local = box.clone().applyMatrix4(inv)
  const size = local.getSize(new Vector3())
  const center = local.getCenter(new Vector3())
  if (size.x <= 0 || size.y <= 0) return
  const e = scene.matrixWorld.elements
  const worldPerLocal = Math.hypot(e[8], e[9], e[10]) || 1

  const tex = buildMarksTexture(box.min, box.max, clothColor)
  const mat = new MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
  })
  const plane = new Mesh(new PlaneGeometry(size.x, size.y), mat)
  plane.name = MARK_NAME
  // 抬高 1.5mm（世界尺度），避免与台呢共面闪烁
  plane.position.set(center.x, center.y, local.max.z + 0.0015 / worldPerLocal)
  plane.renderOrder = 2
  plane.matrixAutoUpdate = false
  plane.updateMatrix()
  scene.add(plane)
}

function findClothMesh(scene: Object3D): Mesh | null {
  let found: Mesh | null = null
  scene.traverse((child) => {
    if (found) return
    const mesh = child as Mesh
    if (!mesh.isMesh) return
    const materials = Array.isArray(mesh.material)
      ? mesh.material
      : [mesh.material]
    if (materials.some((m) => (m?.name ?? "").toLowerCase() === "cloth")) {
      found = mesh
    }
  })
  return found
}

function worldBox(mesh: Mesh): Box3 | null {
  if (!mesh.geometry) return null
  mesh.updateMatrixWorld(true)
  mesh.geometry.computeBoundingBox()
  const bb = mesh.geometry.boundingBox
  if (!bb) return null
  return bb.clone().applyMatrix4(mesh.matrixWorld)
}

function buildMarksTexture(
  min: Vector3,
  max: Vector3,
  clothColor: number
): CanvasTexture {
  const cv = document.createElement("canvas")
  cv.width = CANVAS_W
  cv.height = CANVAS_H
  const ctx = cv.getContext("2d")!
  const rangeX = max.x - min.x
  const rangeY = max.y - min.y
  const px = (x: number): number => ((x - min.x) / rangeX) * CANVAS_W
  const py = (y: number): number => CANVAS_H - ((y - min.y) / rangeY) * CANVAS_H
  const sx = (v: number): number => (v / rangeX) * CANVAS_W
  const sy = (v: number): number => (v / rangeY) * CANVAS_H

  const r = (clothColor >> 16) & 255
  const g = (clothColor >> 8) & 255
  const b = clothColor & 255
  const light = (0.299 * r + 0.587 * g + 0.114 * b) / 255
  const ink =
    light > 0.55 ? "rgba(26,30,28,0.62)" : "rgba(255,255,255,0.62)"
  const spot =
    light > 0.55 ? "rgba(26,30,28,0.72)" : "rgba(255,255,255,0.78)"

  const baulk = Rack.baulk
  const dRadius = Rack.sixth
  const pos = Rack.snookerColourPositions()

  ctx.save()
  ctx.lineCap = "round"

  // ── baulk line：整条短边贯通 ──
  ctx.strokeStyle = ink
  ctx.lineWidth = Math.max(3, sx(0.006))
  ctx.beginPath()
  ctx.moveTo(px(baulk), py(min.y))
  ctx.lineTo(px(baulk), py(max.y))
  ctx.stroke()

  // ── D 区：以 (baulk, 0) 为圆心，朝开球区（−x）凸出的半圆 ──
  ctx.beginPath()
  ctx.ellipse(
    px(baulk),
    py(0),
    sx(dRadius),
    sy(dRadius),
    0,
    Math.PI / 2,
    (Math.PI * 3) / 2
  )
  ctx.stroke()

  // ── 6 个彩球点（黄绿棕蓝粉黑）──
  const spotR = Math.max(6, sx(0.009))
  ctx.fillStyle = spot
  for (const p of pos) {
    ctx.beginPath()
    ctx.arc(px(p.x), py(p.y), spotR, 0, Math.PI * 2)
    ctx.fill()
  }

  ctx.restore()

  const tex = new CanvasTexture(cv)
  tex.colorSpace = SRGBColorSpace
  tex.generateMipmaps = false
  tex.minFilter = LinearFilter
  tex.magFilter = LinearFilter
  tex.anisotropy = textureAnisotropy()
  tex.needsUpdate = true
  return tex
}
