import { Vector3, Vector3Like } from "three"
import { sin, cos, hypot } from "../../utils/utils"
import { norm, upCross, up } from "../../utils/three-utils"
import {
  muC,
  g,
  m,
  R,
  I,
  e,
  ee,
  μs,
  μw,
  spinDecel,
  slidingFriction,
  rollingDecelFor,
} from "./constants"
import { Mathavan } from "./mathavan"

export function surfaceVelocity(v: any, w: any) {
  return surfaceVelocityFull(v, w).setZ(0)
}

const sv = new Vector3()
export function surfaceVelocityFull(v: Vector3Like, w: Vector3) {
  return sv.copy(v).addScaledVector(upCross(w), R)
}

/**
 * v1.5.7（#86）：抬杆击球时，**杆头速度的竖直分量有多少真正变成起跳速度**。
 *
 * 标定依据见 `cueStrike()` 里的注释与 tools/render/probe-jump157.js 的实测：
 * 不打折时满力 72° 会飞到 1 米高（真实跳球 5~20cm）；取 0.48 后
 * 30°/45°/72° 分别约 6.5cm / 12.9cm / 23.7cm，落在真实区间内。
 */
const JUMP_VZ_EFFICIENCY = 0.48

const delta = { v: new Vector3(), w: new Vector3() }

export function sliding(v: Vector3, w: Vector3) {
  const va = surfaceVelocity(v, w)
  const mu = slidingFriction(va.length())
  delta.v.copy(norm(va).multiplyScalar(-mu * g))
  delta.w.copy(norm(upCross(va)).multiplyScalar(((5 / 2) * mu * g) / R))
  delta.w.setZ(-spinDecel * Math.sign(w.z))
  return delta
}

export function rollingFull(w: Vector3, v: Vector3, t: number) {
  const mag = hypot(w.x, w.y)
  const zsign = Math.sign(w.z)
  const eps = 0.1

  if (mag < eps) {
    delta.v.set(-v.x / t, -v.y / t, 0)
    delta.w.set(-w.x / t, -w.y / t, -spinDecel * zsign)
    return delta
  }

  const speed = hypot(v.x, v.y)
  const decel = rollingDecelFor(v.x, v.y)

  // 减速向量沿行进方向反向；角减速度保持纯滚动关系 Δω_h = upCross(Δv)/R
  if (speed > 0) {
    const scale = -decel / speed
    delta.v.set(v.x * scale, v.y * scale, 0)
  } else {
    delta.v.set(0, 0, 0)
  }
  delta.w.set(-delta.v.y / R, delta.v.x / R, -spinDecel * zsign)
  return delta
}

export function forceRoll(v: Vector3, w: Vector3) {
  const wz = w.z
  w.copy(upCross(v).multiplyScalar(1 / R))
  w.setZ(wz)
}

const vr_v = new Vector3()
const wr_v = new Vector3()

export function rotateApplyUnrotate(theta: number, v: Vector3Like, w: Vector3Like, model: { (v: any,w: any): { v: Vector3; w: Vector3 }; (arg0: Vector3,arg1: Vector3): any }) {
  const vr = vr_v.copy(v).applyAxisAngle(up, theta)
  const wr = wr_v.copy(w).applyAxisAngle(up, theta)

  const delta = model(vr, wr)

  delta.v.applyAxisAngle(up, -theta)
  delta.w.applyAxisAngle(up, -theta)
  return delta
}

// Han paper cushion physics

// cushion contact point epsilon above ball centre

const epsilon = R * 0.1
const theta_a = Math.asin(epsilon / R)

const sin_a = sin(theta_a)
const cos_a = cos(theta_a)

export function s0(v: { x: number; z: number; y: number }, w: { y: number; z: number; x: number }) {
  return new Vector3(
    v.x * sin_a - v.z * cos_a + R * w.y,
    -v.y - R * w.z * cos_a + R * w.x * sin_a
  )
}

export function c0(v: { x: number }) {
  return v.x * cos_a
}

export function Pzs(s: Vector3) {
  const A = 7 / 2 / m
  return s.length() / A
}

export function Pze(c: number) {
  const B = 1 / m
  const coeff = restitutionCushion(new Vector3(c / cos_a, 0, 0))
  return (muC * ((1 + coeff) * c)) / B
}

