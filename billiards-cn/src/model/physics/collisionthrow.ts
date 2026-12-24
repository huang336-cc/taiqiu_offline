import { Vector3 } from "three"
import { Ball } from "../ball"
import { Collision } from "./collision"
import { I, m, R } from "./constants"
import { upCross } from "../../utils/three-utils"
import { exp } from "../../utils/utils"
import { TableGeometry } from "../../view/tablegeometry"

/**
 * v2.0.14（贴库冻结球 · 母球应反弹）：判断目标球 b 是否沿推挤方向 ab 紧贴库边，
 * 且撞击基本垂直于该库 —— 此时目标球被库支撑、无法沿连心线离开，等效于母球
 * 直接撞库（frozen ball）。"球心可达边界"就是 TableGeometry.tableX/tableY
 * （球表面刚好触库时球心所在位置），贴库球球心正在这条线上。
 *
 * 只有母球(a.isCue)的纵向跟进会用到这个判断：跟进的物理假设是"撞后前方有
 * 空间让母球继续前滚"，目标球贴库被钉死时该假设不成立，若仍强行把母球沿
 * 连心线速度改写成跟进值，母球会被按在朝库方向、与目标球/库反复碰撞直至
 * 能量耗尽 —— 表现为母球和贴库球"都不动"（用户实测）。跳过跟进后，天然
 * 弹性碰撞会把母球反弹回来，符合"贴库球不动、母球反弹"的真实物理。
 */
function pinnedToCushion(b: Ball, ab: Vector3): boolean {
  // 贴库容差：球心到库线半颗球以内视为"贴库冻结"
  const eps = R * 0.5
  // 撞击方向须**几乎垂直**于库（|分量|≥0.985）。等半径球正撞时连心线与
  // 运动方向夹角 sinθ=瞄准偏移/(2R)：偏移 0.5R→θ≈14.5°→|ab.x|≈0.968，
  // 会被这条门槛排除，保持小偏移切球的原有走位；只有偏移 <0.34R 的近正撞
  // （即用户 report 的"径直击打"）才被判为冻结。
  const NORMAL_MIN = 0.985
  if (Math.abs(ab.x) >= Math.abs(ab.y)) {
    if (Math.abs(ab.x) < NORMAL_MIN) return false
    const cushionX = ab.x > 0 ? TableGeometry.tableX : -TableGeometry.tableX
    return Math.abs(cushionX - b.pos.x) <= eps
  }
  if (Math.abs(ab.y) < NORMAL_MIN) return false
  const cushionY = ab.y > 0 ? TableGeometry.tableY : -TableGeometry.tableY
  return Math.abs(cushionY - b.pos.y) <= eps
}

/**
 * v1.3.94（斯登 / 跟杆 / 缩杆）：纵向自旋 → 撞后沿连心线速度的增益。
 *
 * 物理本质：白球撞击前的高低杆自旋（绕水平横向轴）在撞后转化为沿连心线
 * 的平动分量 —— 顶杆跟进、低杆回缩、中杆停球。增益把「自旋量」映射成
 * 「沿连心线速度」，取 0.5 为起手标定：
 *   · 中杆(offset.y=0)：rvel=0 → 母球撞后即停（斯登）；
 *   · 满跟进(offset.y≈+0.4)：母球沿连心线跟进约 0.6·V；
 *   · 满缩杆(offset.y≈−0.45)：母球回缩约 0.6·V。
 * 取值经验校准，详见 botmatch 回归（清台 100% / 均杆 ~11 / 摔袋 ~2~3% 红线）。
 */
const FOLLOW_GAIN = 0.5

const ab_v = new Vector3()
const abTangent_v = new Vector3()
const vPoint_v = new Vector3()
const vRelTangentialVec_v = new Vector3()
const impulseTangential_v = new Vector3()
const impulseNormal_v = new Vector3()
const angularImpulse_v = new Vector3()
const temp_v = new Vector3()

/**
 * Based on
 * https://billiards.colostate.edu/technical_proofs/new/TP_A-14.pdf
 *
 */
export class CollisionThrow {
  normalImpulse!: number
  tangentialImpulse!: number

  private dynamicFriction(vRel: number): number {
    return 0.01 + 0.108 * exp(-1.088 * vRel)
  }

