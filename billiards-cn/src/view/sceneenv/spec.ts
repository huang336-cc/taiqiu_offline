/**
 * 场景环境规格、房间尺寸与就绪状态。
 *
 * 3D 环境搭建（Request D-v3 / D-v4）拆分子模块之一；对外入口见 ../sceneenvironment.ts。
 */

/**
 * v1.15.1：封闭室内场景整体放大系数。
 *
 * 病根：旧房间（room/tea/min）实测墙仅 x±4.3、y±3.45、顶棚 2.42m，而相机
 * 全桌机位要后退到 y≈-3.7 才能框住整张桌子（桌长 3.29m）—— 相机还没到位就
 * 撞墙，表现为「拉远按钮无效 / 桌子被裁切 / 视角穿进墙里」。
 *
 * 做法：把整个环境 Group 等比放大 INDOOR_ENLARGE 倍，墙外扩、顶棚抬高，
 * 相机活动空间随之变大。桌腿必须坐在地面上，故放大后整体沿 -z 平移，使
 * 地板仍精确落回 GROUND_Z：
 *   地板放大后 z = GROUND_Z×S，平移 GROUND_Z×(1−S) → GROUND_Z ✓
 * 家具/吊灯等比放大、比例不变；物件位置也向外散开，房间显得更宽敞。
 *
 * 只作用于封闭室内场景（buildPoolEnvScene 的 5 个 + room 回退路径）；
 * 户外场景不走这里。
 */
import { INDOOR_ENLARGE } from "../roomscale"
import { Group } from "three"

/**
 * v2.0.11：场景环境「已挂载完成」信号集合。
 *
 * 室内场景的 GLB 是异步加载的：applyScene 同步返回一个空 Group，真正的布景
 * 在 GLB 到达后才挂进去。回放进入时会切回录制场景，若此时开球，击球动画会
 * 与场景挂载挤在同一帧 -> 真机视觉卡顿。回放控制器据此集合等待布景就绪再开球。
 * 纯程序化 / 无 GLB 的场景在 buildSceneEnvironment 里同步标记 ready。
 */
export const sceneReady = new Set<string>()

/** 标记某场景布景已真正挂载（GLB 到达或程序化构建完成）。 */
export function markSceneReady(sceneId: string) {
  sceneReady.add(sceneId)
}

/**
 * 查询某场景布景是否已就绪。
 * 注意：仅在「异步场景」语义下有意义；同步场景在构建时即已标记。
 */
export function isSceneEnvironmentReady(sceneId: string): boolean {
  return sceneReady.has(sceneId)
}

/**
 * 台球桌底沿真实世界 z 坐标（Z-up 世界）：
 * v1.3.95：球桌按**真实高度**摆放 —— 物理台面保持 z=0 完全不动，只让地面下沉。
 *
 * 真实中式八球 / 斯诺克球桌的台面离地约 0.76~0.81m，这里取 **0.80m**。
 * 此前 GROUND_Z = -0.203（仅等于桌体厚度），桌面离地只有 20cm，
 * 观感就是"整张桌子直接插在地面上"。
 *
 * ## 为什么是「降地面」而不是「抬球桌」
 * 物理层严格假定「台面 = z=0 平面」：Ball.pos.z、Table 的库边/袋口/落袋/跳球
 * 判定全部围绕 z=0 展开。若把球桌整体抬到 +0.597，placeball.ts 等处会把新的
 * z 写回物理坐标 → 落台判定直接失效；相机机位与鼠标拾取（Plane((0,0,1),0)）
 * 也得逐一改。改为让地面下沉则：物理 / 相机 / 拾取**零改动**，
 * 唯一需要补的是 0.597m 桌腿几何（见 view/tablelegs.ts）。
 *
 * 同时导出给 assets.ts —— 立方体房间（没有几何 3D 环境的场景）的地板
 * 也必须落在这个高度，否则地板会悬在球桌上方，把俯视镜头的球桌整个盖住。
 */
export const GROUND_Z = -0.8

// ══════════════════════════════════════════════════════════════════════
// v1.3.63：场景环境规格表（EnvSpec）
//
// 此前 camera.far / 雾 / 户外光照 / 环境光全部硬编码在 view.applyScene 里。
// 新增场景各来一遍就得复制一份分支，而且 far 与其它参数的一致性只能靠注释
// 约定。改表驱动后：
//   - 每个场景只声明自己的参数，view 统一施加；
//   - 新增场景时 far / skyRadius 的自洽性一眼可查。
// ══════════════════════════════════════════════════════════════════════

