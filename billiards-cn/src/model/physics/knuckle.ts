import { Ball } from "../ball"
import { Vector3 } from "three"
import { R } from "./constants"
import { PocketGeometry } from "../../view/pocketgeometry"
import { bounceHanBlend, rotateApplyUnrotate } from "./physics"

export class Knuckle {
  pos: Vector3
  radius: number

  constructor(pos: Vector3, radius: number) {
    this.pos = pos
    this.radius = radius
  }

  private static willBounce(knuckle: { pos: any; radius: number }, futurePosition: Vector3) {
    return futurePosition.distanceTo(knuckle.pos) < R + knuckle.radius
  }

  /**
   * 袋角（knuckle / pocket jaw）碰撞。
   *
   * 把「袋角圆心 → 球心」的法线当作库边法线，直接复用桌子的库边碰撞模型
   * （含接触点鼻高、库边摩擦与自旋耦合），不再用「纯法向反射 + 自旋直接减半」
   * 的经验近似 —— 后者会让带塞球撞袋角后的走位完全失真。
   *
   * @returns 撞袋角前的法向接近速度（m/s）
   */
  public bounce(
    ball: Ball,
    cushionModel: (v: Vector3, w: Vector3) => { v: Vector3; w: Vector3 } = bounceHanBlend
  ) {
    const n = ball.pos.clone().sub(this.pos)
    n.z = 0
    if (n.lengthSq() < 1e-12) return 0
    n.normalize()
    const incident = Math.abs(n.dot(ball.vel))
    // 模型系里球朝 +X 撞库：把「指向袋角」的方向 d = −n 旋到 +X
    const theta = -Math.atan2(-n.y, -n.x)
    const delta = rotateApplyUnrotate(theta, ball.vel, ball.rvel, cushionModel)
    ball.vel.add(delta.v)
    ball.rvel.add(delta.w)
    return incident
  }

  static findBouncing(ball: Ball, t: number) {
    const futurePosition = ball.futurePosition(t)
    return PocketGeometry.knuckles.find((k: any) =>
      Knuckle.willBounce(k, futurePosition)
    )
  }
}