  public updateVelocities(a: Ball, b: Ball) {
    const contact = Collision.positionsAtContact(a, b)
    a.ballmesh?.trace.forceTrace(contact.a)
    b.ballmesh?.trace.forceTrace(contact.b)
    const ab = ab_v.subVectors(contact.b, contact.a).normalize()
    const abTangent = abTangent_v.set(-ab.y, ab.x, 0)

    const e = 0.925
    const vPoint = vPoint_v
      .copy(a.vel)
      .sub(b.vel)
      .add(temp_v.copy(ab).multiplyScalar(-R).cross(a.rvel))
      .sub(temp_v.copy(ab).multiplyScalar(R).cross(b.rvel))

    const vRelNormalMag = ab.dot(vPoint)
    const vRelTangentialVec = vRelTangentialVec_v
      .copy(vPoint)
      .addScaledVector(ab, -vRelNormalMag)
    const vRelMag = vRelTangentialVec.length()

    const μ = this.dynamicFriction(vRelMag)

    // Normal impulse (inelastic collision)
    this.normalImpulse = (-(1 + e) * vRelNormalMag) / (2 / m)

    // Tangential impulse (frictional constraint)
    const impulseTangential = impulseTangential_v.set(0, 0, 0)
    if (vRelMag > 1e-8) {
      const maxJt_friction = μ * Math.abs(this.normalImpulse)
      const maxJt_stick = (m / 7) * vRelMag
      const jtMag = Math.min(maxJt_friction, maxJt_stick)
      impulseTangential.copy(vRelTangentialVec).multiplyScalar(-jtMag / vRelMag)
      this.tangentialImpulse = impulseTangential.dot(abTangent)
    } else {
      this.tangentialImpulse = 0
    }

    // Impulse vectors
    const impulseNormal = impulseNormal_v
      .copy(ab)
      .multiplyScalar(this.normalImpulse)

    // v1.3.94（跳球）：贴台才压平 z（详见 v1.3.94 改动说明）
    a.vel
      .addScaledVector(impulseNormal, 1 / m)
      .addScaledVector(impulseTangential, 1 / m)
    if (!a.isAirborne()) a.vel.z = 0
    b.vel
      .addScaledVector(impulseNormal, -1 / m)
      .addScaledVector(impulseTangential, -1 / m)
    if (!b.isAirborne()) b.vel.z = 0

    // Angular velocity updates
    // Jt is the tangential impulse applied TO ball A.
    // The force acts at the contact point relative to ball A: rA = R * ab
    // Torque for A: tauA = rA x Jt = (R * ab) x Jt
    // For ball B, the impulse is -Jt and it acts at rB = -R * ab
    // Torque for B: tauB = rB x (-Jt) = (-R * ab) x (-Jt) = (R * ab) x Jt
    // Thus both balls receive the SAME angular impulse.
    const angularImpulse = angularImpulse_v
      .copy(ab)
      .multiplyScalar(R)
      .cross(impulseTangential)

    a.rvel.addScaledVector(angularImpulse, 1 / I)
    b.rvel.addScaledVector(angularImpulse, 1 / I)

    // v1.3.94（斯登 / 跟杆 / 缩杆）：纵向自旋 → 撞后沿连心线速度。
    //
    // 此前此文件对两球施加「同向同量」的角冲量，纵向(高低杆)自旋完全不参与
    // 撞后平动 —— 斯登/跟进/缩杆在物理上毫无区别（母球一律按自然分离角走，
    // 等同斯登）。这里补上「白球纵向自旋 → 沿连心线速度」：
    //   顶杆(follow / offset.y>0) → 母球沿 ab 跟进；
    //   低杆(draw   / offset.y<0) → 母球沿 ab 回缩；
    //   中杆(stun   / offset.y=0) → 母球撞后即停（清除法向残余 ≈0.04V）。
    //
    // 仅作用于白球(a)：balls[0] 恒为白球、且碰撞对 (a,b) 排序保证 a<b，故白球
    // 参与的碰撞里 a 即白球；对象球之间不施加，避免改变其碰撞行为（守 AI 红线）。
    // v1.20.14（跳球）：**只在双方都贴台时**才施加「纵向自旋→连心线速度」。
    //
    // 这条规则隐含两个台面假设：(1) 连心线是水平的，(2) 顶旋靠台呢摩擦在
    // 撞后继续推动母球。空中相撞两个前提都不成立：ab 带 z 分量，直接把
    // 「沿 ab 的速度」改写成 followV，等于把母球的**竖直速度也一并覆盖**，
    // 跳球撞到障碍球后会突然掉高或反向下坠；而且空中没有台呢，跟进本来就
    // 无从产生。实测满力 30° 跳球撞球瞬间 vx 由 4.54 被抹成 0.27。
    if (
      a.isCue &&
      !a.isAirborne() &&
      !b.isAirborne() &&
      !pinnedToCushion(b, ab)
    ) {
      const transverse = upCross(ab) // 水平、垂直于连心线：高低杆自旋轴
      const longSpin = a.rvel.dot(transverse) // 顶杆为正、缩杆为负（见 cueToSpin）
      // 与撞前自旋匹配的沿连心线速度：自然滚动 longSpin≈V/R → 跟进≈V·GAIN
      const followV = longSpin * R * FOLLOW_GAIN
      const curAlong = a.vel.dot(ab)
      a.vel.addScaledVector(ab, followV - curAlong)
    }

    return vRelNormalMag
  }
}
