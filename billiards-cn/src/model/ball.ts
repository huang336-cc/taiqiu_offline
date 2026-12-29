import { Vector3, Vector3Like } from "three"
import { zero, vec, passesThroughZero } from "../utils/three-utils"
import {
  forceRoll,
  rollingFull,
  sliding,
  surfaceVelocityFull,
} from "../model/physics/physics"
import { g, μs, R } from "../model/physics/constants"
import { BallMesh } from "../view/ballmesh"
import { Pocket } from "./physics/pocket"
import { BallAppearance } from "../view/ballappearance"

export enum State {
  Stationary = "Stationary",
  Rolling = "Rolling",
  Sliding = "Sliding",
  Falling = "Falling",
  /**
   * v1.3.94：空中状态（跳球）。引擎此前严格 2D，此状态不存在；放开竖直
   * 运动后必须有独立分支：空中的球不受台面摩擦、不被 forceRoll 强制前滚、
   * 也不该被判为 Rolling。新增状态必须同步 inMotion()，否则
   * Table.allStationary() 会在球还在空中时返回 true，导致本杆提前结算。
   */
  Airborne = "Airborne",
  InPocket = "InPocket",
}

export class Ball {
  readonly pos: Vector3
  readonly vel: Vector3 = zero.clone()
  readonly rvel: Vector3 = zero.clone()
  readonly futurePos: Vector3 = zero.clone()
  readonly ballmesh!: BallMesh
  state: State = State.Stationary
  pocket!: Pocket
  /** v1.3.94（斯登/跟杆/缩杆）：标识白球。碰撞冲量只把纵向自旋→速度作用于
   *  白球，对象球间不施加，避免改变对象球碰撞行为（守住 AI 不退化红线）。
   *  Table 构造时对 balls[0] 置 true（白球恒为 balls[0]，见 table.ts）。 */
  isCue = false

  /**
   * v2.0.19（高杆吸库）：本杆击球时的「高杆意图」强度，0~1。
   *
   * 背景：真实物理里，超出纯滚动的那点前旋在滑行约 2mm 内就被台面摩擦吃光，
   * 撞库瞬间 k 恒为 1（纯滚动），撞库模型收不到任何高杆信号 —— 结果高杆撞库
   * 反而因入射速度更大而弹得最远，做不出「吸库」。因此改为在击球瞬间记录打点
   * 意图（offset.y / offCenterLimit），由撞库出口据此削弱法向反弹、增强沿库切向。
   *
   * 只由 `Cue.hit()` / `previewShot()` 在每次击球时写入，不序列化：回放按帧数据
   * 播放、不做物理重跑；AI 预测走 `cue.hit()` 会自动带上同一份意图。
   */
  followIntent = 0

  /**
   * v1.3.95：本杆开始时的位置，由 `Table.hit()` 写入。
   * 球飞出台面后（跳台犯规）要按规则放回原处，就得知道「原处」在哪。
   */
  readonly shotStart: Vector3 = new Vector3()

  /**
   * v1.3.95：本杆是否已经飞出台面。
   *
   * 一旦置位，该球就不再参与后续的碰撞 / 库边判定 —— 否则一个位于库外的球
   * 会被 `Cushion.bounceAny` 算出荒谬的速度（实测 vx 被翻到 -900 m/s），
   * 一步横跨整张台并引发连锁碰撞，最终 `Depth exceeded` 抛错卡死。
   * 由 `Table.checkOffTable` 写入，下一杆 `Table.hit()` 时清零。
   */
  offTable = false

  /**
   * v1.3.95：本杆是否曾经腾空过（哪怕已经落地）。
   *
   * 这是判「是不是真的飞出了球桌」的关键前提：**要离开台面就必须越过库边，
   * 而越过库边只可能发生在腾空时**。因此出界判定只对曾腾空的球生效，
   * 纯地面滚动 / 撞库的球永远不会走到界外，也就不会被误判。
   * 由 `updateAirborne` 置位，下一杆 `Table.hit()` 时清零。
   */
  wasAirborne = false

  public static id = 0
  readonly id = Ball.id++
  readonly label: number | undefined
  readonly appearance: BallAppearance | undefined

  /**
   * 数值判定「已经纯滚动」的接触点滑移阈值（m/s）。
   *
   * 真正的滑→滚过渡由 updateVelocity 在单步内求滑移过零时刻完成；
   * 该阈值仅用于落地/外部直接置状态时的数值兜底（float32 量化量级）。
   */
  static readonly slipEpsilon = 1e-4

