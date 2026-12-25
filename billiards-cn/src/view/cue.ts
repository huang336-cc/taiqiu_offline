import { TableGeometry } from "../view/tablegeometry"
import { Table } from "../model/table"
import { upCross, unitAtAngle, norm, roundVec } from "../utils/three-utils"
import { atan2, sin } from "../utils/utils"
import { AimEvent } from "../events/aimevent"
import { AimInputs } from "./dom/aiminputs"
import { Ball, State } from "../model/ball"
import { cueStrike } from "../model/physics/physics"
import { CueMesh } from "./cuemesh"
import { AimLine } from "./aimline"
import type { View } from "./view"
import { Mesh, Vector3, Object3D, Vector3Like } from "three"
import { maxPower, offCenterLimit, R } from "../model/physics/constants"
import { cueIntersectsAnything } from "../utils/cueintersect"
import { id } from "../utils/dom"
import { Settings } from "../utils/settings"

export class Cue {
  mesh!: Object3D
  tiltMesh!: Object3D
  cueBody!: Object3D
  helperMesh!: Mesh
  /** 进球辅助线（两段：实线 + 虚线），纯 3D 场景内渲染 */
  aimLine!: AimLine
  /** 指向 View 的引用（实时换肤等需要访问场景的场合使用） */
  view?: View
  placerMesh!: Object3D
  shadowMesh!: Mesh
  t = 0
  hittingAnimation = false
  aimInputs!: AimInputs
  aim: AimEvent = new AimEvent()
  /** Analysis-mode-only limits (set by AnalysisPanel) clamping how far the
   * table view can push aim angle / elevation, matching what the analysis
   * panel itself displays as the "aim shift" / "elevation" tolerance window.
   * null outside analysis mode (no restriction). */
  aimLimits: {
    angleMin: number
    angleMax: number
    elevationMin: number
    elevationMax: number
  } | null = null

  length = TableGeometry.tableX * 1

  private hitStatsElement: HTMLElement | null = id("hitStats")
  private readonly tempVec = new Vector3()
  private readonly tempVec2 = new Vector3()
  private readonly tempVec3 = new Vector3()
  hitAnimationWeight: number = 0

  /**
   * v1.3.58：本杆送杆动画是否已经走完并把杆收起。
   * 由 retractAfterStroke() 置位，进入下一杆瞄准（aimMode）时复位。
   */
  private strokeRetracted = false

  /**
   * 击球动画曲线的终点时刻，与 hitAnimationCurve() 控制点的最大 t 保持一致。
   * t 达到该值时送杆到位，正是真实台球里「击完即收杆」的时机。
   */
  private static readonly STROKE_END_T = 3

  /**
   * 辅助线显示状态（item 1：仅在玩家调整瞄准时显示）。
   *
   * 分两类交互，缺一不可：
   * - 持续型（按住画布拖动、拖微调条/力度条）：用计数器，按下 +1 松开 -1。
   *   不能用「最后一次事件 + 超时」来判断，否则手指按住不动时事件流中断，
   *   辅助线会误判为已松手而闪烁。
   * - 瞬时型（点球自动对准、滚轮微调）：没有松手事件，给一个短暂的保留窗口，
   *   否则用户点完球根本来不及看见辅助线。
   */
  private aimHoldCount = 0
  private aimFlashUntil = 0
  /** 瞬时交互后辅助线保留的时长（毫秒） */
  private static readonly AIM_FLASH_MS = 1200

  /**
   * 逐帧重绘辅助线需要拿到牌桌，而 update(t) 拿不到，
   * 这里缓存最近一次 updateTargetLine 传进来的引用。
   */
  private lastTable: Table | null = null

  /**
   * 横向瞄准滑动条的基准角（滑块居中 = 初始正向瞄准方向）。
   * 进入瞄准状态时由 Aim 控制器写入。
   */
  aimBase = 0

  /**
   * 横向微调滑动条的角度半幅（弧度）。
   * v1.1.31：从 ±2° 收紧到 ±1°，比屏幕拖动瞄准的角分辨率更细微，
   * 专门用于「差一点点」时的极精细修正。
   * 滑块静止时永远居中（基准锁定为当前瞄准角），因此每次拖动的修正量都
   * 相对「当前方向」的 ±1°，松手即归中。
   */
  private static readonly AIM_FINE_HALF_RANGE = (1 * Math.PI) / 180