export interface EnvSpec {
  /**
   * 相机远裁剪面。
   *
   * 约束：skyRadius 必须 ≤ far − 25。相机相对世界原点最大偏心 22.2
   * （俯视竖屏相机可到 z≈11.7，aim 拉远时 |x|≈5.3，再叠加球桌尺寸），
   * 留 25 的余量保证天穹任何一点都不会被 far 裁掉。
   */
  far: number
  /** 天穹半径；0 = 不建天穹（室内用墙 + 顶棚） */
  skyRadius: number
  /** 户外：启用太阳平行光 + 天空半球光 */
  outdoor: boolean
  /** 覆盖 ENV_SCENES 的 amb/ambI（户外需要压暗环境光，让太阳主导） */
  amb?: { color: number; intensity: number }
  /**
   * three 的线性雾；null = 无雾。
   * 地形自带烘焙大气透视（TerrainStyle.haze）时用 null，避免雾两次。
   */
  fog: { color: number; near: number; far: number } | null
  /** true = 用真实太阳阴影，同时隐藏球的程序化接触阴影（避免双重阴影） */
  realShadow: boolean
  /** 室内：顶棚/吊灯等悬空物进 ceilingGroup，按相机高度显隐 */
  indoor: boolean
  /** 该场景已有程序化几何环境（false → view 走立方体房间兜底） */
  geometric: boolean
  /**
   * v2.9.0：室内灯光按场景覆写（缺省沿用 INDOOR_* 常量）。
   *
   * 参考 ShootersPool 的「暗房间 + 台面聚光池」质感：降低环境光/半球光，
   * 让方向光与吊灯聚光主导明暗；同时把吊灯聚光收窄、提高强度，使台呢
   * 呈现由中心向库边衰减的暖光池。只对 min/room 启用，茶室/细胞舱/胚囊
   * 等风格化场景保持原有标定。
   */
  light?: {
    amb?: number
    hemi?: number
    dir?: number
    spot?: number
    spotAngle?: number
    spotPenumbra?: number
    env?: number
  }
}

export function getEnvSpec(id: string): EnvSpec {
  return (
    ENV_SPECS[id] ?? {
      far: 70,
      skyRadius: 0,
      outdoor: false,
      fog: null,
      realShadow: false,
      indoor: false,
      geometric: false,
    }
  )
}

/**
 * 环境规格表（v1.3.63 表驱动，见上方 EnvSpec 注释）。
 *
 * `geometric` 目前 room / tea / cell / seed / min 均为 true —— 早期
 * 场景的几何环境在步 3~6 逐个补上后改为 true（view 仍以 buildSceneEnvironment
 * 是否返回 null 为准，表的字段超前不会出错）。
 */
