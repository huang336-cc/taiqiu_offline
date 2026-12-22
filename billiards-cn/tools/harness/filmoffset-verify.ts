import { PerspectiveCamera, Vector3 } from "three"
import { TableGeometry } from "../../src/view/tablegeometry"
import { CameraTop } from "../../src/view/cameratop"
import { R } from "../../src/model/physics/constants"

// 复现 topView 相机（八球/九球默认俯视）
function makeTopCam(aspect: number) {
  const cam = new PerspectiveCamera(CameraTop.fov, aspect, R, R * 1000)
  const p = CameraTop.viewPoint(aspect, CameraTop.fov, new Vector3())
  cam.position.copy(p)
  cam.lookAt(0, CameraTop.lookAtLiftY, 0)
  cam.updateMatrixWorld()
  return cam
}

// 当前 filmOffset 下球桌左右缘（含木框外沿余量）的 NDC x
// 注意：不要在这里重置 filmOffset —— 那样会抹掉调用方刚设的值。
function tableNdc(cam: PerspectiveCamera) {
  const X = TableGeometry.X + 0.06
  const l = new Vector3(-X, 0, 0).project(cam).x
  const r = new Vector3(X, 0, 0).project(cam).x
  return { l, r, c: (l + r) / 2, w: r - l }
}

function screenPct(ndc: number) {
  return ((ndc + 1) / 2 * 100).toFixed(1)
}

// 我的算法：安全通道 + 反算 filmOffset
function computeOffset(cam: PerspectiveCamera) {
  const aspect = cam.aspect
  if (!(aspect > 1)) return 0
  const { c: centerNdc, w: tableW } = tableNdc(cam)

  // 需求（延续 v2.2.0 且修正其过头问题）：
  //   · 主约束——球桌左缘要越过左上比分栏右缘（进球多时球串变长），留余量到 25%；
  //   · 上限保护——球桌右缘不能压住右上设置/全桌按钮（左缘约 94%），留到 91%；
  //   · 两者不可兼得时（球桌太宽），优先保护右缘不被按钮压 + 不裁切。
  const leftSafe = -0.50    // 屏幕 25%：比分栏右缘约 23% + 余量
  const rightSafe = 0.82    // 屏幕 91%：右上按钮左缘约 94% - 余量
  const screenSafeR = 0.96  // 硬上限：不裁切

  // 目标中心：让左缘刚好到 leftSafe
  let targetCenter = leftSafe + tableW / 2
  // 但受右缘上限约束：targetCenter + tableW/2 <= rightSafe
  targetCenter = Math.min(targetCenter, rightSafe - tableW / 2)
  // 不裁切兜底
  targetCenter = Math.min(targetCenter, screenSafeR - tableW / 2)
  // 若算出的目标比自然中心还靠左（窄屏球桌本就够左），就不左移
  targetCenter = Math.max(targetCenter, centerNdc)

  const deltaNdc = targetCenter - centerNdc
  const filmWidth = 35 // three 默认 filmGauge，横屏 min(aspect,1)=1
  const fovRad = cam.fov * Math.PI / 180
  let offset = -deltaNdc * filmWidth * aspect * Math.tan(fovRad / 2)
  offset = Math.max(-6, Math.min(0, offset))
  return offset
}

// 验证 filmOffset 对 NDC 位移是否为均匀平移 + 公式是否吻合
console.log("=== filmOffset→NDC 公式验证 (aspect=2.226, fov=20) ===")
{
  const cam = makeTopCam(2.226)
  const base = tableNdc(cam)
  cam.filmOffset = -3.5
  cam.updateProjectionMatrix()
  const shifted = tableNdc(cam)
  const pred = -(-3.5) / (35 * 2.226 * Math.tan((20 * Math.PI / 180) / 2))
  console.log(`  filmOffset=0:   球桌 ${screenPct(base.l)}% ~ ${screenPct(base.r)}%`)
  console.log(`  filmOffset=-3.5: 球桌 ${screenPct(shifted.l)}% ~ ${screenPct(shifted.r)}%`)
  console.log(`  实测 NDC 位移 ${(shifted.c - base.c).toFixed(4)} / 公式预测 ${pred.toFixed(4)}`)
}

console.log("\n=== 各 aspect 下算法输出（目标：球桌落在 25%~92% 安全通道内） ===")
for (const aspect of [1.33, 1.6, 1.78, 2.0, 2.226, 2.4]) {
  const cam = makeTopCam(aspect)
  const off = computeOffset(cam)
  cam.filmOffset = off
  cam.updateProjectionMatrix()
  const t = tableNdc(cam)
  console.log(
    `  aspect=${aspect.toFixed(3)} fov=${cam.fov} offset=${off.toFixed(2)} → ` +
    `球桌 ${screenPct(t.l)}% ~ ${screenPct(t.r)}% (宽 ${screenPct(t.w - 1)}%)`
  )
}

console.log("\n=== 旧固定值 -3.5 在超宽屏的问题复现 ===")
{
  const cam = makeTopCam(2.226)
  cam.filmOffset = -3.5
  cam.updateProjectionMatrix()
  const t = tableNdc(cam)
  console.log(`  aspect=2.226 固定-3.5 → 球桌右缘 ${screenPct(t.r)}%（右上按钮左缘约94%，被压）`)
}