  /**
   * v1.3.65：滚动状态下「线速度低于此值即判定静止」的显式阈值（m/s）。
   *
   * 原逻辑只有一条判据 —— `passesZero()` 里「本步速度增量 ≥ 当前速度」，
   * 且滚动时还额外要求 `|rvel.z| <= |Δw.z|`（见下）。带侧旋的球在线速度早已
   * 归零后，仍要等侧旋一路衰减完才肯判静止（实测约 5 秒），每杆结算被白白
   * 拖后，观感就是「球停了但系统还不出下一杆」。
   *
   * 取 1 cm/s：以滚动减速度 0.0977 m/s² 计，从 0.01 m/s 减到 0 只需 0.1 秒、
   * 位移 0.5 mm，肉眼完全不可见，可以安全截断。
   *
   * 只在 Rolling 分支生效 —— Sliding 状态下「线速度小但角速度大」是合法的
   * 物理状态（高杆/低杆起手瞬间），不能一刀切。
   */
  static readonly haltSpeed = 0.01

  /**
   * v1.3.94（跳球）：判定「这一杆是否让白球离台」的竖直速度门限（m/s）。
   * 取 0.05：以 g=9.8 计对应最大高度 ≈ v²/(2g) ≈ 0.13mm，远小于球半径，
   * 等价于「没离台」。用它做门限可保证平杆/微抬杆行为完全不变。
   */
  static readonly airborneThreshold = 0.05

  /**
   * v1.20.14：落地损失比例上限已移除。
   *
   * 旧版用 `landingMaxLossRatio = 0.6` 硬性截断，是为了兜住「一律按 μs·vz
   * 减速」在高速砸地时把球直接按停的观感问题。现在落地损失按接触点滑移量
   * 与摩擦上限取小（见 applyLandingLoss），本身就有物理上界、不会凭空把球
   * 按死，这条人为截断反而会让强下旋落地少减了它该减的速度，故一并去掉。
   */

  constructor(pos: Vector3, color?: string|number|undefined, label?: number, appearance?: BallAppearance) {
    this.pos = pos.clone()
    this.label = label
    this.appearance = appearance
    if (typeof document !== "undefined") {
      this.ballmesh = new BallMesh(
        color || 0xeeeeee * Math.random(),
        label,
        appearance
      )
    }
  }

  readonly velBefore: Vector3 = new Vector3()

  update(t: number) {
    if (this.state == State.Falling) {
      this.updatePosition(t)
      this.pocket?.updateFall(this, t)
    } else if (this.state == State.Airborne) {
      this.updateAirborne(t)
    } else if (this.state == State.Rolling) {
      // A rolling ball can apply the trapezium rule
      // since it is guaranteed to be decelerating
      // this allows 'futurePos' which uses just current vel
      // to be a safe upper bound on actual position
      this.velBefore.copy(this.vel)
      this.updateVelocity(t)
      this.pos.addScaledVector(this.velBefore, t / 2)
      this.pos.addScaledVector(this.vel, t / 2)
    } else {
      // sliding ball more conservative less accurate
      this.updatePosition(t)
      this.updateVelocity(t)
    }
  }

  updateMesh(t: number) {
    this.ballmesh?.updateAll(this, t)
  }

  /**
   * v1.3.94（跳球）：空中运动积分。只受重力，水平分量空中不衰减（无台面
   * 摩擦）。梯形法积分竖直：z' = z + (vz + vz')·t/2，vz' = vz - g·t。
   * 落地（z ≤ 0）夹回 z=0、清除竖直速度，再按水平/角速度关系交还滚动或滑动。
   *
   * v1.5.6（#78）：落地必须付出水平速度代价 —— 此前只把 vz 清零，水平速度
   * 一毫不受损，球从空中砸下来却像没发生过撞击一样继续全速前冲（实测落地
   * 前后水平速度 1.4573 → 1.4501，差值仅来自正常台呢摩擦），用户报「跳球后
   * 球速错误」。按库仑摩擦冲量补上这部分损失，见 applyLandingLoss。
   */
  private updateAirborne(t: number) {
    // v1.3.95：留下腾空痕迹，供 Table.checkOffTable 判断出界合法性
    this.wasAirborne = true
    const zBefore = this.pos.z
    const vzBefore = this.vel.z
    const vzAfter = vzBefore - g * t
    this.pos.z = zBefore + ((vzBefore + vzAfter) / 2) * t
    this.pos.x += this.vel.x * t
    this.pos.y += this.vel.y * t
    this.vel.z = vzAfter
    if (this.pos.z <= 0) {
      this.pos.z = 0
      const vzImpact = Math.abs(this.vel.z)
      this.vel.z = 0
      this.applyLandingLoss(vzImpact)
      this.state = this.isRolling() ? State.Rolling : State.Sliding
    }
  }

