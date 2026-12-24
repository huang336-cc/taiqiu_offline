import { MathUtils, Vector3 } from "three"
import { R } from "../../model/physics/constants"
import { INDOOR_ENLARGE } from "../roomscale"

/**
 * 相机数学与常量（v2.6.3 从 camera.ts 拆出）。
 *
 * 这里只放与 Camera 类状态无关的常量和无副作用计算：
 *   - 全桌视角（farView）的默认机位、安全盒、注视点抬升与集球盘锚点；
 *   - 回放自由视角（replayFreeView）的默认参数与夹限；
 *   - 顶棚净空 / 俯视距离 / 自适应 FOV 等公式。
 * Camera 类保留自己的字段与状态机，只调用本模块的纯函数。
 */

export interface FarCam {
  yaw: number
  pitch: number
  dist: number
  target: Vector3
}

/**
 * v1.8.1：远台视角改成**全桌机位**（原来的「拉远版瞄准」作废）。
 *
 * 用户反馈「希望看到球桌腿和场景背景」。这件事在「跟随母球 + 沿击球方向」
 * 的机位上是**几何上做不到**的：相机永远在台面上方沿台面纵深看，画面下缘
 * 必然先落在台呢上，桌子侧裙与桌腿被台面自己挡住。实测 d=R*44、h=R*30
 * 仍只能看到近端库边的一角。唯一能看到桌腿的构图是离开球台纵轴、站到
 * 桌子斜上方外侧。
 *
 * v1.8.2：用户要求「不要固定机位，让用户自行旋转移动」。改为绕**固定注视
 * 点**做球面运动（yaw / pitch / dist），手势见 `src/view/far-gestures.ts`。
 * 注视点恒为 FAR_TARGET，因此无论怎么转都对着球桌，不会「转丢」；pitch 与
 * dist 有夹限，既不会钻到台面以下，也不会远到看不见球。
 *
 * 初值由 v1.8.1 那组固定机位反解，保证**切换后的首屏构图逐像素不变**：
 *   delta = FAR_POS − FAR_TARGET = (2.35, −2.80, 2.07)
 *   dist  = |delta| ≈ 4.201
 *   pitch = asin(2.07 / dist) ≈ 0.5152 rad (29.5°)
 *   yaw   = atan2(−2.80, 2.35) ≈ −0.8735 rad (−50°)
 *
 * ⚠️ 与回放自由视角 `freeCam` **完全隔离**：`orbitFreeBy` / `zoomFreeBy` /
 * `replayFreeView` 一行不改，两套参数互不污染。
 */
export const FAR_TARGET = new Vector3(0, -0.05, -0.15)
export const FAR_FOV = 44
export const FAR_DELTA = new Vector3(2.35, -2.8, 2.07)
export const FAR_DIST = FAR_DELTA.length()
export const FAR_YAW = Math.atan2(FAR_DELTA.y, FAR_DELTA.x)
export const FAR_PITCH = Math.asin(FAR_DELTA.z / FAR_DIST)
export const FAR_PITCH_MIN = 0.18
export const FAR_PITCH_MAX = 1.45
/**
 * v1.23.31：全桌视角的「最短距离」= 旧默认机位 dist≈4.201（FAR_DELTA
 * 的长度）。这一档刚好框住整张球桌 + 桌腿，再近就会把长边裁掉，因此
 * 把它定为默认与拉近下限：进全桌就是最短，长按滑杆只能从这里往外拉。
 * 旧下限 R*14≈0.46 是球台内部，已废弃。
 */
export const FAR_DIST_NEAREST = FAR_DIST
/**
 * v1.8.2：上限必须大于初始 dist≈4.201。沿用回放自由视角的 R*95(=3.11)
 * 会让「第一次滚轮拉远」直接被夹回 3.11，画面反而突然拉近 —— 实机探针
 * S3 抓到。取 R*200≈6.55，比默认远 56%，够看清整个房间；室内放大 1.4
 * 倍后上限 ≈9.17m。
 */
