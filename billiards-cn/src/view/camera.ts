import { PerspectiveCamera, MathUtils, Vector3 } from "three"
import { up, zero, unitAtAngle } from "../utils/three-utils"
import { AimEvent } from "../events/aimevent"
import { CameraTop } from "./cameratop"
import { R } from "../model/physics/constants"
import { Settings } from "../utils/settings"
import {
  AIM_CEIL_CLEARANCE,
  AIM_LOOK_LIFT,
  CEIL_CLEARANCE,
  FAR_DIST,
  FAR_DIST_MAX,
  FAR_DIST_NEAREST,
  FAR_FOV,
  FAR_PITCH,
  FAR_PITCH_MAX,
  FAR_PITCH_MIN,
  FAR_ROOM_MAX,
  FAR_ROOM_MIN,
  FAR_TARGET,
  FAR_YAW,
  FREE_PITCH_MAX,
  FREE_PITCH_MIN,
  REPLAY_FREE_DIST,
  REPLAY_FREE_PITCH,
  REPLAY_FREE_YAW,
  TOP_ZOOM_MAX,
  TOP_ZOOM_MIN,
  adaptiveFov as computeAdaptiveFov,
  clampCameraZ as clampCameraZToCeiling,
  clampFarDistance as clampFarDistanceToRange,
  clampFreeDistance,
  computeFarLookTarget,
  computeFarPosition,
  freeLookLift,
} from "./camera/math"
import { getRuleCameraPreset } from "./camera/presets"
import { findStepBackDistance } from "./camera/step-back"
import { TableGeometry } from "./tablegeometry"

/* v2.16.0：释放视角（自由观察）的参数范围 —— 可拉近到球台局部、可压低视角 */
const LOOK_PITCH_MIN = 0.14
const LOOK_PITCH_MAX = 1.45
const LOOK_DIST_MIN = R * 10
const LOOK_DIST_MAX = FAR_DIST_MAX

export class Camera {
  // v1.8.1：瞄准机位再拉远一档。用户反馈「画面几乎全是台呢、看不到球桌与房间」。
  // 距离 R*24→R*32、高度 R*9→R*12、注视抬升 R*6→R*8 —— 三者按比例放大，
  // 俯角 atan((h−lift)/d) 保持 ≈7.1° 不变，所以台呢占比不会上升（注释里
  // 实测过的「抬高就变俯视图」那个坑不会重现），但视锥在远处覆盖的面积
  // 变大，房间与球桌侧裙自然多进来。球在画面里的直径从 62px 降到 47px
  // （1280×720），仍在可瞄范围。
  // v2.0.20：默认机位温和拉远一档（距离 R*32→R*37、高度 R*12→R*13）。
  // 用户反馈球桌下缘被底部操作栏/比分栏遮挡，期望整桌无遮挡。距离与高度按
  // ≈1.16 比例同步放大，俯角 atan((h−lift)/d) 基本不变（台呢占比不上升），
  // 视锥在远处覆盖面积变大 → 整桌连同四周留白一起收进画面，球桌不再贴底栏。
  static defaultHeight = R * 13
  static defaultDistance = R * 37
  static defaultFovOffset = 0

  // 横屏横向 FOV 上限（度）。超过该宽高比时收窄纵向 FOV，使横向 FOV 回到此值，
  // 球台在超宽屏（如 20:9 手机 2400×1080）上铺满宽度，避免两侧深色留白（黑边）。
  // 约对应 16:9 屏幕在纵向 40° 时的横向 FOV，更宽屏幕的取景与 16:9 一致。
  // v1.22.0：改为可变——斯诺克真实 12 尺台需要更宽的横向 FOV 上限
  static maxHorizontalFovDeg = 60

  static configureForRule(ruleType: string) {
    const preset = getRuleCameraPreset(ruleType)
    Camera.defaultHeight = preset.defaultHeight
    Camera.defaultDistance = preset.defaultDistance
    Camera.defaultFovOffset = preset.defaultFovOffset
    Camera.maxHorizontalFovDeg = preset.maxHorizontalFovDeg
    CameraTop.zoomFactor = preset.topZoomFactor
    CameraTop.lookAtLiftY = preset.topLookAtLiftY
  }

  constructor(aspectRatio: number | undefined) {
    this.camera = new PerspectiveCamera(45, aspectRatio, R, R * 1000)
  }

  camera: PerspectiveCamera
  mode = this.topView
  private mainMode = this.aimView
  private height = Camera.defaultHeight
  isZoomedOut = false
  /**
   * v1.8.4：用户是否手动选过视角。
   *
   * 病根（局域网「对手回合无法切换视角」）：每次进入 WatchAim / Aim 都会
   * `suggestMode(...)`。用户把视角切到「瞄准」后 mainMode 变成 aimView，
   * 下一杆 WatchAim 构造里的 suggestMode(topView) 恰好命中
   * `mainMode === aimView` 分支，于是又被打回俯视 —— 用户点一下被夺走一次，
   * 表现为「对手回合切不了视角」（其实切了，只是下一帧就被改回去）。
   *
   * 现在手动切换会置位，suggestMode 不再覆盖；系统强制场景（回放 / 结算 /
   * 观战）走 forceMode，会清掉这个标记。
   */
  private userPinned = false

  /**
   * v1.8.12：回放模式标志。
   * 回放的默认 farView 在室内会触发 lookLift（v1.8.10 为「看茶室牌匾」加的
   * 注视点抬升），拉远时把球桌压到画面下缘、上方一大片房间 —— 用户报
   * 「回放根本无法调整到正确观看视角」。回放的目的是看球，注视点必须锁在
   * 球桌，故回放时把 farView / 自由视角的 lookLift 一并置零。
   * 由 Replay 进入时 setReplayMode(true)、退出时 setReplayMode(false) 维护。
   */
  private replayMode = false

  setReplayMode(on: boolean) {
    this.replayMode = on
    if (on) this.dropLookView()
  }

  private readonly target = new Vector3()
  private readonly lookTarget = new Vector3()
  private readonly tempVec = new Vector3()
  private readonly tempVec2 = new Vector3()

