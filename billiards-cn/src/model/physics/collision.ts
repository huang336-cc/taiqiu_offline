import { Vector3 } from "three"
import { Ball, State } from "../ball"
import { CollisionThrow } from "./collisionthrow"
import { R } from "./constants"

export class Collision {
  static willCollide(a: Ball, b: Ball, t: number): boolean {
    /**
     * v1.20.14：已判出界的球不参与碰撞。
     *
     * `checkOffTable` 把出界球夹回库线并 `setStationary`，但它仍留在
     * `table.pairs` 里。若继续参与碰撞，一整个被撞出界的摆球堆会全部
     * 停在同一条库线上（x 都等于 tableX、彼此间距恰好 2R），反复互相
     * 判定碰撞又推不开 → `prepareAdvanceAll` 恒定 false → `Depth exceeded`。
     * 实测 poweraudit 的摆球堆场景每轮必现。
     */
    if (a.offTable || b.offTable) return false
    if (!(a.inMotion() || b.inMotion()) || !a.onTable() || !b.onTable()) {
      return false
    }
    if (a.futurePosition(t).distanceToSquared(b.futurePosition(t)) >= 4 * R * R) {
      return false
    }
    /**
     * v1.20.14：必须**正在接近**才算碰撞。
     *
     * 只判距离会有一个死循环：两球恰好相切（中心距 = 2R）且相对速度≈0 时，
     * 浮点量化让距离时大时小，`prepareAdvanceAll` 每帧都判定碰撞，而法向
     * 冲量≈0、位置不动 → 100 层后抛 `Depth exceeded`。要求相对位置与相对
     * 速度的点积为正（沿连心线相互靠近），可以从判据上根除这类伪碰撞；
     * 真实的迎面相撞点积必然为正，不受影响。
     */
    const rx = b.pos.x - a.pos.x
    const ry = b.pos.y - a.pos.y
    const rz = b.pos.z - a.pos.z
    const vx = a.vel.x - b.vel.x
    const vy = a.vel.y - b.vel.y
    const vz = a.vel.z - b.vel.z
    return rx * vx + ry * vy + rz * vz > 0
  }

  static collide(a: Ball, b: Ball) {
    const speed = Collision.updateVelocities(a, b)
    /**
     * v1.20.14（Depth exceeded）：碰撞后做一次位置分离。
     *
     * `willCollide` 的判据是「未来位置中心距 < 2R」。两球**恰好相切**时
     * （中心距 == 2R，例如一球滚过去停在另一球旁边）浮点量化后可能变成
     * 略小于 2R，于是每帧都判定为碰撞；而法向相对速度此时≈0，冲量≈0，
     * 位置一动不动 → `prepareAdvanceAll` 永远返回 false，100 层后抛
     * `Depth exceeded`，整局卡死。实测满力 72° 跳球落地后滚到目标球旁边
     * 就能稳定复现。
     *
     * 只在**确有重叠**（d < 2R − ε）时把两球沿连心线各推开一半，重叠量
     * 是浮点级（<1e-5 m），对正常碰撞（相切）没有任何可见影响。
     */
    Collision.separateOverlap(a, b)
    return speed
  }

  /** 把重叠的两球沿连心线对称推开，消除「恰好相切」的浮点抖动。 */
  private static separateOverlap(a: Ball, b: Ball) {
    const dx = b.pos.x - a.pos.x
    const dy = b.pos.y - a.pos.y
    const dz = b.pos.z - a.pos.z
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz)
    const minD = 2 * R
    if (d >= minD || d < 1e-9) return
    const push = (minD - d) * 0.5
    const ux = dx / d
    const uy = dy / d
    const uz = dz / d
    a.pos.x -= ux * push
    a.pos.y -= uy * push
    a.pos.z -= uz * push
    b.pos.x += ux * push
    b.pos.y += uy * push
    b.pos.z += uz * push
  }

  static readonly p = new Vector3()
  static readonly v = new Vector3()
  static readonly contactA = new Vector3()
  static readonly contactB = new Vector3()

  static positionsAtContact(a: Ball, b: Ball) {
    this.p.subVectors(a.pos, b.pos)
    this.v.subVectors(a.vel, b.vel)

    const rSum = 2 * R
    const aCoeff = this.v.lengthSq()

    if (aCoeff === 0) {
      return {
        a: this.contactA.copy(a.pos),
        b: this.contactB.copy(b.pos),
      }
    }

    const bCoeff = 2 * this.p.dot(this.v)
    const cCoeff = this.p.lengthSq() - rSum * rSum

    const discriminant = bCoeff * bCoeff - 4 * aCoeff * cCoeff

    const t =
      discriminant < 0 ? 0 : (-bCoeff - Math.sqrt(discriminant)) / (2 * aCoeff)

    return {
      a: this.contactA.copy(a.pos).addScaledVector(a.vel, t),
      b: this.contactB.copy(b.pos).addScaledVector(b.vel, t),
    }
  }

  static readonly model = new CollisionThrow()

  private static updateVelocities(a: Ball, b: Ball) {
    const impactSpeed = Collision.model.updateVelocities(a, b)
    /**
     * v1.20.14（跳球穿天）：**绝不能**把空中的球改写成 Sliding。
     *
     * Sliding / Rolling 都是「台面约束运动」——`Ball.update()` 对它们只做
     * 水平积分，竖直分量虽被保留却**不再受重力**（重力只在 updateAirborne
     * 里施加）。跳球（或任何腾空球）一旦在飞行途中撞到别的球，旧代码在这里
     * 无条件置 Sliding，后果是：竖直速度被永久冻结，球以恒定的 vz 一路垂直
     * 上升、永不落地，本杆也永远不结算。实测满力 30° 跳球撞球后 z 从 6cm
     * 单调涨到 77cm 且毫无回落。
     *
     * 只把**贴台的球**转入滑动；空中的球保持 Airborne，继续走重力积分。
     */
    if (!a.isAirborne()) a.state = State.Sliding
    if (!b.isAirborne()) b.state = State.Sliding
    return impactSpeed
  }
}