  /**
   * v1.5.6（#78）：落地冲击造成的水平速度损失。
   *
   * ## 旧实现及其物理缺陷（v1.20.14 修正）
   * 旧版一律 `Δv = μs·|vz|` 沿水平方向减速，**完全不看自旋**。这等于假设
   * 球落地时接触点一定在向前滑，可真实落地时接触点的滑移由「平动 + 旋转」
   * 共同决定：
   *   · 纯滚动落地（ωR = v）：接触点相对速度 ≈ 0 → **几乎不损失**；
   *   · 顶旋落地（ωR > v）：接触点向后滑 → 摩擦**向前**推，球反而加速；
   *   · 下旋落地（ω < 0）：接触点向前滑 → 摩擦向后，强烈减速甚至回弹。
   * 旧实现把三种情况压成同一个数，直接导致「跳球带顶杆落地掉速」
   * 「跳球带缩杆落地不回拉」，也让跳球后完全失去走位控制。
   *
   * ## 现在的模型（库仑摩擦冲量）
   * 接触点在球底，相对球心 r = (0, 0, −R)，接触点水平滑移速度
   *   s = v_h + ω × r = (vx − R·ωy, vy + R·ωx)
   * 法向冲量（完全非弹性落地）Jn = m·|vz|，切向摩擦上限 Jt = μs·Jn，
   * 折算成水平速度上限 Δv_max = μs·|vz|。同时「粘着」约束要求滑移被消除
   * 即止：由 Δv_contact = (7/2)·Δv（均匀球，见下方系数）得 Δv = 2s/7。
   * 取二者较小值，方向与滑移相反，并同步把角速度改到匹配（摩擦冲量对球心
   * 的力矩），于是顶旋落地被吃掉、下旋落地被放大，纯滚动严格不损失。
   *
   * 收敛性：这一步只做一次线性冲量，不做迭代；落地后若仍有滑移，交给
   * Sliding 状态下的 sliding() 继续衰减 —— 与台面上的滑动摩擦同一套模型。
   */
  private applyLandingLoss(vzImpact: number) {
    if (vzImpact <= 0) return
    // 接触点（球底）的水平滑移速度：ω × (0,0,−R) = (−R·ωy, R·ωx, 0)
    const slipX = this.vel.x - R * this.rvel.y
    const slipY = this.vel.y + R * this.rvel.x
    const slip = Math.hypot(slipX, slipY)
    if (slip <= 1e-6) return // 纯滚动落地：无相对滑移，不产生摩擦冲量

    // Δv = min(粘着所需 2s/7, 摩擦上限 μs·|vz|)
    const dv = Math.min((2 / 7) * slip, μs * vzImpact)
    if (dv <= 0) return

    const ux = slipX / slip
    const uy = slipY / slip
    this.vel.x -= ux * dv
    this.vel.y -= uy * dv

    // 同一摩擦冲量作用在球底，产生力矩：Δω = (5/(2R))·(−uy, ux, 0)·dv
    // 由 Δω×r 与 Δv 同向、且 |Δω×r| = (5/2)Δv 推出接触点速度变化 (7/2)Δv，
    // 与上面 2s/7 的系数互为表里，保证「滑移刚好被消除」。
    const c = (5 / (2 * R)) * dv
    this.rvel.x += -uy * c
    this.rvel.y += ux * c
  }

  private updatePosition(t: number) {
    this.pos.addScaledVector(this.vel, t)
  }