  private distance = Camera.defaultDistance
  private fovOffset = Camera.defaultFovOffset
  savedDistance?: number

  elapsed!: number
  private t = 0

  /** v1.8.2：记录上一帧的机位，用于检测「刚切进全桌机位」这一瞬间。 */
  private prevMode: any = this.mode
  /** v1.8.2：刚切进全桌机位时直接跳位，不做插值（防过渡帧穿天花板）。 */
  private farSnap = false

  update(elapsed: number, aim: AimEvent) {
    this.elapsed = elapsed
    this.t += elapsed
    if (this.mode === this.farView && this.prevMode !== this.farView) {
      this.farSnap = true
    }
    this.prevMode = this.mode
    this.mode(aim)
  }

  orbitView(_: AimEvent) {
    this.camera.fov = this.adaptiveFov(45)
    const orbitR = R * 70
    const orbitH = R * 33
    this.target.set(
      Math.sin(this.t / 5) * orbitR,
      Math.cos(this.t / 5) * orbitR,
      orbitH + Math.sin(this.t / 19) * orbitH * 0.25
    )
    this.camera.position.lerp(this.target, 0.004)
    this.camera.up = up
    this.camera.lookAt(zero)
  }

  spectatorView(aim: AimEvent) {
    const h = 25 * R
    const pf = this.camera.aspect < 0.8 ? 3 : 1
    this.camera.fov = this.adaptiveFov(40)
    if (h < 10 * R) {
      const factor = 100 * (10 * R - h)
      this.camera.fov -= factor * pf
    }
    this.target
      .copy(aim.pos)
      .addScaledVector(
        unitAtAngle(aim.angle, this.tempVec),
        -(this.distance + R * 12)
      )
    this.camera.position.lerp(this.target, 0.1)
    this.camera.position.z = h
    this.camera.up = up
    this.lookTarget.lerp(
      this.tempVec2
        .copy(aim.pos)
        .addScaledVector(unitAtAngle(aim.angle, this.tempVec), R * 10),
      0.03
    )
    this.camera.lookAt(this.lookTarget)
  }

  topView(_: AimEvent) {
    this.camera.fov = CameraTop.fov
    const target = CameraTop.viewPoint(
      this.camera.aspect,
      this.camera.fov,
      this.tempVec
    )
    /**
     * v2.18.10：远距离切入俯视时平滑推回（约 0.5s），不再 2 帧硬跳。
     * 电脑回合开始 / 连续击球换回合时，3/4 运镜机位与俯视机位相距数米，
     * 旧 topView 的 0.9 逐帧 lerp 等价于瞬间硬切，观感就是「视角切换卡顿」。
     * 近距离（俯视内缩放/微调）仍走原来的 0.9 快速跟手。
     */
    const far = this.camera.position.distanceToSquared(target) > (R * 10) * (R * 10)
    if (far) {
      const dt = Math.min(0.1, Math.max(0.001, this.elapsed || 0.016))
      this.camera.position.lerp(target, 1 - Math.exp(-dt * 6))
    } else {
      this.camera.position.lerp(target, 0.9)
    }
    this.camera.up = up
    // v2.0.25：注视点随 viewPoint 的 +y 抬升同步上移，保持视线垂直向下，
    // 球桌整体在画面里下移（而非倾斜）。liftY=0 时与旧版 lookAt(zero) 逐位相同。
    this.camera.lookAt(0, CameraTop.lookAtLiftY, 0)
  }

  /**
   * v1.10.1：切俯视时直接跳位（不走 topView 的 0.9 lerp）。
   * 回放从贴台自由机位切俯视跨度极大，软件渲染低帧率下 lerp 要好几秒才收敛，
   * 中途一直是"球桌竖着被裁切、能看到桌腿侧面"的错误构图。直接 copy 目标位
   * 一步到位，跟 farView 的 farSnap 同理。
   */
  snapTopView() {
    this.dropLookView()
    this.camera.fov = CameraTop.fov
    CameraTop.viewPoint(this.camera.aspect, this.camera.fov, this.tempVec)
    this.camera.position.copy(this.tempVec)
    this.camera.up = up
    // v2.0.25：与 topView 同步的注视点上移，保证切俯视瞬间构图一致。
    this.camera.lookAt(0, CameraTop.lookAtLiftY, 0)
    this.mode = this.topView
    this.mainMode = this.topView
  }

  // 全桌机位（farView）的默认参数 / 安全盒 / 集球盘锚点见 ./camera/math.ts；
  // 这里保留两个公开静态字段，避免外部读取时找不到。
  static readonly FAR_DIST_NEAREST = FAR_DIST_NEAREST
  static readonly FAR_DIST_MAX = FAR_DIST_MAX

  /**
   * v1.8.9：相机允许的最高 z —— 必须低于当前场景真实天花板，否则会穿顶白屏。
   *
   * 病史：上面 FAR_ROOM_MAX.z=2.45 是按**旧** `pool_room.glb` 天花板(z≈2.6)
   * 定的。v1.8.8 合入的新场景 `pool_scene_room.glb` / `pool_scene_tea.glb`
   * 天花板底只有 z≈2.30~2.32（Crown 装饰更低到 2.16），于是拖动全桌机位
   * 抬高 pitch(>0.75) 时相机 z 被夹到 2.45 —— 已经钻进/穿过天花板板层，
   * 从上方俯拍，米白色天花板挡在相机与球桌之间 = 整片白屏（用户报「挪动
   * 视角遮挡摄像机白屏」）。回放自由视角更严重：原本无任何净空约束，z 可
   * 达 3.09，必然穿顶。
   *
   * 修法：顶棚高度由 View.applyScene 按当前场景注入（室内=天花板底−余量，
   * 户外=保持原 FAR_ROOM_MAX.z 的宽限值）。farPosition 与 replayFreeView
   * 都把相机 z 夹到 `min(净空上界, ceilingZ − 余量)` 之内。
   * 默认取 FAR_ROOM_MAX.z（未注入场景仍按老行为）。
   */
  /**
   * null = 无天花板场景，保持原有 z 行为；
   * 数字 = 当前室内场景天花板底高度，相机必须待在其下方。
   */
  private ceilingZ: number | null = null
  /**
   * v1.15.1：是否封闭室内场景。用于决定是否给回放自由视角施加水平防穿墙约束。
   * 户外场景是开阔地形，回放相机绕原点拉远时原本无水平限制，不能被误夹；
   * cell/seed 虽 ceilingZ=null（顶棚很高不约束 z），但仍是封闭房间，需要防穿墙。
   * 由 View.applyScene 按场景注入。
   */
  private indoorRoom = false
  /** 由 View.applyScene 注入当前场景的顶棚高度；传 null 表示不限制。 */
  setCeilingZ(z: number | null) {
    this.ceilingZ = z
  }