export const ENV_SPECS: Record<string, EnvSpec> = {
  // ── 室内场景：墙 + 顶棚，不需要天穹 ──
  //
  // v1.3.85：`amb` 显式置 0，关掉 view.ts 那盏全局 AmbientLight(0x009922, 0.3)。
  // 那盏灯是绿色（R=0,G=0.6,B=0.13），强度 0.3 → 辐照度约 (0, 0.18, 0.04)，
  // 折算照度因子 0.18/π ≈ 5.7% 的绿偏。环境物体升级为 PBR 后会真实吃到它，
  // 画面会泛绿。室内照度全部交给 indoorAmb / indoorDir（纯白），故此处归零。
  room: {
    far: 70,
    skyRadius: 0,
    outdoor: false,
    fog: null,
    amb: { color: 0xffffff, intensity: 0 },
    realShadow: false,
    indoor: true,
    geometric: true,
    /**
     * v2.10.9：与极简场景统一为「球桌顶灯」主导（暗房间 + 台面暖光池）。
     * v2.9.0 的 dir=1.65 低仰角斜射会在地板投出侧向光带与斜影，
     * 与正上方的吊灯 SpotLight 方向矛盾；压低 dir 并放宽顶灯光锥后，
     * 地板与球桌光照方向一致，均来自顶上。
     */
    light: {
      amb: 0.68,
      hemi: 0.42,
      dir: 0.1,
      spot: 52,
      spotAngle: 0.86,
      spotPenumbra: 0.85,
      env: 0.55,
    },
  },
  // v1.8.3：足球场 / 篮球场 / UFC 八角笼三个场景已下线，对应 EnvSpec 移除
  // v1.8.0：三个资源包 v2 环境。都是全封闭室内布景，复用 room 的
  // 室内三件套灯光（indoorAmb / indoorHemi / indoorDir + 吊灯 SpotLight）
  // 与台球厅环境反射；amb 归零同样是避免那盏绿色全局灯把场景染绿。
  tea: {
    far: 70,
    skyRadius: 0,
    outdoor: false,
    fog: null,
    amb: { color: 0xffffff, intensity: 0 },
    realShadow: false,
    indoor: true,
    geometric: true,
    /**
     * v2.10.9：与极简/室内统一顶灯主导，消除地板斜向方向光阴影。
     * 默认 INDOOR_DIR_I=2.678 的低仰角斜射在 cell/seed 等浅色地板上
     * 投出明显斜带；压到 0.45 并把顶灯 14→24、光锥 0.72→0.85，
     * amb/hemi/env 沿用默认（明亮漫射基调不变），光池以球桌为中心。
     */
    light: {
      amb: 2.65,
      hemi: 0.6,
      dir: 0.55,
      spot: 34,
      spotAngle: 0.88,
      env: 0.5,
    },
  },
  cell: {
    far: 70,
    skyRadius: 0,
    outdoor: false,
    fog: null,
    amb: { color: 0xffffff, intensity: 0 },
    realShadow: false,
    indoor: true,
    geometric: true,
    /**
     * v2.10.9：与极简/室内统一顶灯主导，消除地板斜向方向光阴影。
     * 默认 INDOOR_DIR_I=2.678 的低仰角斜射在 cell/seed 等浅色地板上
     * 投出明显斜带；压到 0.45 并把顶灯 14→24、光锥 0.72→0.85，
     * amb/hemi/env 沿用默认（明亮漫射基调不变），光池以球桌为中心。
     */
    light: {
      amb: 2.65,
      hemi: 0.6,
      dir: 0.55,
      spot: 34,
      spotAngle: 0.88,
      env: 0.5,
    },
  },
  seed: {
    far: 70,
    skyRadius: 0,
    outdoor: false,
    fog: null,
    amb: { color: 0xffffff, intensity: 0 },
    realShadow: false,
    indoor: true,
    geometric: true,
    /**
     * v2.10.9：与极简/室内统一顶灯主导，消除地板斜向方向光阴影。
     * 默认 INDOOR_DIR_I=2.678 的低仰角斜射在 cell/seed 等浅色地板上
     * 投出明显斜带；压到 0.45 并把顶灯 14→24、光锥 0.72→0.85，
     * amb/hemi/env 沿用默认（明亮漫射基调不变），光池以球桌为中心。
     */
    light: {
      amb: 2.65,
      hemi: 0.6,
      dir: 0.55,
      spot: 34,
      spotAngle: 0.88,
      env: 0.5,
    },
  },
  // v1.14.0：资源包「极简」空房间。同为全封闭室内布景，复用 room 的室内
  // 三件套灯光；amb 归零避免全局绿灯染色。
  min: {
    far: 70,
    skyRadius: 0,
    outdoor: false,
    fog: null,
    amb: { color: 0xffffff, intensity: 0 },
    realShadow: false,
    indoor: true,
    geometric: true,
    /**
     * v2.10.8：统一为「球桌顶灯」主导，消除地板侧向斜光。
     *
     * v2.9.0 的 dir=1.65 走低仰角斜射方向 (0.75,-0.85,0.55)，使地板出现
     * 明显从侧边射入的亮带与斜影，而球桌实际由正上方 (0,0,2.35) 的
     * SpotLight 照明 —— 两者光照方向矛盾（用户实录反馈）。
     * 现在把方向光压到 0.08（仅留极弱立体感），主照明交给顶灯 SpotLight，
     * 并放宽光锥到 0.80rad（光池半径约 2.4m，覆盖球桌及周围一圈地板），
     * 由 amb/hemi 托住暗房间基调：地板与球桌的光照方向一致，均来自顶上。
     */
    light: {
      amb: 0.68,
      hemi: 0.42,
      dir: 0.1,
      spot: 52,
      spotAngle: 0.86,
      spotPenumbra: 0.85,
      env: 0.55,
    },
  },
}

// ══════════════════════════════════════════════════════════════════════
//                室内场景（room / office / cybercafe）
// ══════════════════════════════════════════════════════════════════════