export const FAR_DIST_MAX = R * 200 * INDOOR_ENLARGE

/**
 * v1.15.2：全桌机位转到球桌 −x 端时的「集球盘注视锚点」。
 *
 * 病根：v1.15.1 放大房间后用户反馈「全桌位转到集球盘侧、拉低/拉远仍看不到
 * 集球盘」。根因不在房间尺寸（挡住盘的是桌沿），而在 farView 的注视点锁死
 * 台面中心 FAR_TARGET=(0,−0.05,−0.15)，且拉远时 lookLift 把它抬到 z≈+0.85，
 * 视线越抬越高，桌下的盘必然出画。
 *
 * 修法：只改 lookAt 朝向（不碰 farCam.target / 相机位置 / 安全盒 —— 这些一旦
 * 改动就会引入穿墙/穿顶回归）。yaw 转到 −x 端时把注视点平滑插值到这个锚点，
 * 同时抑制 farLift 抬升；两者配合盘才入画（只关抬升时盘偏离视轴约 21°，
 * 超过 fov36° 的半角 18°，仍出画）。
 *
 * x=−1.433：集球盘模型实测中心（ball-return.ts TRAY_CENTER_X）。
 * z=−0.30：盘沿 z=−0.347 略上方，让盘与球整体入画并保留桌面/金色轨道上下文
 *          （probe-tray-manual C_mid 机位实测：look z=−0.30 效果最佳）。
 */
export const TRAY_AIM_ANCHOR = new Vector3(-1.433, 0, -0.3)
/** yaw 门控：cos(yaw) 从 −0.35(≈110°) 到 −0.85(≈148°) 平滑升到 1 */
export const TRAY_AIM_COS_START = -0.35
export const TRAY_AIM_COS_FULL = -0.85

/**
 * v1.8.2 修复：自由机位必须留在房间内，否则会看到墙的背面。
 *
 * pool_room.glb 房间外壳 bbox 约 x∈[−3.8,3.8]、y∈[−2.9,2.93]、天花板 z≈2.6。
 * 默认机位 (2.35,−2.85,1.92) 已经贴着 −y 墙内侧；一旦用户把 yaw 转向 −y
 * 或滚轮拉远，球面位置就会穿出墙面（实机六角度验收抓到 y=−3.71/−4.04
 * 的三个机位），相机从墙外朝球桌看，整片米色、球桌完全消失。
 *
 * 做法：沿「注视点 → 相机」方向对安全盒求交，把 dist 夹到交点内侧。
 * yaw/pitch 方向完全保留（旋转自由度不受影响），只是拉远时相机停在墙内侧。
 * −y 下界取 −2.85 与默认机位一致，保证首屏构图与 v1.8.1 逐像素相同。
 */
export const FAR_ROOM_MIN = new Vector3(
  -3.4 * INDOOR_ENLARGE,
  -2.85 * INDOOR_ENLARGE,
  0.45
)
export const FAR_ROOM_MAX = new Vector3(
  3.4 * INDOOR_ENLARGE,
  2.55 * INDOOR_ENLARGE,
  2.45 * INDOOR_ENLARGE
)

/** 相机中心到天花板必须保留的余量（球桌上方吊灯/装饰的安全间隙）。 */
export const CEIL_CLEARANCE = 0.18