  /** 由 View.applyScene 注入当前场景是否封闭室内（回放自由视角防穿墙用）。 */
  setIndoorRoom(on: boolean) {
    this.indoorRoom = on
  }

  /** 把任意 z 夹到当前场景天花板下方。clearance 默认用于 far/回放视角；瞄准视角传更大值。 */
  private clampCameraZ(z: number, clearance = CEIL_CLEARANCE): number {
    return clampCameraZToCeiling(this.ceilingZ, z, clearance)
  }

  farCam = {
    yaw: FAR_YAW,
    pitch: FAR_PITCH,
    dist: FAR_DIST,
    target: FAR_TARGET.clone(),
  }
  private readonly farPos = new Vector3()

  /* ---------- v2.14.0：沉浸模式击球运镜机位 ---------- */
  /**
   * 击球瞬间切到的 3/4 俯视机位：绕球台缓慢横移（yaw 以 0.16rad/s 正弦摆动），
   * 复用全桌机位的安全盒求交（computeFarPosition）保证不穿墙、不穿顶。
   */
  private readonly shotCam = {
    yaw: -0.92,
    pitch: 0.62,
    dist: R * 160,
    target: FAR_TARGET.clone(),
  }
  private readonly shotPos = new Vector3()
  /** v2.16.0 P1：击球运镜跟随球群 —— 球群中心与散布（0~1），由 View 每帧喂入 */
  shotFocus = new Vector3(0, 0, 0)
  shotSpread = 0
  private readonly shotFocusSmooth = new Vector3(0, 0, 0)

  /** 全桌机位：绕固定注视点的球面相机（计算见 ./camera/math.ts）。 */
  private farPosition(out: Vector3): Vector3 {
    return computeFarPosition(out, this.farCam, this.ceilingZ)
  }

  /** 单指 / 鼠标拖动：向右拖场景右转、向下拖压低机位（与主流轨道相机一致）。 */
  orbitFarBy(dx: number, dy: number) {
    this.farCam.yaw -= dx * 0.005
    this.farCam.pitch = Math.max(
      FAR_PITCH_MIN,
      Math.min(FAR_PITCH_MAX, this.farCam.pitch - dy * 0.005)
    )
  }

  /** 双指捏合 / 滚轮：factor > 1 拉远、< 1 拉近。 */
  zoomFarBy(factor: number) {
    this.farCam.dist = this.clampFarDistance(this.farCam.dist * factor)
  }

  /** v1.23.31：滑杆 / 手势共用的距离夹限与区间读取。 */
  private clampFarDistance(dist: number): number {
    return clampFarDistanceToRange(dist)
  }

  farDistanceRange(): { min: number; max: number } {
    return { min: Camera.FAR_DIST_NEAREST, max: Camera.FAR_DIST_MAX }
  }

  getFarDistance(): number {
    return this.farCam.dist
  }

  /** 供长按滑杆直接设定距离；越界自动夹到 [最短, 最远]。 */
  setFarDistance(dist: number) {
    this.farCam.dist = this.clampFarDistance(dist)
  }

  topDistanceRange(): { min: number; max: number } {
    return { min: TOP_ZOOM_MIN, max: TOP_ZOOM_MAX }
  }

  getTopDistance(): number {
    return CameraTop.zoomFactor
  }

  setTopDistance(v: number) {
    CameraTop.zoomFactor = Math.max(TOP_ZOOM_MIN, Math.min(TOP_ZOOM_MAX, v))
  }

  farView(_: AimEvent) {
    // 自适应 FOV 在 16:9 上把 44° 收窄到约 32.7°（横向上限 60°）。
    this.camera.fov = this.adaptiveFov(FAR_FOV)
    this.farPosition(this.farPos)
    /**
     * 从别的视角切进来时**直接跳位**：topView 在 z=5.36（房顶上方）、
     * aimView 在 z=0.39，大跨度插值在低帧率设备（软件渲染）上要好几秒收敛，
     * 中途相机会穿过天花板 —— 实测截到过整片白的过渡帧。
     * 手势改动 farCam 时走 lerp(0.45)，既有跟手感又不会留下插值残影。
     */
    if (this.farSnap) {
      this.camera.position.copy(this.farPos)
      this.farSnap = false
    } else {
      this.camera.position.lerp(this.farPos, 0.45)
    }
    this.camera.up = up
    // v1.8.10 / v1.15.2：注视点抬升 + 集球盘锚点计算见 ./camera/math.ts
    computeFarLookTarget(
      this.lookTarget,
      this.farCam,
      this.farPos,
      this.replayMode,
      this.ceilingZ
    )
    this.camera.lookAt(this.lookTarget)
  }

  /* ---------- v2.16.0：释放视角（自由观察：旋转 / 平移 / 缩放） ---------- */
  /**
   * 自由观察机位参数（与 farCam / freeCam 完全隔离）。
   * 与 farView 的区别：目标点 target 可被平移（双指拖动 / Shift 拖动），
   * 距离既可拉远也可拉近到球台局部，lookAt 始终直视 target（不做牌匾抬升 /
   * 集球盘锚点插值），专门用于「释放视角观察台面」。
   */
  lookCam = {
    yaw: -0.92,
    pitch: 0.62,
    dist: R * 44,
    target: new Vector3(0, 0, 0),
  }
  private readonly lookPos = new Vector3()
  /** 进入释放视角前的机位，退出时原样返回 */
  private lookPrevMode: any = null
  /** 释放视角开关变化回调（供右上按钮同步高亮态） */
  onLookViewChange?: (on: boolean) => void