/**
 * 室内场景的可见性约束 —— 下面所有取舍都由它决定。
 *
 * 瞄准相机高 0.295、稳态俯角 16.33°，横屏竖直 fov 36.73°，于是画面顶边的
 * 视线斜率只有 +0.035：d 米处的可见高度上限 = 0.295 + 0.035·d。
 *   · 墙在 4~6m 外 → 只看得到墙根 0.44~0.51m
 *   · 1m 高的家具要退到 20m 外才装得进画面，室内根本不可能
 *   · 2.85m 层高、顶棚、吊灯 —— 两种视角下都不入画
 * 俯视相机更极端（z≈5.4~11.7、fov 20°），只看得到桌边一圈 0.26m 的地面。
 *
 * 所以「室内场景」的实际画面构成是 **地面 + 墙根 + 家具下半截**。预算这么分：
 *   1. 地面 —— 占屏面积最大，俯视下几乎是唯一可见的环境
 *   2. 踢脚线 / 墙裙 / 墙根灯带 —— 瞄准视角下墙面唯一入画的一段
 *   3. 家具腿与低矮道具 —— 形成「家具地平线」，顺带遮住空荡的墙根
 * 顶棚永远看不见，但俯视相机在层高之上，不做处理会直接穿过顶棚把房间看穿 ——
 * 所以统一挂进 CeilingGroup，由 view.ts 每帧按相机高度开关。
 */
export const ROOM_HX = 6.0 // 房间半宽（X 向墙）

export const ROOM_HY = 4.0 // 房间半深（Y 向墙）

/**
 * v1.15.1：层高阈值（俯视相机高于它时隐藏顶棚）。
 * 封闭场景已整体放大 1.4 倍，顶棚从 2.42 抬到约 3.71；这里同步抬到 3.55，
 * 保证「相机升到顶棚之上才藏顶棚」的判据在新尺寸下依然成立。
 */
export const INDOOR_CEIL_Z = 3.55

/** 地面略低于 GROUND_Z，避免与桌脚/假阴影 z-fighting */
export const ROOM_FLOOR_Z = GROUND_Z - 0.004

/** 对封闭室内环境施加放大（幂等由调用方保证：每个 env 只在挂载时调一次）。 */
export function enlargeIndoorEnv(env: Group): void {
  env.scale.setScalar(INDOOR_ENLARGE)
  env.position.z = GROUND_Z * (1 - INDOOR_ENLARGE)
}

/**
 * v1.8.9：每个场景「相机净空上界」—— 相机中心允许到达的最高 z。
 *
 * 与 INDOOR_CEIL_Z（顶棚显隐阈值）用途不同：那个是俯视时藏顶棚用的门限，
 * 这个是限制全桌机位 / 回放自由机位**不要穿进天花板**的物理净空。
 *
 * 数值来自模型实测（取天花板板层底面，再留一点余量给相机近裁剪面）：
 *   - room：`pool_scene_room.glb` Ceiling z[2.32,2.42]、Crown 2.16 → 2.32
 *   - tea ：`pool_scene_tea.glb`  Ceiling z[2.30,2.40]、横梁 1.93 → 2.30
 *   - cell/seed：顶部结构在 3.3~5.3，远高于任何机位上限(≤2.45)，不约束 → null
 *
 * v1.15.1：封闭场景整体放大 INDOOR_ENLARGE(1.4) 后顶棚底抬到约 3.55，
 * 这些值按 `z×S + GROUND_Z×(1−S)` 同步换算（见 enlargeIndoorEnv）。
 * 未列出的场景一律 null（不约束），保持原行为。相机侧还会再减 CEIL_CLEARANCE。
 */
export const CAMERA_CEILING_Z: Record<string, number | null> = {
  room: 2.32 * INDOOR_ENLARGE + GROUND_Z * (1 - INDOOR_ENLARGE),
  tea: 2.3 * INDOOR_ENLARGE + GROUND_Z * (1 - INDOOR_ENLARGE),
  // v1.14.0：min 场景 Ceiling z[2.175,2.420]、Crown 同上，与 room 同档。
  min: 2.32 * INDOOR_ENLARGE + GROUND_Z * (1 - INDOOR_ENLARGE),
}

/**
 * 道具禁区。瞄准相机绕球公转，最远能到 |x|≈1.408+0.786=2.19、
 * |y|≈0.688+0.786=1.47 —— 留到 2.2/1.75 保证道具永远不会挡在相机与球之间。
 */
export const KEEPOUT_X = 2.2

export const KEEPOUT_Y = 1.75