  constructor() {
    if (typeof document !== "undefined") {
      const cue = CueMesh.createCue(
        (R * 0.07) / 0.5,
        (R * 0.23) / 0.5,
        this.length
      )
      this.mesh = cue.mesh
      this.tiltMesh = cue.tiltMesh
      this.cueBody = cue.cueBody
      this.helperMesh = CueMesh.createHelper()
      this.aimLine = new AimLine()
      this.placerMesh = CueMesh.createPlacer()
      this.shadowMesh = CueMesh.createShadow(this.length)
    }
  }

  rotateAim(angle: number, table: Table) {
    if (!this.aimInputs || this.aimInputs.isDisabled()) {
      return
    }
    this.aim.angle = Math.fround(this.aim.angle + angle)
    if (this.aimLimits) {
      this.aim.angle = Math.min(
        this.aimLimits.angleMax,
        Math.max(this.aimLimits.angleMin, this.aim.angle)
      )
    }
    if (this.mesh) this.mesh.rotation.z = this.aim.angle
    if (this.helperMesh) this.helperMesh.rotation.z = this.aim.angle
    if (this.shadowMesh) this.shadowMesh.rotation.z = this.aim.angle
    this.aimInputs.showOverlap()
    this.aimInputs.updateAimAngleSlider?.()
    this.avoidCueTouchingOtherBall(table)
    this.updateTargetLine(table)
  }

  /**
   * 直接把瞄准角设到目标值（横向滑动条用）。
   * 复用 rotateAim，保证球杆网格、重叠指示、辅助线与限位逻辑全部一致。
   */
  setAimAngle(angle: number, table: Table) {
    this.rotateAim(angle - this.aim.angle, table)
  }

  /** 记录「初始正向瞄准」基准角，滑块居中即对应该角度 */
  setAimBase(angle: number) {
    this.aimBase = angle
  }

  /** 当前瞄准角相对基准的偏移，规整到 (-π, π]。
   *  ±π 这一对等价值有歧义：在边界上让符号与滑动条方向保持一致
   *  （滑块 +1 → +180°，滑块 -1 → -180°），避免「拖到右边却显示 -180°」。 */
  aimAngleOffset(): number {
    let d = this.aim.angle - this.aimBase
    while (d > Math.PI) d -= 2 * Math.PI
    while (d < -Math.PI) d += 2 * Math.PI
    // d 现在落在 [-π, π]，但滑动条的方向是「-π ↔ +π」，
    // 若滑动条希望 +1 对应 +π、-1 对应 -π，这里直接返回即可。
    return d
  }

  /**
   * 滑动条归一化位置 [-1, 1]：
   * 0 = 当前瞄准方向（滑块静止时永远居中，基准锁定为当前瞄准角），
   * 两端 = 当前方向 ±AIM_FINE_HALF_RANGE（普通对局 ±2°，仅微调）。
   * 分析模式则收窄到 aimLimits 给出的窗口。位置与角度线性一一对应。
   */
  aimSliderValue(): number {
    if (this.aimLimits) {
      const { angleMin, angleMax } = this.aimLimits
      const half = (angleMax - angleMin) / 2
      if (half < 1e-6) return 0
      const mid = (angleMin + angleMax) / 2
      return Math.max(-1, Math.min(1, (this.aim.angle - mid) / half))
    }
    return Math.max(
      -1,
      Math.min(1, this.aimAngleOffset() / Cue.AIM_FINE_HALF_RANGE)
    )
  }

  /** 滑动条位置 → 目标瞄准角（aimSliderValue 的逆运算，普通对局为微调窗口） */
  aimAngleFromSlider(value: number): number {
    const v = Math.max(-1, Math.min(1, value))
    if (this.aimLimits) {
      const { angleMin, angleMax } = this.aimLimits
      const half = (angleMax - angleMin) / 2
      const mid = (angleMin + angleMax) / 2
      return mid + v * half
    }
    return this.aimBase + v * Cue.AIM_FINE_HALF_RANGE
  }