  isLookView(): boolean {
    return this.mode === this.lookView
  }

  /** 自由观察：单指拖动旋转（与 farView 同一方向约定） */
  orbitLookBy(dx: number, dy: number) {
    this.lookCam.yaw -= dx * 0.005
    this.lookCam.pitch = Math.max(
      LOOK_PITCH_MIN,
      Math.min(LOOK_PITCH_MAX, this.lookCam.pitch - dy * 0.005)
    )
  }

  /** 自由观察：缩放（factor > 1 拉远、< 1 拉近） */
  zoomLookBy(factor: number) {
    this.lookCam.dist = Math.max(
      LOOK_DIST_MIN,
      Math.min(LOOK_DIST_MAX, this.lookCam.dist * factor)
    )
  }

  /**
   * 自由观察：平移观察目标（双指拖动 / Shift 或右键拖动）。
   * 屏幕右拖 → 目标左移（画面内容跟着手指右移，与地图拖动一致）；
   * 屏幕下拖 → 目标前移（画面内容下移）。目标限制在球台周边范围内。
   */
  panLookBy(dx: number, dy: number) {
    const k = Math.max(R * 0.6, this.lookCam.dist * 0.0016)
    const yaw = this.lookCam.yaw
    // 屏幕右方向与视线水平前方向（相机在 target 的球面方向上）
    const rx = -Math.sin(yaw)
    const ry = Math.cos(yaw)
    const fx = -Math.cos(yaw)
    const fy = -Math.sin(yaw)
    const t = this.lookCam.target
    t.x += (-dx * rx + dy * fx) * k
    t.y += (-dx * ry + dy * fy) * k
    this.clampLookTarget(t)
  }

  private clampLookTarget(t: Vector3): Vector3 {
    const mx = TableGeometry.tableX + R * 4
    const my = TableGeometry.tableY + R * 4
    t.x = Math.max(-mx, Math.min(mx, t.x))
    t.y = Math.max(-my, Math.min(my, t.y))
    t.z = Math.max(0, Math.min(R * 6, t.z))
    return t
  }

  lookView(_: AimEvent) {
    this.camera.fov = this.adaptiveFov(FAR_FOV)
    computeFarPosition(this.lookPos, this.lookCam, this.ceilingZ)
    const dt = Math.min(0.1, Math.max(0.001, this.elapsed || 0.016))
    this.camera.position.lerp(this.lookPos, 1 - Math.exp(-dt * 16))
    this.camera.up = up
    this.camera.lookAt(this.lookCam.target)
  }

  /** 进入释放视角：从当前画面无缝接管（当前注视点 → target，当前相机 → 球坐标） */
  enterLookView(): boolean {
    if (this.replayMode || this.mode === this.lookView) return false
    this.lookPrevMode = this.mode
    this.userPinned = true
    this.isZoomedOut = false
    const p = this.camera.position
    const t = this.lookCam.target.copy(this.lookTarget)
    t.z = Math.max(0, Math.min(R * 6, t.z))
    this.clampLookTarget(t)
    let dx = p.x - t.x
    let dy = p.y - t.y
    let dz = p.z - t.z
    let dist = Math.hypot(dx, dy, dz)
    if (dist < 1e-6) {
      dist = R * 44
      dx = 0
      dy = -dist
      dz = 0
    }
    const yaw = Math.atan2(dy, dx)
    const pitch = Math.max(
      LOOK_PITCH_MIN,
      Math.min(LOOK_PITCH_MAX, Math.asin(Math.max(-1, Math.min(1, dz / dist))))
    )
    /**
     * v2.19.1：进入释放视角的「智能机位」。
     *
     * 旧实现原样接管当前机位，瞄准视角下距离很近，进去只能看球台一角，
     * 用户反馈「默认视角要拉远一点，更好看到全局」。
     *
     * 判据（方案C·智能判断）：当前机位距离 ≥ FAR_DIST*0.95（全桌机位已标定
     * 「刚好框住整张球桌」的距离）且俯角足够（低角度贴台看不全）时，
     * 认为「已能看全台」→ 只在当前机位上后退一档（距离 ×1.45），角度保留；
     * 否则直接跳「全局预设机位」（3/4 俯视、注视台面中心、FAR_DIST 距离）。
     */
    const globalReady = dist >= FAR_DIST * 0.95 && pitch >= FAR_PITCH * 0.75
    if (globalReady) {
      this.lookCam.dist = Math.max(
        LOOK_DIST_MIN,
        Math.min(LOOK_DIST_MAX, dist * 1.45)
      )
      this.lookCam.yaw = yaw
      this.lookCam.pitch = pitch
    } else {
      this.lookCam.dist = Math.max(
        LOOK_DIST_MIN,
        Math.min(LOOK_DIST_MAX, FAR_DIST)
      )
      this.lookCam.yaw = FAR_YAW
      this.lookCam.pitch = FAR_PITCH
      // 注视点抬到台面中心：全局机位必须以整桌为中心，不能停留在白球附近
      this.lookCam.target.set(0, 0, 0)
    }
    this.mode = this.lookView
    this.mainMode = this.lookView
    this.onLookViewChange?.(true)
    return true
  }

  /** 退出释放视角：回到进入前的机位；强制机位切换也会静默走这里清状态 */
  exitLookView(): void {
    if (this.mode !== this.lookView) return
    const back =
      this.lookPrevMode && this.lookPrevMode !== this.lookView
        ? this.lookPrevMode
        : this.aimView
    this.lookPrevMode = null
    this.mode = back
    this.mainMode = back
    this.userPinned = false
    this.isZoomedOut = false
    this.onLookViewChange?.(false)
  }

  /** 释放视角按钮：进入 / 退出，返回当前是否处于观察模式 */
  toggleLookView(): boolean {
    if (this.mode === this.lookView) {
      this.exitLookView()
      return false
    }
    return this.enterLookView()
  }