  private updateVelocity(t: number) {
    if (!this.inMotion()) return
    if (this.isRolling()) {
      this.state = State.Rolling
      // v1.3.65：线速度已低到肉眼不可见时直接停球，不再等侧旋衰减完
      // （阈值取 1 cm/s，理由见 Ball.haltSpeed 注释）。
      if (this.vel.length() < Ball.haltSpeed) {
        this.setStationary()
        return
      }
      forceRoll(this.vel, this.rvel)
      this.addDelta(t, rollingFull(this.rvel, this.vel, t))
      return
    }

    this.state = State.Sliding
    const delta = sliding(this.vel, this.rvel)
    // 接触点滑移速度（球底相对台呢）：s = v + ω×(0,0,-R)
    const sx = this.vel.x - R * this.rvel.y
    const sy = this.vel.y + R * this.rvel.x
    const slip0 = Math.hypot(sx, sy)
    const nx = this.vel.x + delta.v.x * t - R * (this.rvel.y + delta.w.y * t)
    const ny = this.vel.y + delta.v.y * t + R * (this.rvel.x + delta.w.x * t)
    const crossed = slip0 > 0 && sx * nx + sy * ny <= 0
    if (crossed) {
      // 单步内滑移过零：按过零比例裁剪本步摩擦冲量，随后精确切入纯滚动
      const slip1 = Math.hypot(nx, ny)
      const frac = slip0 / (slip0 + slip1)
      delta.v.multiplyScalar(frac)
      delta.w.multiplyScalar(frac)
    }
    const halted = this.addDelta(t, delta)
    if (crossed && !halted) {
      forceRoll(this.vel, this.rvel)
      this.state = State.Rolling
    }
  }

  private addDelta(t: number, delta: { v: Vector3; w: Vector3 }): boolean {
    // 1. Mutate by t upfront for the check, matching your existing structure
    delta.v.multiplyScalar(t)
    delta.w.multiplyScalar(t)

    // 2. Separate logic: Let passesZero handle the check, and handle the state mutation cleanly
    if (this.passesZero(delta)) {
      this.setStationary()
      return true
    }
    this.vel.add(delta.v)
    this.rvel.add(delta.w)
    return false
  }

  private passesZero(delta: { v: Vector3; w: Vector3 }): boolean {
    // In Sliding state: Both linear and angular friction must overcome momentum to halt.
    // In Rolling state: Breaking traction on either side forces a transition or a halt.
    const vz = passesThroughZero(this.vel, delta.v)
    const wz = passesThroughZero(this.rvel, delta.w)
    const halts = this.state === State.Rolling ? vz || wz : vz && wz

    if (!halts) return false

    // Catch vertical spin (Z-axis) overshoot dynamically.
    // If the step size is larger than remaining angular velocity, it has spent its energy.
    return Math.abs(this.rvel.z) <= Math.abs(delta.w.z)
  }

  setStationary() {
    this.vel.copy(zero)
    this.rvel.copy(zero)
    this.state = State.Stationary
  }

  isRolling() {
    return (
      // 空中的球绝不算 Rolling（滚动是台面约束运动，空中无接触点）
      this.state !== State.Airborne &&
      this.rvel.lengthSq() !== 0 &&
      surfaceVelocityFull(this.vel, this.rvel).length() < Ball.slipEpsilon
    )
  }

  onTable() {
    return this.state !== State.Falling && this.state !== State.InPocket
  }

  /** v1.3.94：跳球在空中（不受台面摩擦/不参与台面碰撞判定） */
  isAirborne() {
    return this.state === State.Airborne
  }

  inMotion() {
    return (
      this.state === State.Rolling ||
      this.state === State.Sliding ||
      this.isFalling() ||
      // v1.3.94：必须纳入 Airborne！否则 Table.allStationary() 在球还在空中时
      // 返回 true → 本杆提前结算。
      this.state === State.Airborne
    )
  }

  isFalling() {
    return this.state === State.Falling
  }

  futurePosition(t: number) {
    this.futurePos.copy(this.pos).addScaledVector(this.vel, t)
    return this.futurePos
  }

  fround() {
    this.pos.x = Math.fround(this.pos.x)
    this.pos.y = Math.fround(this.pos.y)
    // v1.3.94：跳球引入竖直运动，z 必须一并量化，否则回放/网络同步漂移
    this.pos.z = Math.fround(this.pos.z)
    this.vel.x = Math.fround(this.vel.x)
    this.vel.y = Math.fround(this.vel.y)
    this.vel.z = Math.fround(this.vel.z)
    this.rvel.x = Math.fround(this.rvel.x)
    this.rvel.y = Math.fround(this.rvel.y)
    this.rvel.z = Math.fround(this.rvel.z)
  }

  serialise() {
    return {
      pos: this.pos.clone(),
      id: this.id,
    }
  }

  static fromSerialised(data: { pos: Vector3 }) {
    return Ball.updateFromSerialised(new Ball(vec(data.pos)), data)
  }

  static updateFromSerialised(b: Ball, data: { pos: Vector3; vel?: Vector3Like; rvel?: Vector3Like }) {
    b.pos.copy(data.pos)
    b.vel.copy(data?.vel ?? zero)
    b.rvel.copy(data?.rvel ?? zero)
    return b
  }
}
