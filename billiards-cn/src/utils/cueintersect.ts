import { Table } from "../model/table"
import { AimEvent } from "../events/aimevent"
import { Mesh, Raycaster, Vector3 } from "three"
import { unitAtAngle } from "./three-utils"
import { CueMesh } from "../view/cuemesh"

const tempVec = new Vector3()
const tempVec2 = new Vector3()
const raycaster = new Raycaster()

export function cueIntersectsAnything(
  table: Table,
  aim: AimEvent,
  offset: Vector3,
  /** 可选：覆盖球杆仰角（纯视觉避让探测用，不改 aim.elevation） */
  thetaOverride?: number
): boolean {
  const origin = tempVec.copy(table.cueball.pos).add(offset)
  const theta = thetaOverride ?? CueMesh.baseTilt + aim.elevation
  const direction = unitAtAngle(aim.angle + Math.PI, tempVec2)
  direction.multiplyScalar(Math.cos(theta))
  direction.z = Math.sin(theta)
  raycaster.set(origin, direction)
  const items: Mesh[] = []
  for (const b of table.balls) {
    items.push(b.ballmesh.mesh)
  }
  // v1.20.13：不再把球桌（table.mesh）纳入检测。
  // 射线从球心沿瞄准反方向水平射出，球桌四周都有库边/木框，白球只要背靠
  // 一侧库边（极常见），射线必然命中 table.mesh，intersectsAnything 恒真，
  // 进而触发 avoidCueTouchingOtherBall 把中杆打点一路推成高杆（白球前滚）。
  // 球杆尾部伸出桌外属于正常现象，库边穿模只是视觉问题，不应改变物理打点；
  // 这里只检测其它球，保留真正「球杆会穿过邻球」时的规避能力。
  const intersections = raycaster.intersectObjects(items, true)
  return intersections.length > 0
}