  /** 系统强制切机位前清掉观察态（不恢复旧机位，让新机位生效） */
  private dropLookView(): void {
    if (this.mode !== this.lookView) return
    this.lookPrevMode = null
    this.onLookViewChange?.(false)
  }

  /**
   * v1.3.60：以指定中心点为俯视视线锚点的「聚焦俯视」。
   * 与 topView 不同：相机不放在「(0, -εR, dist)」看原点，而是抬到
   * `center.x, center.y, center.z + dist(radius)` 看 center。
   * 半径 radius 决定相机高度，保证整个 focus 包围圆始终在画面里。
   * v1.5.4（#70）：原配套的 frameCameraForShot 俯视分支已随回放跟随视角移除，
   * 本方法暂留作通用聚焦俯视工具（当前无调用方）。
   */
  topViewAtCenter(center: Vector3, radius: number) {
    this.camera.fov = CameraTop.fov
    const fovRad = (this.camera.fov * Math.PI) / 180
    const tanHalf = Math.tan(fovRad / 2)
    const aspect = Math.max(0.6, this.camera.aspect)
    // 竖直俯视时，纵向半视野 = dist·tan(fov/2)，横向半视野 = 上式 × aspect。
    // 要装下半径 radius 的外接圆，取两者中更紧的那个（宽屏看纵向，竖屏看横向）。
    const distV = radius / tanHalf
    const distH = radius / (tanHalf * aspect)
    // 15% 边距，避免球贴着画面边缘
    const finalDist = Math.max(distV, distH) * 1.15
    const cx = center.x ?? 0
    const cy = center.y ?? 0
    // v1.3.60：这个 -0.01·R 的横向偏移是**必须的**，不是随手写的微调。
    // up 是 (0,0,1)（Z 轴朝上），而俯视的视线方向恰好也是 (0,0,±1)——两者严格
    // 平行会让 lookAt 构造正交基时的叉乘为零，相机朝向退化成未定义（画面乱转
    // 或直接黑屏）。原版 CameraTop.viewPoint 同样靠一个 -0.01·R 的偏移躲开这个
    // 奇异点，这里照抄同样的手法。
    this.camera.position.set(cx, cy - 0.01 * R, finalDist)
    this.camera.up = up
    this.camera.lookAt(cx, cy, 0)
  }

  aimView(aim: AimEvent, fraction = 0.08) {
    const h = this.height
    const pf = this.camera.aspect < 0.8 ? 3 : 1
    // v1.2.33：瞄准视角放宽横向 FOV 上限到 80°。
    // 原 60° 在 iPhone 横屏/超宽屏（可视高度被底部工具栏压缩）下会过度收窄
    // 纵向 FOV，导致白球前方的被击球被切出画面上方。80° 在保留 16:9 观感
    // 的同时，给超宽屏留出足够纵向视野。
    this.camera.fov = this.adaptiveFov(40, 80)
    if (h < 10 * R) {
      const factor = 100 * (10 * R - h)
      this.camera.fov -= factor * pf
    }
    this.target
      .copy(aim.pos)
      .addScaledVector(unitAtAngle(aim.angle, this.tempVec), -this.distance)
    this.camera.position.lerp(this.target, fraction)
    // v1.8.11：主视角防穿顶白屏（「挪动视角遮挡摄像机白屏」的真正根因）。
    // 旧代码直接 z=h，用户上下拖把相机升到 z∈[1.90,2.80] 时会钻进茶室横梁
    // (1.93)/天花板板层(2.30)，而顶棚隐藏阈值是 2.80、此时仍渲染 → 米色白屏。
    // 夹到天花板下方 0.5（room 1.82 / tea 1.80，均在横梁下方）；户外不约束。
    this.camera.position.z = this.clampCameraZ(h, AIM_CEIL_CLEARANCE)
    this.camera.up = up
    /**
     * v1.3.86：注视点抬升从 `R*2` 提到 `AIM_LOOK_LIFT`（= R*6）。
     *
     * 旧注释（v1.1.42）说「抬到 +2R 让相机略抬头，更多地看正前方」——
     * 意图是对的，但抬升量太小，视线仍然近乎贴着台呢平推，画面被台呢铺满。
     * 详见 `AIM_LOOK_LIFT` 的完整推导与实测数据。
     */
    this.lookTarget.copy(aim.pos).addScaledVector(up, AIM_LOOK_LIFT)
    this.camera.lookAt(this.lookTarget)
  }

  /**
   * v2.9.1：相机与球杆重合避让。
   *
   * 用户实录（2026-12-26 录屏）：某些角度下把视角压低/转到杆尾附近，
   * 相机水平位置落在杆身范围内（默认 distance=R*37 < 杆长≈R*44），
   * 且高度接近杆尾抬升高度（baseTilt=0.17rad → 杆尾 z≈0.25m），
   * 于是相机直接「钻进」球杆，杆尾在近裁剪面被放大到撑满整个画面。
   *
   * 判据与修法：把球杆杆尖→杆尾近似为抬升角 cueTilt 的线段，若相机
   * 水平投影落在杆轴附近（侧向 <3.2R、沿杆 s∈[-R, L+6R]）且高度低于
   * 杆身对应高度 +4.2R，就把相机抬到安全高度并重新 lookAt 注视点。
   * 默认瞄准机位（z=R*13）不受影响；只在真正会重合的角度生效。
   */
  avoidCueOverlap(aim: AimEvent, cueLength: number, cueTilt: number): boolean {
    const cam = this.camera.position
    const dir = unitAtAngle(aim.angle, this.tempVec)
    const dx = cam.x - aim.pos.x
    const dy = cam.y - aim.pos.y
    // 沿杆轴朝杆尾方向为正
    const s = -(dx * dir.x + dy * dir.y)
    const lateral = Math.abs(dx * -dir.y + dy * dir.x)
    const L = cueLength + R * 1.1
    if (s < -R || s > L + R * 6 || lateral > R * 3.2) return false
    const sc = Math.max(0, Math.min(L, s))
    const cueZ = (sc + R) * Math.sin(Math.max(0, cueTilt)) + R * 0.12
    const minZ = cueZ + R * 4.2
    if (cam.z >= minZ) return false
    const ceiling =
      this.ceilingZ === null ? Infinity : this.ceilingZ - AIM_CEIL_CLEARANCE
    cam.z = Math.min(minZ, ceiling)
    this.camera.lookAt(this.lookTarget)
    return true
  }