  adjustPower(delta: number) {
    if (!this.aimInputs || this.aimInputs.isDisabled()) {
      return
    }
    this.aim.power = Math.fround(Math.min(maxPower, this.aim.power + delta))
    this.updateAimInput()
  }

  setPower(value: number) {
    if (!this.aimInputs || this.aimInputs.isDisabled()) {
      return
    }
    this.aim.power = Math.fround(value * maxPower)
    this.updateAimInput()
  }

  hit(ball: Ball) {
    const { angle, power, offset, elevation } = this.aim
    this.t = 0
    this.hittingAnimation = true
    this.strokeRetracted = false
    const strike = cueStrike(angle, power, offset, elevation)
    // v1.3.94（跳球）：抬杆产生竖直速度时进入 Airborne，平杆仍走 Sliding
    ball.state = strike.vel.z > Ball.airborneThreshold ? State.Airborne : State.Sliding
    ball.vel.copy(strike.vel)
    ball.rvel.copy(strike.rvel)
    // v2.0.19（高杆吸库）：记录本杆高杆意图，供撞库出口做吸库修正。
    // 仅白球 + 平杆 + 正向前旋有效；抬杆/侧塞/低杆一律 0，保持原行为。
    ball.followIntent =
      ball.isCue && elevation === 0 && offset.y > 0
        ? Math.min(1, offset.y / offCenterLimit)
        : 0
    if (this.hitStatsElement) {
      this.hitStatsElement.innerText =
        `Angle: ${angle.toFixed(2)} Power: ${power} ` +
        `Offset: ${offset.x.toFixed(2)}, ${offset.y.toFixed(2)} Elevation: ${elevation.toFixed(0)} ` +
        `Vel: ${ball.vel.length().toFixed(2)}m/s rVel: ${ball.rvel.length().toFixed(2)}rad/s`
    }
  }

  aimAtNext(cueball: Ball, ball: Ball|undefined) {
    if (!ball) {
      return
    }
    const lineTo = norm(this.tempVec.copy(ball.pos).sub(cueball.pos))
    this.aim.angle = atan2(lineTo.y, lineTo.x)
  }

  adjustSpin(delta: Vector3, table: Table) {
    if (!this.aimInputs || this.aimInputs.isDisabled()) {
      return
    }
    const newOffset = this.tempVec3.copy(this.aim.offset).add(delta)
    this.setSpin(newOffset, table)
  }

  setSpin(offset: Vector3, table: Table, avoid = true) {
    if (!this.aimInputs || this.aimInputs.isDisabled()) {
      return
    }
    if (offset.length() > offCenterLimit) {
      offset.normalize().multiplyScalar(offCenterLimit)
    }
    this.aim.offset.copy(roundVec(offset))
    if (avoid) this.avoidCueTouchingOtherBall(table)
    this.updateAimInput()
    // 高低杆 / 加塞打点变化时同步重绘辅助线
    this.updateTargetLine(table)
  }

  setElevation(value: number) {
    if (!this.aimInputs || this.aimInputs.isDisabled()) {
      return
    }
    let elevation = value
    if (this.aimLimits) {
      elevation = Math.min(
        this.aimLimits.elevationMax,
        Math.max(this.aimLimits.elevationMin, elevation)
      )
    }
    this.aim.elevation = elevation
    this.updateAimInput()
  }

  /**
   * 球杆尾部（瞄准反方向）会被别的球挡住时的处理。
   *
   * v2.3.9：**绝不再改 aim.offset**（用户设的高/低杆/加塞）。
   * 旧实现（v1.2.5 起）在相交时沿打点方向把 offset 朝球心收（每帧 −0.1）——
   * 玩家转动瞄准角时，杆尾扫过附近球，每帧都被判定相交并收缩打点，
   * 高杆很快被磨成 0（中杆）：用户实测「瞄准时高杆被无缘无故重置成中杆」。
   * 而且高杆时 offset.y>0 抬高球杆、收缩反而让交变更严重，循环注定把打点归零。
   *
   * 正确处理：打点是物理输入，必须原样保留；挡杆只是视觉问题 ——
   * 给球杆加一点**纯视觉**抬升角（不改 aim.elevation，不影响物理），
   * 让杆尾从邻球上方越过。
   */
  avoidCueTouchingOtherBall(table: Table) {
    this.avoidTilt = 0
    if (!this.intersectsAnything(table)) return
    const off = this.spinOffset(this.aim)
    // 逐档加大视觉仰角，取第一个不再与球相交的角度（封顶 0.6rad）
    for (let extra = 0.04; extra <= 0.6; extra += 0.04) {
      const theta = CueMesh.baseTilt + this.aim.elevation + extra
      if (!cueIntersectsAnything(table, this.aim, off, theta)) {
        this.avoidTilt = extra
        return
      }
    }
    this.avoidTilt = 0.6
  }