/**
 * v1.8.11：瞄准视角（aimView）专用净空余量。
 *
 * 回放/far 视角用 CEIL_CLEARANCE=0.18 即可（它们在房间中部、注视点也在台面），
 * 但瞄准视角的相机是**贴着击球方向、随用户上下拖动自由升高**的：茶室的横梁
 * 底 z≈1.93、天花板板层 z[2.30,2.40]，而顶棚隐藏阈值是 INDOOR_CEIL_Z−0.05
 * =2.80。旧逻辑把相机 z 直接设成 height（上限 R*120≈3.93），于是拖动经过
 * z∈[1.90,2.80] 这段时相机钻到横梁/天花板板层里、顶棚却仍渲染 → 米色白屏
 * （用户报「挪动视角白屏」，v1.8.9/v1.8.10 只修了 far/replay，漏了这个主视角）。
 * 取 0.5 → 室内相机 z 上限 = 天花板底−0.5（room 1.82 / tea 1.80），
 * 稳稳落在横梁 1.93 下方；默认机位 z=0.393 远低于上限，构图零改动。
 */
export const AIM_CEIL_CLEARANCE = 0.5

/**
 * v1.8.10：视线注视点抬升（look-at lift）——「自由视角看不到茶室牌匾」修复。
 *
 * 病史：v1.8.9 修白屏时把相机 z 夹在天花板下（室内 ≤2.12），这是对的，
 * 但两个可拖动视角的注视点仍死死锁在台面中心（farView lookAt(FAR_TARGET)、
 * replayFreeView lookAt(zero)），视线俯角过大。茶室牌匾挂在北墙 z≈1.4，
 * 于是永远落在画面上缘之外 —— 用户越往上拖（想抬头看）相机越贴近台面
 * 正上方、视线越俯，反而更看不到，主观感受就是「视角太矮、看不到牌匾」。
 *
 * 数学验证（透视投影，16:9 / fov36）：牌匾在 z=1.4 的远墙，球台在 z=0。
 * 两者能否同框取决于相机的**水平离台距离 horiz**：
 *   - 近机位（horiz≈1.0）垂直视场窄，看球为主 —— 不能抬注视点，否则球台出画；
 *   - 拉远（horiz≥2.4~2.6）垂直视场变宽，抬高注视点即可把墙上装饰纳入画面。
 * 故按 horiz 做 smoothstep 自适应抬升：近机位 0（看球构图完全不变），
 * 拉远时平滑抬到上限。无天花板场景（ceilingZ=null）恒为 0。
 *
 * ⚠️ 只动 lookAt 目标点，**相机位置一个像素都不改** —— v1.8.9 的防穿顶
 * 安全盒 / clampCameraZ 完全保留，不会重新引入白屏。
 */
export const FAR_LOOK_LIFT_MAX = 1.0
// v1.15.1：房间放大后相机可退到更远，抬升阈值按放大系数同步放大，
// 否则「拉远看房间」在 horiz 刚过 1.2 就抬满，看球构图被提前破坏。
export const FAR_LOOK_LIFT_H0 = 1.2 * INDOOR_ENLARGE
export const FAR_LOOK_LIFT_H1 = 2.6 * INDOOR_ENLARGE
export const FREE_LOOK_LIFT_MAX = 0.6
export const FREE_LOOK_LIFT_H0 = 1.0 * INDOOR_ENLARGE
export const FREE_LOOK_LIFT_H1 = 2.4 * INDOOR_ENLARGE

/**
 * v1.23.47：俯视视角（topView）的距离接口。
 *
 * 俯视机位高度由 `CameraTop.zoomFactor` 决定（见 cameratop.ts）：
 *   cachedDist = zoomFactor / (2·tan(fov/2))
 * zoomFactor 越大 → 相机越高 → 整桌在画面里越小（越"远"）。
 * 默认 0.9~0.92（各规则在 configureForRule 里设定）。
 *
 * 与远台距离 farCam.dist **完全独立**：俯视长按只动这个，远台长按只动 farCam，
 * 两者互不污染。夹限取 [0.5, 1.8]：0.5 比默认近一档（球更大、便于细看球型），
 * 1.8 比默认远一档（台面更小、留白更多），都仍是纯粹的竖直俯视构图。
 */
