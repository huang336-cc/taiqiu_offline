import { Ball } from "../ball"
import { TableGeometry } from "../../view/tablegeometry"
import { bounceHanBlend, rotateApplyUnrotate } from "./physics"
import { Vector3 } from "three"
import { up } from "../../utils/three-utils"
import { PocketGeometry } from "../../view/pocketgeometry"

/**
 * v2.0.19（高杆吸库）强度系数。
 *
 * 撞库模型（无论 Mathavan / Han）收不到高杆信号——超出纯滚动的前旋在到库前
 * 就被台面摩擦吃光，撞库瞬间 k 恒为 1。因此在撞库出口用击球时记录的高杆意图
 * `ball.followIntent`（0~1）做后处理：
 *   - FOLLOW_ABSORB：法向反弹衰减比例（满高杆削弱 45%，让球贴库而非弹开）；
 *   - FOLLOW_ALONG ：沿库切向速度增益比例（满高杆 +30%，让球沿库走）。
 *
 * 两者都配合「撞库后法向速度必须保持为负（离开库）」的约束，不会穿库。
 * 中杆 / 低杆 intent=0，走原模型路径，数值逐位不变（守住 AI 不退化红线）。
 */
const FOLLOW_ABSORB = 0.45
const FOLLOW_ALONG = 0.3

export class Cushion {
  /**
   * Modify ball state reflecting in cushion if it impacts in time t.
   * Returns impact speed else undefined.
   *
   * Knuckle impacts are not part of this and handled elsewhere.
   */
  static bounceAny(
    ball: Ball,
    t: number,
    hasPockets: boolean = true,
    cushionModel = bounceHanBlend
  ): { incidentSpeed: number; cushion: string } | undefined {
    const futurePosition = ball.futurePosition(t)

    if (!hasPockets) {
      const result = Cushion.bounceCornerNoPockets(ball, cushionModel)
      if (result !== undefined) return result
    }

    if (Cushion.willBounceLong(futurePosition, hasPockets)) {
      const dir =
        futurePosition.y > TableGeometry.tableY ? -Math.PI / 2 : Math.PI / 2
      const cushion = futurePosition.y > TableGeometry.tableY ? "L" : "l"
      return {
        incidentSpeed: Cushion.bounceIn(dir, ball, cushionModel),
        cushion,
      }
    }

    if (Cushion.willBounceShort(futurePosition, hasPockets)) {
      const dir = futurePosition.x > TableGeometry.tableX ? 0 : Math.PI
      const cushion = futurePosition.x > TableGeometry.tableX ? "S" : "s"
      return {
        incidentSpeed: Cushion.bounceIn(dir, ball, cushionModel),
        cushion,
      }
    }

    return undefined
  }

  private static bounceCornerNoPockets(
    ball: Ball,
    cushionModel: (v: Vector3,w: Vector3) => { v: Vector3; w: Vector3 }
  ): { incidentSpeed: number; cushion: string } | undefined {
    const overX = Math.abs(ball.futurePos.x) - TableGeometry.tableX
    const overY = Math.abs(ball.futurePos.y) - TableGeometry.tableY
    if (overX <= 0 || overY <= 0) return undefined

    let dir: number
    let cushion: string
    if (overX >= overY) {
      dir = ball.futurePos.x > 0 ? 0 : Math.PI
      cushion = ball.futurePos.x > 0 ? "S" : "s"
    } else {
      dir = ball.futurePos.y > 0 ? -Math.PI / 2 : Math.PI / 2
      cushion = ball.futurePos.y > 0 ? "L" : "l"
    }
    return {
      incidentSpeed: Cushion.bounceIn(dir, ball, cushionModel),
      cushion,
    }
  }

  static willBounceShort(futurePosition: Vector3, hasPockets: boolean) {
    if (!hasPockets) {
      return Cushion.willBounceShortSegment(
        TableGeometry.Y,
        -TableGeometry.Y,
        futurePosition
      )
    }
    return Cushion.willBounceShortSegment(
      PocketGeometry.pockets.pocketNW.knuckleSW.pos.y,
      PocketGeometry.pockets.pocketSW.knuckleNW.pos.y,
      futurePosition
    )
  }