  /** 纯视觉的杆身避让抬升（不参与物理/预测） */
  private avoidTilt = 0

  /** v2.9.1：杆身实际视觉抬升角（含瞄高/瞄低与避让邻球），供相机避让重合使用 */
  get visualTilt(): number {
    return CueMesh.baseTilt + this.aim.elevation + this.avoidTilt
  }

  updateAimInput() {
    this.aimInputs?.updateVisualState(this.aim.offset.x, this.aim.offset.y)
    this.aimInputs?.updatePowerSlider(this.aim.power / maxPower)
    this.aimInputs?.updateTiltSlider?.(this.aim.elevation)
    this.aimInputs?.showOverlap()
    // 三处角度输入（滑动条 / 拖拽 / 微调按钮）共用同一份数据，此处统一回灌
    this.aimInputs?.updateAimAngleSlider?.()
  }

  private updateCueRotation() {
    if (this.mesh) this.mesh.rotation.z = this.aim.angle
    if (this.tiltMesh)
      this.tiltMesh.rotation.y =
        CueMesh.baseTilt + this.aim.elevation + this.avoidTilt
    if (this.helperMesh) this.helperMesh.rotation.z = this.aim.angle
    if (this.shadowMesh) this.shadowMesh.rotation.z = this.aim.angle
  }

  private applyHitAnimation(swing: number) {
    if (this.hittingAnimation) {
      this.hitAnimationWeight = 1
    } else {
      this.hitAnimationWeight *= 0.97
    }

    let curveVal = this.hitAnimationCurve(this.t)
    if (curveVal < 0) {
      const powerRatio = this.aim.power / maxPower
      const factor = 0.5 + 0.5 * powerRatio
      curveVal *= factor
    }
    const hitOffset = this.hitAnimationWeight * curveVal * 2 * R
    const strokeX = (1 - this.hitAnimationWeight) * swing - hitOffset
    const strokeZ = (0.15 + Math.min(this.t / 5, 0.25)) * hitOffset

    if (this.cueBody) {
      this.cueBody.position.set(
        -this.length / 2 - R * 1.1 + strokeX,
        this.aim.offset.x * R,
        Math.max(-0.5 * R, strokeZ + this.aim.offset.y * R)
      )
    }

    return strokeX
  }

  private updateCuePosition(pos: Vector3, strokeX: number) {
    if (this.mesh) {
      this.mesh.position.copy(pos)
      // v1.8.4：回放的观赏补偿 —— 把整根杆抬高一点，避免杆身与桌布共面被遮挡。
      if (this.visualLift) this.mesh.position.z += this.visualLift
    }

    // Project local strokeX through tilt onto the horizontal plane for shadow
    const unitToBall = unitAtAngle(this.aim.angle, this.tempVec)
    const sideVec = upCross(unitToBall).normalize()
    const elevation = this.tiltMesh ? (this.tiltMesh.rotation.y as number) : 0

    const localX = strokeX - R
    const localZ = this.cueBody ? this.cueBody.position.z : 0
    const projectedX =
      localX * Math.cos(elevation) + localZ * Math.sin(elevation)

    if (this.shadowMesh) {
      this.shadowMesh.position
        .copy(pos)
        .addScaledVector(sideVec, this.cueBody ? this.cueBody.position.y : 0)
        .addScaledVector(unitToBall, projectedX + R * Math.cos(elevation))
      this.shadowMesh.position.z = -R * 0.99
      this.shadowMesh.scale.x = Math.cos(elevation)
    }

    if (this.helperMesh) this.helperMesh.position.copy(pos)
    if (this.placerMesh) {
      this.placerMesh.position.copy(pos)
      this.placerMesh.rotation.z = this.t
    }
  }