/**
 * v1.23.48：俯视距离「最近」下限对齐默认 0.92——这一档刚好完整框住整张
 * 球桌，再近（旧下限 0.5 实测会钻进球桌内部导致黑屏）。与全桌模式的
 * FAR_DIST_NEAREST 同理：默认即最近，长按滑杆只能从这里往外调远。
 */
export const TOP_ZOOM_MIN = 0.92
export const TOP_ZOOM_MAX = 1.8

/**
 * v1.3.86：瞄准机位「注视点抬升」常量 —— 把房间拉进画面的**唯一有效杠杆**。
 *
 * 病史（这条是几十个版本「场景优化看不见」的总根因）：
 *
 * 瞄准机位的视线俯角满足
 *     俯角 = atan( (height − lookLift) / distance )
 * 而画面上缘的仰角满足（六点实测逐字吻合）
 *     上缘仰角 = fov/2 − 俯角
 *
 * 旧值是 `lookLift = R*2`、`height = R*9`、`distance = R*24`，于是
 *     俯角 = atan(0.295 − 0.066) / 0.786) ≈ 16.3°，fov/2 ≈ 25.1°
 *     上缘仰角 ≈ +8.8°  —— 看似为正，但**画面里 68% 是台呢**。
 *
 * 原因是几何上的：相机只在台面上方 0.295 m 处平视，台呢是一个几乎
 * 无限延伸的平面；上缘那 8.8° 的仰角只够看见台面「极远处」的收束带，
 * 也就是环境在画面里只剩窄窄一条。实测 `aim` 机位台呢占比 68~69%。
 *
 * ⚠️ **抬高相机是反向的**：height 变大 → 俯角变大（比 fov 变大更快），
 * 上缘反而更低。实测 height 从 R*9 升到 R*30，台呢占比 67.8% → **91.1%**，
 * 画面退化成俯视平面图。所以「机位抬高」这条思路整体作废。
 *
 * 正解是把**注视点抬高**让视线变平。实测（室内场景）：
 *     lookLift  R*2 → 68%    R*4 → 61%    R*6 → 51%    R*8 → 41%
 * 取 `R*6`：台呢从 68% 降到 51%，画面里同时保有「球桌质感」与
 * 「可辨识的房间」（木地板、踢脚线、球杆架、置球、投影）。
 *
 * 取值依据：再往上（R*9 及以后）台呢跌破 40%，球桌开始像平面图而不是
 * 一张桌子，失去台球游戏的主体感；R*6 是「room 可读 / 桌子仍是桌子」的
 * 平衡点。
 */
export const AIM_LOOK_LIFT = R * 8

/**
 * v1.5.4（#70）：回放自由视角。
 *
 * 需求：回放模式删除「跟随视角」（旧 replayFrameView 每杆自动框定机位，
 * 用户无法控制镜头），改为用户自行调节的**自由视角**。
 *
 * 几何：相机永远绕**台面中心**（原点，z=0 台面）做球面运动 ——
 *   - freeCam.yaw：方位角（绕竖直轴）
 *   - freeCam.pitch：俯仰角（0=贴台平视，π/2=正上方俯瞰）
 *   - freeCam.dist：到台面中心的距离
 * 注视点恒为台面中心（lookAt(zero)），因此**无论怎么转都对着球台**；
 * pitch/dist 有上下限，保证不会钻到台面以下、也不会远到看不见球。
 *
 * 手势（见 Replay 控制器的指针绑定）：
 *   - 单指拖动 → 转动方位角/俯仰角
 *   - 双指捏合 / 滚轮 → 拉近拉远
 */