  adjustHeight(delta: number) {
    delta = this.height < 10 * R ? delta / 8 : delta
    this.height = MathUtils.clamp(this.height + delta, R * 6, R * 120)
    if (this.height > R * 110) {
      this.suggestMode(this.topView)
    }
    if (this.height < R * 105) {
      this.suggestMode(this.aimView)
    }
  }

  adjustFov(delta: number) {
    this.fovOffset = MathUtils.clamp(this.fovOffset + delta, -30, 60)
  }

  // 依据宽高比自适应纵向 FOV：竖屏（aspect<0.8）保持 60°；横屏在横向 FOV 超过
  // maxHorizontalFovDeg 时收窄纵向 FOV，使横向 FOV 回到上限，球台在超宽屏铺满宽度。
  // v1.2.33：新增可选 maxH 参数，供 aimView 等需要更宽纵向视野的模式单独调用。
  private adaptiveFov(baseLandscapeFov: number, maxH?: number): number {
    return computeAdaptiveFov(
      this.camera.aspect,
      this.fovOffset,
      Camera.maxHorizontalFovDeg,
      baseLandscapeFov,
      maxH
    )
  }

  adjustDistance(delta: number) {
    delta = this.distance < 10 * R ? delta / 8 : delta
    this.distance = MathUtils.clamp(this.distance + delta, R * 2, R * 100)
  }

  restoreSavedDistance() {
    if (this.savedDistance !== undefined) {
      this.distance = this.savedDistance
      this.savedDistance = undefined
    }
  }

  stepBackToFitAllBalls(balls: any[], aim: AimEvent) {
    const foundDistance = findStepBackDistance(
      this.camera,
      balls,
      aim,
      this.height,
      this.distance,
      this.fovOffset,
      Camera.maxHorizontalFovDeg,
      this.tempVec,
      this.tempVec2
    )

    if (foundDistance !== this.distance) {
      if (this.savedDistance === undefined) {
        this.savedDistance = this.distance
      }
      this.distance = foundDistance
    }
  }

  suggestMode(mode: {
    (_: AimEvent): void
    (aim: AimEvent, fraction?: number): void
    (aim: AimEvent, fraction?: number): void
    (_: AimEvent): void
    (aim: AimEvent, fraction?: number): void
    (_: AimEvent): void
    (aim: AimEvent, fraction?: number): void
    (_: AimEvent): void
    (_: AimEvent): void
    (_: AimEvent): void
    (aim: AimEvent): void
    (_: AimEvent): void
    (_: AimEvent): void
  }) {
    // v1.8.4：用户手动选过视角就不再自动改写，否则「切了又被拉回」。
    if (this.userPinned) {
      return
    }
    // v2.16.0：释放视角是一次临时观察，回合推进时不驱动相机（等用户退出/强制才走）
    if (this.mode === this.lookView) {
      return
    }
    if (mode !== this.aimView) {
      this.restoreSavedDistance()
    }
    if (this.mainMode === this.aimView) {
      this.mode = mode
      this.isZoomedOut = false
      this.updateCameraButtonClass(mode === this.topView ? "topview" : "aim")
    }
    if (
      this.mainMode === this.spectatorView &&
      (mode === this.topView || mode === this.spectatorView)
    ) {
      this.mode = mode
      this.isZoomedOut = false
      this.updateCameraButtonClass(mode === this.topView ? "topview" : "aim")
    }
  }

  forceMode(mode: {
    (_: AimEvent): void
    (aim: AimEvent, fraction?: number): void
    (_: AimEvent): void
    (_: AimEvent): void
    (aim: AimEvent, fraction?: number): void
    (_: AimEvent): void
    (aim: AimEvent, fraction?: number): void
    (_: AimEvent): void
    (aim: AimEvent, fraction?: number): void
    (aim: AimEvent, fraction?: number): void
    (_: AimEvent): void
    (aim: AimEvent, fraction?: number): void
    (_: AimEvent): void
  }) {
    // v1.8.4：系统强制场景（回放 / 结算 / 观战全景）重置用户选择，
    // 否则回到对局后玩家的旧选择会一直压住自动机位。
    // v2.16.0：正在自由观察时被系统切机位（回合推进 / 回放 / 结算），静默退出观察。
    this.dropLookView()
    this.userPinned = false
    if (mode !== this.aimView) {
      this.restoreSavedDistance()
    }
    this.mode = mode
    this.mainMode = mode
    this.isZoomedOut = false
    this.updateCameraButtonClass(mode === this.topView ? "topview" : "aim")
  }

  /**
   * v1.18.9：右上角独立「全桌视角」按钮专用 —— 一键直达 farView 并钉住，
   * 与 #camera 的多态循环解耦。再点一次回到瞄准视角（toggle 语义）。
   * userPinned=true 保证不会被 suggestMode 自动拉回；mainMode 同步避免后续
   * 被系统机位改写。返回是否处于全桌视角，供按钮更新指示态。
   */
  toggleFarView(): boolean {
    this.dropLookView()
    this.userPinned = true
    this.restoreSavedDistance()
    this.isZoomedOut = false
    const toFar = this.mode !== this.farView
    if (toFar) {
      this.mode = this.farView
      this.mainMode = this.farView
      this.updateCameraButtonClass("far")
    } else {
      this.mode = this.aimView
      this.mainMode = this.aimView
      this.updateCameraButtonClass("aim")
    }
    return toFar
  }