  moveTo(pos: Vector3Like) {
    this.aim.pos.copy(pos)
    this.updateCueRotation()
    const swing =
      (sin(this.t * 1.5 + Math.PI / 2) - 1) *
      2 *
      R *
      (this.aim.power / maxPower)
    const strokeX = this.applyHitAnimation(swing)
    this.updateCuePosition(pos as Vector3, strokeX)
  }

  hitAnimationCurve(t: number) {
    const pts = [
      { t: 0, v: -2 },
      { t: 1, v: -1 },
      { t: 2, v: 1 },
      { t: 3, v: 2 },
    ]
    if (t <= pts[0].t) return pts[0].v
    if (t >= pts[pts.length - 1].t) return pts[pts.length - 1].v
    const i = pts.findIndex((p, idx) => t >= p.t && t <= pts[idx + 1]?.t)
    const p1 = pts[i],
      p2 = pts[i + 1]
    const p0 = pts[Math.max(0, i - 1)],
      p3 = pts[Math.min(pts.length - 1, i + 2)]
    const lt = (t - p1.t) / (p2.t - p1.t),
      lt2 = lt * lt,
      lt3 = lt2 * lt
    return (
      p0.v * (-0.5 * lt3 + lt2 - 0.5 * lt) +
      p1.v * (1.5 * lt3 - 2.5 * lt2 + 1) +
      p2.v * (-1.5 * lt3 + 2 * lt2 + 0.5 * lt) +
      p3.v * (0.5 * lt3 - 0.5 * lt2)
    )
  }

  update(t: number) {
    this.t += t
    // v1.3.58：送杆到底立刻收杆，见 retractAfterStroke()。
    if (
      this.hittingAnimation &&
      !this.strokeRetracted &&
      this.t >= Cue.STROKE_END_T
    ) {
      this.retractAfterStroke()
    }
    this.moveTo(this.aim.pos)
    this.refreshTargetLine()
  }

  /**
   * v1.3.58：击球（送杆）动画走完后把球杆收起来。
   *
   * 旧行为里球杆在整个「出杆 → 所有球静止」期间都保持可见，而且 strokeX 停在
   * 送杆末端的 -4R 处不再变化，等于把一根杆横在击球点上一动不动；母球早就跑
   * 远了，画面上却还杵着一根杆，既挡住观察球的走向，也不符合真实台球击完即
   * 收杆的动作。现在曲线跑完（t >= STROKE_END_T，送杆到位）就隐藏杆身与杆的
   * 投影，下一杆进入 Aim 时由 aimMode() 恢复。
   */
  private retractAfterStroke(): void {
    this.strokeRetracted = true
    if (this.mesh) this.mesh.visible = false
    if (this.shadowMesh) this.shadowMesh.visible = false
  }

  /** 持续型瞄准交互开始（按住画布拖动、按住滑条） */
  beginAimInteraction() {
    this.aimHoldCount++
  }

  /** 持续型瞄准交互结束 */
  endAimInteraction() {
    this.aimHoldCount = Math.max(0, this.aimHoldCount - 1)
  }

  /** 瞬时型瞄准交互（点球对准、滚轮），给一个短暂的可见窗口 */
  flashAimInteraction() {
    this.aimFlashUntil = performance.now() + Cue.AIM_FLASH_MS
  }

  /** 立即收起辅助线：击球、摆球、回放等离开瞄准的场合 */
  hideTargetLine() {
    this.aimHoldCount = 0
    this.aimFlashUntil = 0
    this.aimLine?.hide()
  }

  /** 玩家此刻是否正在调整瞄准 */
  private isAiming(): boolean {
    return this.aimHoldCount > 0 || performance.now() < this.aimFlashUntil
  }