export function isGripCushion(v: Vector3, w: Vector3) {
  const Pze_val = Pze(c0(v))
  const Pzs_val = Pzs(s0(v, w))
  return Pzs_val <= Pze_val
}

function basisHan(v: any, w: any) {
  return {
    c: c0(v),
    s: s0(v, w),
    A: 7 / 2 / m,
    B: 1 / m,
  }
}

function gripHan(v: Vector3, w: Vector3) {
  const { c, s, A, B } = basisHan(v, w)
  const ecB = (1 + e) * (c / B)
  const PX = (-s.x / A) * sin_a - ecB * cos_a
  const PY = s.y / A
  const PZ = (s.x / A) * cos_a - ecB * sin_a
  return impulseToDelta(PX, PY, PZ)
}

function slipHan(v: Vector3, w: Vector3) {
  const { c, B } = basisHan(v, w)
  const ecB = (1 + e) * (c / B)
  const mu = muCushion(v)
  const phi = Math.atan2(v.y, v.x)
  const cos_phi = Math.cos(phi)
  const sin_phi = Math.sin(phi)
  const PX = -mu * ecB * cos_phi * cos_a - ecB * cos_a
  const PY = mu * ecB * sin_phi
  const PZ = mu * ecB * cos_phi * cos_a - ecB * sin_a
  return impulseToDelta(PX, PY, PZ)
}

/**
 * Based directly on Han2005 paper.
 * Expects ball to be bouncing in +X plane.
 *
 * @param v ball velocity
 * @param w ball spin
 * @returns delta to apply to velocity and spin
 */
export function bounceHan(v: Vector3, w: Vector3) {
  if (isGripCushion(v, w)) {
    return gripHan(v, w)
  } else {
    return slipHan(v, w)
  }
}

/**
 * Modification Han 2005 paper by Taylor to blend two bounce regimes.
 * Motive is to remove cliff edge discontinuity in original model.
 * Gives more realistic check side (reverse side played at steep angle)
 *
 * @param v ball velocity
 * @param w ball spin
 * @returns delta to apply to velocity and spin
 */
export function bounceHanBlend(v: Vector3, w: Vector3) {
  const deltaGrip = gripHan(v, w)
  const deltaSlip = slipHan(v, w)

  const isCheckSide = Math.sign(v.y) === Math.sign(w.z)
  const factor = isCheckSide ? Math.cos(Math.atan2(v.y, v.x)) : 1

  const delta = {
    v: deltaSlip.v.lerp(deltaGrip.v, factor),
    w: deltaSlip.w.lerp(deltaGrip.w, factor),
  }
  return delta
}

function impulseToDelta(PX: number, PY: number, PZ: number) {
  return {
    v: new Vector3(PX / m, PY / m),
    w: new Vector3(
      (-R / I) * PY * sin_a,
      (R / I) * (PX * sin_a - PZ * cos_a),
      (R / I) * PY * cos_a
    ),
  }
}

export function muCushion(v: Vector3) {
  const theta = Math.atan2(Math.abs(v.y), v.x)
  return 0.471 - theta * 0.241
}

export function restitutionCushion(v: Vector3) {
  const e = 0.39 + 0.257 * v.x - 0.044 * v.x * v.x
  return e
}

function cartesionToBallCentric(v: Vector3Like, w: Vector3Like) {
  const mathavan = new Mathavan(m, R, ee, μs, μw)
  mathavan.solve(v.x, v.y, w.x, w.y, w.z)

  const rv = new Vector3(mathavan.vx, mathavan.vy, 0)
  const rw = new Vector3(mathavan.ωx, mathavan.ωy, mathavan.ωz)

  return { v: rv.sub(v), w: rw.sub(w) }
}

/**
 * Bounce is called with ball travelling in +x direction to cushion,
 * mathavan expects it in +y direction and also requires angle
 * and spin to be relative to direction of ball travel.
 */
export function mathavanAdapter(v: Vector3, w: Vector3) {
  return rotateApplyUnrotate(Math.PI / 2, v, w, cartesionToBallCentric)
}

export interface CueStrike {
  vel: Vector3
  rvel: Vector3
}

/**
 * Resolve a cue strike into linear and angular velocity.
 */