// v1.10.1：默认机位从「贴台面 R*42≈1.4m」改为「全桌斜视 R*128≈4.2m」，
// 与 farView 的 FAR_DIST≈4.2m 同量级。旧默认太近，一进回放只能看到半张球桌、
// 视角贴着台面 —— 用户反馈"根本无法调整到正确观看视角"的根因。
//
// v1.20.3：128R 仍偏近，球桌两端会被裁、桌下集球盘只在转动后才勉强露一点。
// 用户原话：「默认视角拉远一点，我看完能调节一次角度就可以看到集球盘，
// 而不是放大缩小一次」——即距离要一步到位，动手只用来转角度。
// 165R≈5.4m 实拍：整桌完整入画，两侧金色集球轨道同屏可见。
export const REPLAY_FREE_DIST = R * 165
export const REPLAY_FREE_YAW = Math.PI * 0.75
export const REPLAY_FREE_PITCH = 0.52
export const FREE_PITCH_MIN = 0.18
export const FREE_PITCH_MAX = 1.45
export const FREE_DIST_MIN = R * 14
export const FREE_DIST_MAX = R * 240

/** 当前场景下相机 z 的实际上界（far 视角求交用）。 */
export function cameraCeilZ(ceilingZ: number | null): number {
  return ceilingZ === null
    ? FAR_ROOM_MAX.z
    : Math.min(FAR_ROOM_MAX.z, ceilingZ - CEIL_CLEARANCE)
}

/** 把任意 z 夹到当前场景天花板下方。clearance 默认用于 far/回放视角；瞄准视角传更大值。 */
export function clampCameraZ(
  ceilingZ: number | null,
  z: number,
  clearance = CEIL_CLEARANCE
): number {
  return ceilingZ === null ? z : Math.min(z, ceilingZ - clearance)
}

export function lookLift(
  ceilingZ: number | null,
  horiz: number,
  max: number,
  h0: number,
  h1: number
): number {
  if (ceilingZ === null) return 0
  const t = Math.max(0, Math.min(1, (horiz - h0) / (h1 - h0)))
  return t * t * (3 - 2 * t) * max // smoothstep
}

/**
 * v1.15.2：−x 端集球盘注视权重 [0,1]。
 * cos(yaw) 越小（相机越朝向 −x 端）权重越大；回放恒 0（回放注视点必须锁球桌）。
 * 用与 lookLift 同形的 smoothstep，yaw 连续旋转时权重平滑无跳变。
 */
export function trayAimWeight(replayMode: boolean, yaw: number): number {
  if (replayMode) return 0
  const c = Math.cos(yaw)
  const s = TRAY_AIM_COS_START
  const f = TRAY_AIM_COS_FULL
  const t = MathUtils.clamp((s - c) / (s - f), 0, 1)
  return t * t * (3 - 2 * t)
}

/** 全桌机位：绕固定注视点的球面相机。 */
export function computeFarPosition(
  out: Vector3,
  farCam: FarCam,
  ceilingZ: number | null
): Vector3 {
  const cp = Math.cos(farCam.pitch)
  const sp = Math.sin(farCam.pitch)
  const dx = cp * Math.cos(farCam.yaw)
  const dy = cp * Math.sin(farCam.yaw)
  const dz = sp
  const t = farCam.target
  const MIN = FAR_ROOM_MIN
  const MAX = FAR_ROOM_MAX
  // 沿方向向量求到安全盒六个面的正距离，取最近的那个作为 dist 上限。
  // 方向分量为 0 时该轴不约束（返回 Infinity）。
  const limit = (d: number, origin: number, lo: number, hi: number) => {
    if (Math.abs(d) < 1e-6) return Infinity
    return ((d > 0 ? hi : lo) - origin) / d
  }
  const dist = Math.min(
    farCam.dist,
    limit(dx, t.x, MIN.x, MAX.x),
    limit(dy, t.y, MIN.y, MAX.y),
    // v1.8.9：z 上界改用当前场景顶棚高度，不再用固定 MAX.z(2.45)。
    // 新房间天花板 2.32 / dice 2.30，夹到 2.32−0.18=2.14 以内，杜绝穿顶白屏。
    limit(dz, t.z, MIN.z, cameraCeilZ(ceilingZ))
  )
  return out.set(t.x + dist * dx, t.y + dist * dy, t.z + dist * dz)
}