  /**
   * 每帧刷新辅助线。
   *
   * 逐帧重算而不是「事件触发时重算」，是因为需求要求转动视角、改打点、
   * 摆球移动母球时线路都要实时跟上；每帧只涉及十几个球与 6 个袋口的
   * 向量运算，代价可以忽略，却省掉了到处补调用点的遗漏风险。
   */
  private refreshTargetLine() {
    if (!this.aimLine) return
    if (!this.isAiming()) {
      this.aimLine.hide()
      return
    }
    if (this.lastTable) {
      this.updateTargetLine(this.lastTable)
    }
  }

  placeBallMode() {
    if (this.mesh) this.mesh.visible = false
    if (this.shadowMesh) this.shadowMesh.visible = false
    if (this.placerMesh) this.placerMesh.visible = true
    this.aim.angle = 0
    this.strokeRetracted = false
  }

  /**
   * v1.8.4：给球杆做「远景观赏」的视觉补偿。
   *
   * 球杆是真实比例的（直径约 4mm、贴着桌面 3mm）。回放默认的全桌斜视下：
   *   · 4mm 直径在 393px 宽的竖屏上只有 0.6px —— 细到看不见；
   *   · 杆身与桌布几乎共面，低角度下会被台面遮住。
   * 两条叠起来就是用户报的「回放没有球杆」。
   *
   * lift：整体抬高（米，沿世界 z）。thick：杆身横向放大倍数。
   * 只作用于渲染，不影响任何物理与瞄准计算。
   */
  private visualLift = 0

  setVisualBoost(lift: number, thick: number) {
    this.visualLift = Math.max(0, lift)
    if (!this.cueBody) return
    /**
     * ⚠️ 缩放必须打在 **cueBody 这一层**，不能逐个 mesh 缩放。
     *
     * cueBody 的约定是「杆身沿局部 +Y、居中、杆头在 +Y」（createCue 里已经
     * 把程序化杆和 GLB 都摆成这个样子，外层再整体绕 Z 转 −90° 让杆身朝 +X）。
     * 所以 cueBody 局部坐标系里：Y = 杆长方向，X/Z = 横截面。
     *
     * 之前遍历每个 mesh 设 `scale.x/z`，对 GLB 是错的 —— 资源包里每个分段
     * 的几何沿**自己的 +X** 展开（靠父节点转 90° 才变成 +Y），横向放大等于
     * 沿杆长拉伸，实测把杆头推到离白球 0.7 米开外。改成缩放 cueBody：
     * 只影响横截面，杆头位置分毫不动（探针实测距白球 0.075m 不变）。
     */
    const t = Math.max(1, Math.min(6, thick))
    this.cueBody.scale.set(t, 1, t)
  }

  /**
   * v1.8.4：兼容旧调用点 —— 只调粗细、不改高度。
   */
  setVisualThickness(k: number) {
    this.setVisualBoost(this.visualLift, k)
  }

  /**
   * v1.8.4：只收起杆身与投影，不改瞄准状态。
   *
   * 回放播放中（球还在跑）需要把杆藏起来 —— 真实对局击完就收杆，
   * 一根杵在击球点不动的杆会挡住球路。与 aimMode() 成对使用。
   */
  hideCue() {
    if (this.mesh) this.mesh.visible = false
    if (this.shadowMesh) this.shadowMesh.visible = false
  }

  aimMode() {
    if (this.mesh) this.mesh.visible = true
    if (this.shadowMesh) this.shadowMesh.visible = true
    if (this.placerMesh) this.placerMesh.visible = false
    this.strokeRetracted = false
    // v1.23.30：进入瞄准时立即把杆与阴影归位到白球当前位置。
    // 上一杆的收杆可能停在送杆末端，若不在这一刻复位，阴影会残留一帧甚至更久
    // （球停那一帧已 hideCue，这里 moveTo 把两者一起摆回新白球旁）。
    this.moveTo(this.aim.pos)
    // v1.8.4：进入瞄准即终止上一杆的送杆动画。
    //
    // 回放里 seek 会调 table.hit() 重跑本杆，hit() 会置 hittingAnimation=true，
    // 此后每帧 update 累积 t，t≥STROKE_END_T 就自动收杆 —— 用户拖完进度条
    // 停在那里看局面时，球杆会在 1.5 秒后凭空消失。瞄准态本就不该带着
    // 送杆动画，这里一并复位。
    this.hittingAnimation = false
    this.hitAnimationWeight = 0
  }