  /**
   * v2.14.0：沉浸模式击球运镜（3/4 俯视缓慢横移）。
   * 只由 enterShotView() 切入；update() 每帧调用，位置/注视点用 lerp 平滑过渡，
   * 从瞄准视角切进来时像一次推镜，球停后由 Aim 构造里的 forceMove 一步切回杆后。
   */
  shotView(_: AimEvent) {
    this.camera.fov = this.adaptiveFov(46)
    // v2.14.0：按真实时间收敛（等价 60fps 下的 lerp 0.095），低帧率设备也在
    // 约 0.5s 内到位，不会因为帧率低而在推镜中途停留过久。
    const dt = Math.min(0.1, Math.max(0.001, this.elapsed || 0.016))
    const k = 1 - Math.exp(-dt * 6)
    // v2.16.0 P1：目标点从固定台面中心改为缓慢跟随「球群中心」（View 每帧喂入），
    // 球群越散（如开球）镜头越拉远，收敛成球局时推近。
    this.shotFocusSmooth.lerp(this.shotFocus, k)
    this.shotCam.yaw = -0.92 + Math.sin(this.t * 0.16) * 0.14
    this.shotCam.pitch = 0.62 + Math.sin(this.t * 0.09 + 1.3) * 0.03
    const spread = Math.max(0, Math.min(1, this.shotSpread))
    this.shotCam.dist = R * 160 * (0.86 + 0.26 * spread)
    this.shotCam.target = this.shotFocusSmooth
    computeFarPosition(this.shotPos, this.shotCam, this.ceilingZ)
    this.camera.position.lerp(this.shotPos, k)
    this.camera.up = up
    this.lookTarget.lerp(this.shotFocusSmooth, k)
    this.camera.lookAt(this.lookTarget)
  }

  /** 进入击球运镜机位（沉浸模式 PlayShot / WatchShot 开始时调用） */
  enterShotView() {
    if (this.replayMode) return
    if (this.mode === this.shotView) return
    this.dropLookView()
    this.isZoomedOut = false
    this.shotFocusSmooth.copy(this.shotFocus)
    this.mode = this.shotView
    this.mainMode = this.shotView
    this.updateCameraButtonClass("aim")
  }

  /** 当前是否处于击球运镜机位 */
  isShotView(): boolean {
    return this.mode === this.shotView
  }

  /** 退出击球运镜机位（回到瞄准机位；随后 Aim 构造里的 forceMove 会一步摆到位） */
  exitShotView() {
    if (this.mode !== this.shotView) return
    this.isZoomedOut = false
    this.mode = this.aimView
    this.mainMode = this.aimView
    this.updateCameraButtonClass("aim")
  }

  forceMove(aim: AimEvent) {
    if (this.mode === this.aimView) {
      this.aimView(aim, 1)
    }
  }

  // v1.5.4 / v1.10.1 / v1.20.3 的回放自由视角默认参数与夹限见 ./camera/math.ts
  freeCam = {
    yaw: REPLAY_FREE_YAW,
    pitch: REPLAY_FREE_PITCH,
    dist: REPLAY_FREE_DIST,
  }

  /**
   * 自由视角：单指拖动旋转。dx/dy 为像素增量。
   *
   * 方向约定与主流轨道相机一致（也是用户直觉）：
   *   - 向右拖（dx>0）→ 场景向右转，相机绕台逆时针走 → yaw 减小；
   *   - 向下拖（dy>0）→ 相机压低、视线更贴近台面 → pitch 减小。
   * pitch 夹在 [FREE_PITCH_MIN, FREE_PITCH_MAX]，保证既不会钻到台面以下，
   * 也不会越过正上方翻过去。
   */
  orbitFreeBy(dx: number, dy: number) {
    this.freeCam.yaw -= dx * 0.005
    this.freeCam.pitch = Math.max(
      FREE_PITCH_MIN,
      Math.min(FREE_PITCH_MAX, this.freeCam.pitch - dy * 0.005)
    )
  }

  /** 自由视角：缩放。factor > 1 拉远、< 1 拉近。 */
  zoomFreeBy(factor: number) {
    this.freeCam.dist = clampFreeDistance(this.freeCam.dist * factor)
  }

  /**
   * v1.20.3：进入回放时把自由视角复位到默认机位。
   *
   * 此前 freeCam 是实例状态，上一次回放里用户拉近 / 转过的角度会带到下一局，
   * 于是「默认视角」实际上取决于上次操作，有时一进去就贴着球台。
   * 每次进入回放都从 165R 斜视复位，用户只需转角度就能看到集球盘。
   */
  resetReplayFreeCam() {
    this.freeCam.yaw = REPLAY_FREE_YAW
    this.freeCam.pitch = REPLAY_FREE_PITCH
    this.freeCam.dist = REPLAY_FREE_DIST
  }

  /** 切换到自由视角模式（由 Replay 控制器调用） */
  forceFreeView() {
    this.dropLookView()
    this.mode = this.replayFreeView
    this.mainMode = this.replayFreeView
    this.isZoomedOut = false
    this.updateCameraButtonClass("topview")
  }

  replayFreeView(_: AimEvent) {
    this.camera.fov = this.adaptiveFov(45)
    const cp = Math.cos(this.freeCam.pitch)
    const sp = Math.sin(this.freeCam.pitch)
    this.target.set(
      this.freeCam.dist * cp * Math.cos(this.freeCam.yaw),
      this.freeCam.dist * cp * Math.sin(this.freeCam.yaw),
      this.freeCam.dist * sp
    )
    // v1.8.9：回放自由视角原本无任何房间净空约束，室内场景 pitch 拉高时
    // z 可达 3.09，必然穿出天花板白屏。目标位与平滑后的实际位都夹一次。
    this.target.z = this.clampCameraZ(this.target.z)
    // v1.15.1：补水平防穿墙。回放自由视角绕原点旋转、拉远上限 FREE_DIST_MAX
    // 放大后可达 R*240≈7.9m，远超旧房间墙（x±3.4）；放大后墙虽外扩到 ±4.76，
    // 但仍需把 x/y 夹进安全盒，否则相机穿出墙面看到墙背面、球桌消失。
    // 注视点是原点，安全盒以原点为基准，直接逐轴夹取（贴墙滑动，行为同 farView）。
    const MIN = FAR_ROOM_MIN
    const MAX = FAR_ROOM_MAX
    if (this.indoorRoom) {
      this.target.x = MathUtils.clamp(this.target.x, MIN.x, MAX.x)
      this.target.y = MathUtils.clamp(this.target.y, MIN.y, MAX.y)
    }
    // 位置平滑逼近手势目标
    this.camera.position.lerp(this.target, 0.3)
    this.camera.position.z = this.clampCameraZ(this.camera.position.z)
    if (this.indoorRoom) {
      this.camera.position.x = MathUtils.clamp(
        this.camera.position.x,
        MIN.x,
        MAX.x
      )
      this.camera.position.y = MathUtils.clamp(
        this.camera.position.y,
        MIN.y,
        MAX.y
      )
    }
    this.camera.up = up
    // v1.8.10：拉远看房间时抬高注视点，把墙上牌匾纳入画面；
    // 近机位抬升量为 0，仍对着球台 —— 看球构图与 v1.8.9 完全一致。
    const freeHoriz = Math.hypot(this.camera.position.x, this.camera.position.y)
    const freeLift = freeLookLift(this.ceilingZ, this.replayMode, freeHoriz)
    this.lookTarget.set(0, 0, freeLift)
    this.camera.lookAt(this.lookTarget)
  }

