import { Ball, State } from "../ball"
import { Vector3 } from "three"
import { R, g } from "./constants"
import { upCross } from "../../utils/three-utils"

/** 袋口斜面把球引向袋心的向心加速度系数（相对 g，按越靠外越大） */
const LIP_SLOPE_ACCEL = 2.0
/** 袋内衬对水平速度的阻尼（1/s） */
const LINER_DRAG = 6.0
/** 球撞袋内壁的恢复系数 */
const LINER_RESTITUTION = 0.25

const radialDir = new Vector3()

export class Pocket {
  pos: Vector3
  radius: number

  constructor(pos: Vector3, radius: number) {
    this.pos = pos
    this.radius = radius
  }

  private static willFall(pocket: { pos: any; radius: number }, futurePosition: Vector3) {
    // v1.3.94（跳球）：加高度门限，从袋口上方飞过的球不落袋
    if (futurePosition.z > R) {
      return false
    }
    return futurePosition.distanceTo(pocket.pos) < pocket.radius
  }

  /** 球越过袋口，进入落袋状态；速度由后续重力/袋口斜面/内壁碰撞自然演化 */
  public fall(ball: Ball) {
    ball.state = State.Falling
    ball.pocket = this
    return ball.vel.length()
  }

  /**
   * 落袋阶段动力学（每步 dt）：
   *   1. 重力自由落体（竖直速度持续累积 −g·dt，不再用固定小速度）；
   *   2. 石板孔边缘/袋口斜面：球心越靠外，向心加速度越大，把球引向袋心；
   *   3. 袋内衬阻尼与侧壁碰撞（法向反弹、切向保留），模拟球在袋中蹭壁下落；
   *   4. 到达袋底后静止并置 InPocket。
   */
  public updateFall(ball: Ball, t: number) {
    ball.vel.z -= g * t

    const dx = this.pos.x - ball.pos.x
    const dy = this.pos.y - ball.pos.y
    const dist = Math.hypot(dx, dy)
    const ux = dist > 1e-9 ? dx / dist : 0
    const uy = dist > 1e-9 ? dy / dist : 0

    // 2. 袋口斜面：球心仍在袋缘支撑区（距袋心 > radius − 2R）且未沉底时受到向心加速度
    const lipStart = Math.max(0, this.radius - 2 * R)
    if (ball.pos.z > -R && dist > lipStart) {
      const over = (dist - lipStart) / R
      const accel = over * LIP_SLOPE_ACCEL * g
      ball.vel.x += ux * accel * t
      ball.vel.y += uy * accel * t
      // 斜面对球的摩擦产生指向袋心的滚动自旋
      radialDir.set(ux, uy, 0)
      ball.rvel.addScaledVector(upCross(radialDir), (accel * t) / R)
    }

    // 3. 袋内衬阻尼
    const damp = Math.max(0, 1 - LINER_DRAG * t)
    ball.vel.x *= damp
    ball.vel.y *= damp

    // 撞袋内壁：法向（朝袋外）分量按恢复系数反弹回袋心，切向保留，
    // 防止球从袋壁穿出。u 指向袋心，所以「朝外」= 速度在 −u 方向的分量。
    const wallR = this.radius
    if (dist > wallR && dist > 1e-9) {
      const vOut = -(ball.vel.x * ux + ball.vel.y * uy) // 朝袋外为正
      if (vOut > 0) {
        const vxTan = ball.vel.x + ux * vOut
        const vyTan = ball.vel.y + uy * vOut
        const vn = vOut * LINER_RESTITUTION
        ball.vel.x = vxTan + ux * vn
        ball.vel.y = vyTan + uy * vn
      }
      ball.pos.x = this.pos.x - ux * wallR
      ball.pos.y = this.pos.y - uy * wallR
    }

    const restingDepth = this.restingDepth(ball)
    if (ball.pos.z <= restingDepth) {
      ball.pos.z = restingDepth
      ball.setStationary()
      ball.state = State.InPocket
    }
  }

  private restingDepth(ball: Ball) {
    return -3 * R - (R * ball.id) / 4
  }

  static findPocket(pocketCenters: any[], ball: Ball, t: number) {
    const futurePosition = ball.futurePosition(t)
    return pocketCenters.find((p: any) => Pocket.willFall(p, futurePosition))
  }
}