  spinOffset(aim: AimEvent = this.aim) {
    return upCross(unitAtAngle(aim.angle, this.tempVec2))
      .multiplyScalar(aim.offset.x * R)
      .setZ(aim.offset.y * R)
  }

  intersectsAnything(table: Table, aim: AimEvent = this.aim) {
    return cueIntersectsAnything(table, aim, this.spinOffset(aim))
  }

  showHelper(b: boolean) {
    if (this.helperMesh) this.helperMesh.visible = b
  }

  /**
   * 进球辅助线（两段式）：
   *   ① 实线：母球球心 → 目标球碰撞接触点（并在撞击位置画幽灵球圆环）
   *   ② 虚线：碰撞接触点 → 球袋进球中心点
   *
   * 具体几何、截断（撞球 / 撞库 / 落袋）与 ribbon 网格构建都在 AimLine 里，
   * 这里只负责「该不该画」以及把当前瞄准状态喂进去。
   *
   * 触发时机：仅在玩家调整瞄准（按住拖动 / 拖滑条 / 点球后的短暂窗口）时显示，
   * 出杆瞬间由 hideTargetLine() 立刻收起。
   */
  updateTargetLine(table: Table) {
    this.lastTable = table
    if (!this.aimLine) return
    const settings = Settings.get()
    // 设置面板总开关，或长度档位拖到 0，都视为关闭本功能
    if (!settings.aimLine || settings.targetLineLength <= 0) {
      this.aimLine.hide()
      return
    }
    if (!this.isAiming()) {
      this.aimLine.hide()
      return
    }
    // 档位 0=关闭，1=短，2=中，3=最长（最长=白球→被击球→袋口，不截断）
    // 各档对应「无袋口可指时」虚线延伸的最大长度（米）；最长档用 Infinity 表示延伸到袋口。
    const TARGET_LINE_MAX: number[] = [0, 0.5, 1.4, Infinity]
    const maxLen = TARGET_LINE_MAX[settings.targetLineLength] ?? 0
    // v1.3.93：把当前打点（侧旋/高低杆）与抬杆角一并交给辅助线。
    //
    // 修的问题：用户反馈「击球辅助线存在概率出错」。根因是 update() 原先只吃
    // 一个 angle 参数，**完全不知道玩家加了塞、抬了杆**，于是：
    //   - 加侧旋后母球撞库的反弹角会被明显偏转，辅助线却按无旋的理想反射画
    //     → 「加了塞线就不准」，而且因为只在加塞时出问题，主观上像「概率性出错」；
    //   - 抬杆后水平初速被 cos(elevation) 削减，球实际走不到线画的位置。
    // 传入打点与抬杆后，AimLine 可对这两项做一阶修正（见 aimline.ts 的 update）。
    //
    // v1.4.1：再传当前出杆速度 —— 碰撞抛离（throw）的偏转角 μ 随力度变化
    // （低速满塞 3~5°、高速 1~2°），力度与实际击球是同一个值（cue.strike
    // 直接读 aim.power），辅助线据此重算目标球被撞后的真实初始方向，
    // 修「加塞/薄切瞄准时线指着袋口、球却偏出去」的瞄准线偏差。
    this.aimLine.update(
      table,
      this.aim.angle,
      maxLen,
      this.aim.offset,
      this.aim.elevation,
      this.aim.power
    )
  }

  /** 实时更换皮肤（item 1）：重设球杆各段材质颜色，并套用当前球杆主题 */
  applySkin(skinId: string) {
    CueMesh.applySkin(this.cueBody, skinId)
    CueMesh.applyCueTheme(this.cueBody, Settings.get().cueTheme, skinId)
  }

  /** 单独切换球杆主题（item 2），颜色按当前皮肤恢复 */
  applyCueTheme(themeId: string) {
    CueMesh.applyCueTheme(this.cueBody, themeId, Settings.get().skin)
  }

  toggleHelper() {
    if (this.helperMesh) this.showHelper(!this.helperMesh.visible)
  }
}