  cycleModeToAimz(balls: any[], aim: AimEvent) {
    this.dropLookView()
    this.userPinned = true
    this.mode = this.aimView
    this.mainMode = this.aimView
    this.stepBackToFitAllBalls(balls, aim)
    if (this.savedDistance === undefined) {
      this.isZoomedOut = false
      this.updateCameraButtonClass("aim")
    } else {
      this.isZoomedOut = true
      this.updateCameraButtonClass("aimz")
    }
  }

  cycleMode(balls: any[], aim: AimEvent) {
    this.dropLookView()
    // v1.8.4：这是「用户主动点视角按钮」的唯一入口 —— 置位后不再被
    // suggestMode 自动改写（局域网对手回合切不了视角的根因）。
    this.userPinned = true
    // v1.1.8：关闭「保留三个视角」时，只在第一/二人称（跟随 / 俯视）间切换，
    // 跳过母球视角（aimz 拉远），避免不想要的拉远操作。
    // v1.8.1：把「全桌视角」（far）加进这条精简循环 —— 用户明确要求
    // 「能看到球桌腿与场景背景」，far 是唯一能看到桌腿的机位，若仍只在
    // keepAllViews 时可达，默认设置下就永远点不到。
    const keepAll = Settings.get().keepAllViews
    if (!keepAll) {
      if (this.mode === this.topView) {
        this.restoreSavedDistance()
        this.mode = this.aimView
        this.mainMode = this.aimView
        this.isZoomedOut = false
        this.updateCameraButtonClass("aim")
      } else if (this.mode === this.farView) {
        // 全桌 → 俯视（俯视是看球势的常用档，放在最后一跳）
        this.restoreSavedDistance()
        this.mode = this.topView
        this.mainMode = this.topView
        this.isZoomedOut = false
        this.updateCameraButtonClass("topview")
      } else {
        // 瞄准 → 全桌（用户「想看到桌腿与房间」时点一下就到）
        this.restoreSavedDistance()
        this.mode = this.farView
        this.mainMode = this.farView
        this.isZoomedOut = false
        this.updateCameraButtonClass("far")
      }
      return
    }
    if (this.mode === this.aimView && !this.isZoomedOut) {
      this.stepBackToFitAllBalls(balls, aim)
      if (this.savedDistance === undefined) {
        // All balls already in view — skip aimz, go straight to topview
        this.mode = this.topView
        this.mainMode = this.topView
        this.updateCameraButtonClass("topview")
      } else {
        this.isZoomedOut = true
        this.updateCameraButtonClass("aimz")
      }
    } else if (this.mode === this.aimView && this.isZoomedOut) {
      this.restoreSavedDistance()
      this.mode = this.topView
      this.mainMode = this.topView
      this.isZoomedOut = false
      this.updateCameraButtonClass("topview")
    } else if (this.mode === this.topView) {
      // v1.3.99：俯视 → 远台（静态框全台）
      this.restoreSavedDistance()
      this.mode = this.farView
      this.mainMode = this.farView
      this.isZoomedOut = false
      this.updateCameraButtonClass("far")
    } else {
      // v1.3.99：远台 → 瞄准，闭合「瞄准 → 俯视 → 远台」三态循环
      this.restoreSavedDistance()
      this.mode = this.aimView
      this.mainMode = this.aimView
      this.isZoomedOut = false
      this.updateCameraButtonClass("aim")
    }
  }

  private updateCameraButtonClass(state: "aim" | "aimz" | "topview" | "far") {
    const btn = document.getElementById("camera")
    if (btn) {
      btn.classList.remove("aim", "aimz", "topview", "far")
      btn.classList.add(state)
      // v1.1.59：只更新模式指示子元素 .cam-mode，绝不整体替换 btn.textContent。
      // 之前用 emoji（🎥ᶻ / 🎥ᵀ）整体覆盖按钮，会把精心做好的奶白 SVG 图标抹掉，
      // 而 Android WebView 会把 emoji 渲染成系统默认黄/金色 → 相机图标变金。
      // 现在保留 SVG，仅切换 class + 更新 ᶻ/ᵀ 文本，颜色完全交给 CSS 控制。
      const mode = btn.querySelector(".cam-mode")
      if (mode) {
        // v1.3.99：新增远台模式字母 ᶠ（与 ᶻ/ᵀ 同为上标小写体）
        mode.textContent =
          state === "aimz"
            ? "ᶻ"
            : state === "topview"
              ? "ᵀ"
              : state === "far"
                ? "ᶠ"
                : ""
      }
    }
  }

  toggleMode() {
    this.dropLookView()
    this.userPinned = true
    this.restoreSavedDistance()
    this.isZoomedOut = false
    if (this.mode === this.topView) {
      this.mode = this.aimView
      this.updateCameraButtonClass("aim")
    } else {
      this.mode = this.topView
      this.updateCameraButtonClass("topview")
    }
    this.mainMode = this.mode
  }
}