/**
 * 全桌机位注视点：
 *   - v1.8.10：拉远看房间时抬高注视点（farLift），近机位为 0；
 *   - v1.15.2：yaw 转到 −x 端时平滑插值到集球盘锚点，并抑制抬升。
 * 只计算 lookAt 目标，不改相机位置/安全盒。
 */
export function computeFarLookTarget(
  out: Vector3,
  farCam: FarCam,
  farPos: Vector3,
  replayMode: boolean,
  ceilingZ: number | null
): Vector3 {
  const farHoriz = Math.hypot(farPos.x, farPos.y)
  const farLift = replayMode
    ? 0
    : lookLift(
        ceilingZ,
        farHoriz,
        FAR_LOOK_LIFT_MAX,
        FAR_LOOK_LIFT_H0,
        FAR_LOOK_LIFT_H1
      )
  const w = trayAimWeight(replayMode, farCam.yaw)
  const anchor = TRAY_AIM_ANCHOR
  return out.set(
    MathUtils.lerp(farCam.target.x, anchor.x, w),
    MathUtils.lerp(farCam.target.y, anchor.y, w),
    MathUtils.lerp(farCam.target.z, anchor.z, w) + farLift * (1 - w)
  )
}

export function clampFarDistance(dist: number): number {
  return Math.max(FAR_DIST_NEAREST, Math.min(FAR_DIST_MAX, dist))
}

export function clampFreeDistance(dist: number): number {
  return Math.max(FREE_DIST_MIN, Math.min(FREE_DIST_MAX, dist))
}

/** 回放自由视角拉远时的注视点抬升（回放模式恒 0）。 */
export function freeLookLift(
  ceilingZ: number | null,
  replayMode: boolean,
  horiz: number
): number {
  return replayMode
    ? 0
    : lookLift(
        ceilingZ,
        horiz,
        FREE_LOOK_LIFT_MAX,
        FREE_LOOK_LIFT_H0,
        FREE_LOOK_LIFT_H1
      )
}

/**
 * 依据宽高比自适应纵向 FOV：竖屏（aspect<0.8）保持 60°；横屏在横向 FOV 超过
 * maxHorizontalFovDeg 时收窄纵向 FOV，使横向 FOV 回到上限，球台在超宽屏铺满宽度。
 * v1.2.33：maxH 参数供 aimView 等需要更宽纵向视野的模式单独传入。
 */
export function adaptiveFov(
  aspect: number,
  fovOffset: number,
  maxHorizontalFovDeg: number,
  baseLandscapeFov: number,
  maxH?: number
): number {
  if (aspect < 0.8) {
    // 竖屏：纵向取较宽值，保持原行为
    return 60 + fovOffset
  }
  const baseFov = baseLandscapeFov + fovOffset
  const hRad = 2 * Math.atan(Math.tan((baseFov * Math.PI) / 180 / 2) * aspect)
  const hDeg = (hRad * 180) / Math.PI
  const maxHorizontal = maxH ?? maxHorizontalFovDeg
  if (hDeg <= maxHorizontal) {
    return baseFov
  }
  const targetHRad = (maxHorizontal * Math.PI) / 180
  const vRad = 2 * Math.atan(Math.tan(targetHRad / 2) / aspect)
  return (vRad * 180) / Math.PI
}

/** 步退拉远（全部球入画）所用的 FOV。 */
export function stepBackFov(
  aspect: number,
  fovOffset: number,
  maxHorizontalFovDeg: number,
  h: number
): number {
  const pf = aspect < 0.8 ? 3 : 1
  const tempFov = adaptiveFov(aspect, fovOffset, maxHorizontalFovDeg, 40)
  const fov = h < 10 * R ? tempFov - 100 * (10 * R - h) * pf : tempFov
  return fov - 3
}