  static willBounceLong(futurePosition: Vector3, hasPockets: boolean) {
    if (!hasPockets) {
      return Cushion.willBounceLongSegment(
        -TableGeometry.X,
        TableGeometry.X,
        futurePosition
      )
    }
    return (
      Cushion.willBounceLongSegment(
        PocketGeometry.pockets.pocketNW.knuckleNE.pos.x,
        PocketGeometry.pockets.pocketN.knuckleNW.pos.x,
        futurePosition
      ) ||
      Cushion.willBounceLongSegment(
        PocketGeometry.pockets.pocketN.knuckleNE.pos.x,
        PocketGeometry.pockets.pocketNE.knuckleNW.pos.x,
        futurePosition
      )
    )
  }

  /**
   * Long Cushion refers to longest dimention of table (skipping middle pocket),
   * in this model that is oriented along the X axis.
   */
  private static willBounceLongSegment(
    left: number,
    right: number,
    futurePosition: Vector3
  ): boolean {
    return (
      futurePosition.x > left &&
      futurePosition.x < right &&
      Math.abs(futurePosition.y) > TableGeometry.tableY
    )
  }

  private static willBounceShortSegment(
    top: number,
    bottom: number,
    futurePosition: Vector3
  ): boolean {
    return (
      futurePosition.y > bottom &&
      futurePosition.y < top &&
      Math.abs(futurePosition.x) > TableGeometry.tableX
    )
  }

  /**
   * v2.1.17：中袋袋唇（袋角内沿）反射。
   * 贴库横向滚入中袋口的球不再直接判落袋，而是在袋口边沿按库边模型反弹；
   * rotation 与库边一致（0 = 右侧被弹回，π = 左侧被弹回）。
   */
  static bounceMiddleJaw(
    ball: Ball,
    rotation: number,
    cushionModel = bounceHanBlend
  ): number {
    return Cushion.bounceIn(rotation, ball, cushionModel)
  }

  private static bounceIn(rotation: number, ball: Ball, cushionModel: { (v: Vector3,w: Vector3): { v: Vector3; w: Vector3 }; (v: Vector3,w: Vector3): { v: Vector3; w: Vector3 }; (v: Vector3,w: Vector3): { v: Vector3; w: Vector3 }; (arg0: any,arg1: any): any }) {
    ball.ballmesh?.trace.forceTrace(ball.futurePos)

    const intent = ball.isCue ? ball.followIntent : 0
    if (intent <= 0) {
      // 中杆 / 低杆 / 对象球：原样走模型，数值逐位不变
      const delta = rotateApplyUnrotate(
        rotation,
        ball.vel,
        ball.rvel,
        cushionModel
      )
      ball.vel.add(delta.v)
      ball.rvel.add(delta.w)
      return delta.v.length()
    }

    // 高杆吸库：在模型坐标系（球朝 +X 撞库，x=法向、y=切向）里，
    // 对撞库「之后」的速度做后处理，再旋回世界系。
    const vr = ball.vel.clone().applyAxisAngle(up, rotation)
    const wr = ball.rvel.clone().applyAxisAngle(up, rotation)
    const delta = cushionModel(vr, wr)
    // 撞库后的速度（模型系）
    const outVx = vr.x + delta.v.x // 法向（应为负 = 离开库）
    const outVy = vr.y + delta.v.y // 切向（沿库）
    // 法向反弹按意图衰减；保持符号，绝不翻成朝库（避免穿库 / 重复撞库）
    const newVx = outVx < 0 ? outVx * (1 - FOLLOW_ABSORB * intent) : outVx
    // 沿库切向按意图增强，保留原方向
    const newVy = outVy * (1 + FOLLOW_ALONG * intent)
    // 反算成 delta，旋回世界系后叠加（旋转不改变长度，incidentSpeed 用新 delta）
    const dv = new Vector3(newVx - vr.x, newVy - vr.y, delta.v.z)
    delta.v.copy(dv).applyAxisAngle(up, -rotation)
    delta.w.applyAxisAngle(up, -rotation)
    ball.vel.add(delta.v)
    ball.rvel.add(delta.w)
    return delta.v.length()
  }
}