export function cueStrike(
  angle: number,
  power: number,
  offset: Vector3,
  elevation: number = 0
): CueStrike {
  const speed = power * (1 - 0.25 * offset.lengthSq())
  const vel = norm(new Vector3(cos(angle), sin(angle), 0)).multiplyScalar(speed)
  const velCos = vel.clone().multiplyScalar(cos(elevation))
  // v1.3.94（跳球）：抬杆时线速度同时含竖直分量（speed·sin elevation）
  //
  // v1.5.7（#86）：竖直分量要乘**起跳效率** JUMP_VZ_EFFICIENCY。
  //
  // 旧式 `vz = speed·sin(elevation)` 把杆头速度的竖直分量**全额**变成起跳
  // 速度，等于假设球是被杆头「向上抛」出去的。真实跳球完全不是这样：
  // 杆头是**斜向下**压球，球被压向台面，靠台面给的法向冲量反弹起来；
  // 这个过程中竖直动量大部分被台面吸收（还有杆头与球的挤压变形损失），
  // 只有一部分转成起跳速度。
  //
  // 不打折的后果（tools/render/probe-jump157.js 满力实测）：
  //   30° → 最高 24.7cm / 飞 195cm
  //   45° → 最高 54.0cm / 飞 227cm
  //   72° → 最高 99.4cm / 飞 133cm   ← 飞一米高，台面才 2.8m 长
  // 对照真实跳球（越过一颗球即可，高度 5~20cm、飞越 20~60cm）明显失真。
  //
  // 乘 0.48 后的理论值：30°→6.5cm/94cm，45°→12.9cm/108cm，72°→23.7cm/64cm。
  // 既贴真实，又保留了「仰角越大跳得越高越近、越小跳得越远越贴地」的手感。
  velCos.z = speed * Math.sin(elevation) * JUMP_VZ_EFFICIENCY

  /**
   * v1.20.14（抬杆自旋）：自旋必须按**实际球心速度**算，不能拿未折减的
   * `vel` 再除一次 cos。
   *
   * 旧写法传给 cueToSpin 的是未乘 cos 的 `vel`（长度 = speed），而 cueToSpin
   * 内部又用 `1/max(0.5,cosα)` 再放大一次 —— 抬杆 72° 时自旋被放大
   * 1/cos²(72°) ≈ 10.5 倍。物理上抬杆只降低打进球的水平冲量，自旋随球速
   * 一同变小，绝不该反向暴涨；这也是「陡抬杆跳球会带出夸张侧旋」的来源。
   * 这里改传实际水平速度（speed·cos），并把 projection 固定为 1，总效果
   * 是「自旋随抬杆单调减小」，平杆（cos=1）与旧行为完全一致。
   */
  const vh = new Vector3(vel.x, vel.y, 0).multiplyScalar(Math.cos(elevation))

  return {
    vel: velCos,
    rvel: cueToSpin(offset, vh, elevation),
  }
}

/**
 * Spin on ball after strike with cue
 * https://billiards.colostate.edu/technical_proofs/new/TP_A-12.pdf
 *
 * @param offset (x,y,0) from center strike where x,y range from -0.5 to 0.5 the fraction of R from center.
 * @param v velocity of ball after strike
 * @param elevation angle of cue in radians
 * @returns angular velocity
 */
export function cueToSpin(offset: Vector3, v: Vector3, elevation: number = 0) {
  const cosAlpha = Math.max(1e-3, Math.cos(elevation))
  const sinAlpha = Math.sin(elevation)

  /**
   * v1.20.14：不再除 cos。调用方（cueStrike）传进来的已是**实际球心水平
   * 速度**，自旋 ∝ 该速度即可；再除一次 cos 会把抬杆自旋放大 1/cos 倍。
   * 保留常数 1 只为让下面公式保持单一形式。
   */
  const projection = 1
  const spinRate =
    ((5 / 2) * v.length() * (offset.length() * R)) / (R * R * projection)
  const dir = v.clone().normalize()
  const q = dir.clone().multiplyScalar(cosAlpha).addScaledVector(up, -sinAlpha)
  const spinAxis = Math.atan2(-offset.x, offset.y)
  const rvel = upCross(dir).applyAxisAngle(q, spinAxis).multiplyScalar(spinRate)
  return rvel
}
