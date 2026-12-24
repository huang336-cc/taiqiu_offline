import { Frustum, Matrix4, PerspectiveCamera, Vector3 } from "three"
import { AimEvent } from "../../events/aimevent"
import { R } from "../../model/physics/constants"
import { up, unitAtAngle } from "../../utils/three-utils"
import { stepBackFov } from "./math"

/**
 * 步退拉远机位「全部球入画」的计算（v2.6.3 从 camera.ts 拆出）。
 * 只操作传入的相机与临时向量，不持有状态；Camera.stepBackToFitAllBalls 调用。
 */

export function areAllBallsInFrustum(frustum: Frustum, balls: any[]): boolean {
  for (const b of balls) {
    if (!b.onTable()) continue
    const mesh = b.ballmesh?.mesh
    const inFrustum = mesh
      ? frustum.intersectsObject(mesh)
      : frustum.containsPoint(b.pos)
    if (!inFrustum) {
      return false
    }
  }
  return true
}

function tryDistanceFit(
  camera: PerspectiveCamera,
  testDistance: number,
  h: number,
  aim: AimEvent,
  frustum: Frustum,
  projScreenMatrix: Matrix4,
  balls: any[],
  tempVec: Vector3,
  tempVec2: Vector3
): boolean {
  const targetPos = tempVec2
    .copy(aim.pos)
    .addScaledVector(unitAtAngle(aim.angle, tempVec), -testDistance)

  camera.position.copy(targetPos)
  camera.position.z = h
  camera.up.copy(up)

  const tempLookTarget = tempVec.copy(aim.pos).addScaledVector(up, h / 2)

  camera.lookAt(tempLookTarget)
  camera.updateMatrixWorld(true)
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert()

  projScreenMatrix.multiplyMatrices(
    camera.projectionMatrix,
    camera.matrixWorldInverse
  )
  frustum.setFromProjectionMatrix(projScreenMatrix)

  return areAllBallsInFrustum(frustum, balls)
}

/** 从当前 distance 起按 R 步进寻找「所有在台球都入画」的最近距离；找不到则返回原距离。 */
export function findStepBackDistance(
  camera: PerspectiveCamera,
  balls: any[],
  aim: AimEvent,
  height: number,
  distance: number,
  fovOffset: number,
  maxHorizontalFovDeg: number,
  tempVec: Vector3,
  tempVec2: Vector3
): number {
  const frustum = new Frustum()
  const projScreenMatrix = new Matrix4()

  const h = height
  const fov = stepBackFov(camera.aspect, fovOffset, maxHorizontalFovDeg, h)

  const originalPosition = camera.position.clone()
  const originalRotation = camera.rotation.clone()
  const originalMatrixWorld = camera.matrixWorld.clone()
  const originalMatrixWorldInverse = camera.matrixWorldInverse.clone()
  const originalProjectionMatrix = camera.projectionMatrix.clone()
  const originalFov = camera.fov

  camera.fov = fov
  camera.updateProjectionMatrix()

  let foundDistance = distance
  const maxDistance = R * 120
  const step = R

  for (let d = distance; d <= maxDistance; d += step) {
    if (
      tryDistanceFit(
        camera,
        d,
        h,
        aim,
        frustum,
        projScreenMatrix,
        balls,
        tempVec,
        tempVec2
      )
    ) {
      foundDistance = d
      break
    }
  }

  // Restore original camera state
  camera.position.copy(originalPosition)
  camera.rotation.copy(originalRotation)
  camera.matrixWorld.copy(originalMatrixWorld)
  camera.matrixWorldInverse.copy(originalMatrixWorldInverse)
  camera.projectionMatrix.copy(originalProjectionMatrix)
  camera.fov = originalFov
  return foundDistance
}
