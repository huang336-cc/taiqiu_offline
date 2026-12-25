/**
 * 3D 环境搭建（Request D-v3 / D-v4）。
 *
 * 全部用 three.js 几何体（Plane/Box/Cylinder 等）从零搭建真实 3D 场景，
 * 台球桌（AABB y∈[-0.93,+0.93]）坐在 y=-0.93 的地面上。
 *
 * v1.21.1：雪山场景已下线，本文件只保留室内系场景（room / tea / cell / seed / min）
 * 与它们共用的几何、着色工具函数。
 *
 * 按职责拆分为 ./sceneenv/*（spec / bake / geom / room-shell / room-decor），
 * 本文件只保留场景装配入口与对外导出，导出面与拆分前完全一致。
 */

import { loadPoolEnvironment, loadPoolRoom } from "./poolassets"
import { Group, Mesh } from "three"
import { buildRoom } from "./sceneenv/room-decor"
import { enlargeIndoorEnv, markSceneReady } from "./sceneenv/spec"

/**
 * 根据 sceneId 返回对应 3D 环境（Group）。返回 null 表示继续走立方体房间。
 */
export function buildSceneEnvironment(sceneId: string): Group | null {
  switch (sceneId) {
    case "room":
      return buildIndoorScene(sceneId)
    case "tea":
    case "cell":
    case "seed":
    case "min":
      return buildPoolEnvScene(sceneId)
    default:
      return null
  }
}

/**
 * v1.8.0：资源包 v2 的三个环境（茶室 / 细胞培养舱 / 种子胚囊）。
 *
 * GLB 必须异步加载，而 buildSceneEnvironment 是同步接口 —— 沿用
 * buildIndoorScene("room") 的「先返回空组、到达后挂子树」模式。资源
 * 到达前的几十毫秒里画面只有球桌，不会阻断游玩；加载失败只留兜底
 * 背景色，不回退到旧的立方体房间（那个盒子的尺度与新场景不兼容）。
 */
function buildPoolEnvScene(sceneId: string): Group {
  const g = new Group()
  g.name = "PoolEnvRoot_" + sceneId
  loadPoolEnvironment(sceneId)
    .then((env) => {
      // v1.15.1：封闭场景整体放大，让相机有空间退后看全桌且不穿墙。
      enlargeIndoorEnv(env)
      g.add(env)
      // v2.0.11：布景真正挂载完成，回放可据此判定开球时机。
      markSceneReady(sceneId)
    })
    .catch((e) => {
      console.warn(
        "[poolenv] 环境加载失败，仅保留兜底背景:",
        (e as Error)?.message
      )
      // 加载失败也标记 ready（兜底背景已生效），避免回放无限等待。
      markSceneReady(sceneId)
    })
  return g
}

/**
 * 室内场景的唯一入口。
 *
 * v1.3.96：`office`（办公室）与 `cybercafe`（网吧）两个场景已下线，室内只剩
 * `room` 一种。保留 switch 结构是为了将来再加室内场景时改动最小。
 */
export function buildIndoorScene(sceneId: string): Group | null {
  let g: Group | null
  switch (sceneId) {
    case "room": {
      // v1.7.0：优先用外部资源包的米制房间（泳池房：地板/墙/窗景/家具/
      // 吊灯全套），异步到达后挂进这个空组；加载失败才回退程序化房间。
      // 为什么要空组：buildIndoorScene 是同步接口，而 GLB 必须异步加载。
      // 资源到达前画面里只有球桌（几十毫秒），可接受。
      g = new Group()
      g.name = "Room"
      // v1.8.8：优先载资源包新版「现代台球厅」（pool_scene_room.glb，
      // 写实 PBR 家具 + 玻璃吊灯 + 自绘装饰画）。它自带 16 球与球杆，
      // loadPoolEnvironment 会按 Ball_XX / Cue_Placed 规则剔除，只留环境。
      // 失败退回旧 pool_room.glb，再失败才用程序化房间。
      const attach = (env: Group) => {
        // v1.15.1：封闭场景整体放大（新版 room 与旧版回退房间都走这条路径）。
        enlargeIndoorEnv(env)
        g!.add(env)
        // 复用统一的阴影参与规则（地面/顶棚/墙只接收不投影）
        applyIndoorShadows(g!)
        // v2.0.11：布景真正挂载完成，回放可据此判定开球时机。
        markSceneReady("room")
      }
      loadPoolEnvironment("room")
        .then(attach)
        .catch((e) => {
          console.warn(
            "[room] 新版现代台球厅加载失败，回退旧房间:",
            (e as Error)?.message
          )
          loadPoolRoom()
            .then(attach)
            .catch((e2) => {
              console.warn(
                "[room] 旧资源包房间加载失败，回退程序化房间:",
                (e2 as Error)?.message
              )
              g!.add(buildRoom())
              // v2.0.11：程序化房间同步构建完成，同样标记 ready。
              markSceneReady("room")
            })
        })
      return g
    }
    default:
      return null
  }
}

/**
 * v1.3.86：给室内环境的所有构件开启阴影参与。
 *
 * ## 为什么必须开
 *
 * 此前室内环境每个 Mesh 都是 `castShadow = false` + `receiveShadow = false`。
 * 后果是**球桌不会在地面留下阴影**、家具不会在地面留下阴影、地面也不接收
 * 任何阴影 —— 画面因此缺失最重要的空间纵深线索：**接地感**。桌子看起来是
 * 「飘」在地面上的，所有物件都像贴片。这是用户反馈「还是以前版本糟糕的
 * 情况」「像 2d 场景」的关键成因之一（另一条是光照 90% 由环境光主导）。
 *
 * ## 为什么要在这里统一设置，而不是逐个 Mesh 改
 *
 * 室内场景由 `buildRoom` 拼装，内部另有 `IndoorBuilder.mesh()`、
 * `buildIndoorFloor/Walls/Ceiling` 等多个出口。逐个改要动 5~6 处，且
 * **将来新增室内场景极易漏**。这里在唯一出口
 * 上递归一次，覆盖全部既有与未来构件。
 *
 * ## 例外：地面与天花板只「接收」不「投影」
 *
 * - **地面**（`IndoorFloor`）：不投影。地面法线朝上、自身就在最底部，
 *   投影只会给自己投出无意义的自阴影（shadow acne 的主要来源）。
 * - **天花板**（`Ceiling`）：不投影。它在所有物体上方，向下投影会把整个
 *   房间罩在阴影里（方向光从上方来，天花板正好挡住），画面会直接变黑。
 *
 * 这两类都**接收**阴影（天花板接收不到实际光源方向的投影，但显式打开
 * 不影响正确性，且保持语义一致）。
 */
function applyIndoorShadows(g: Group) {
  /**
   * v2.9.0：GLB 布景的网格名是材质/节点名（MAT_Floor / MAT_Wall / MAT_CeilingPaint /
   * hanging_picture_frame_01 / modern_ceiling_lamp_01_glass / solid_batch …），
   * 旧判据只认 "IndoorFloor"/"Ceiling"/"IndoorWalls"，于是天花板、墙面、挂画、
   * 吊灯全部成了投影体 —— 方向光被天花板挡出一大片斜切暗区、挂画/钟在墙上
   * 投出黑斑。这里按名字排除结构件与壁挂/吊顶装饰，只让家具/摆件投影。
   */
  const NON_CAST_RE =
    /floor|wall|wain|plaster|shell|ceil|ground|rug|lattice|paper|skirting|plank|crown|rail|skirt|beam|clock|picture|frame|artwork|lamp|globe|solid_batch/i
  g.traverse((o) => {
    const m = o as Mesh
    if (!(m as unknown as { isMesh?: boolean }).isMesh) return
    const n = m.name || ""
    const isFloor = n === "IndoorFloor" || /^MAT_Floor$/i.test(n)
    const isCeiling = n === "Ceiling" || /ceil/i.test(n)
    const isWall = n === "IndoorWalls" || /^MAT_Wall$/i.test(n)
    /**
     * v1.3.96：墙**不接收**阴影。
     * 球桌/家具会把方向光挡在背墙上，投出一条参考图里没有的暗带，
     * 让米黄墙出现不自然的竖向明暗。墙的立体感交给烘焙光照（AMB+灯池）
     * 就够了，接地感由「地面接收阴影」单独负责。
     *
     * v1.3.98：地面也**不接收**实时阴影 —— 低仰角方向光下地板的阴影采样
     * 沿阴影贴图纹素网格出波浪状 acne（normalBias/radius 调不掉，A/B 探针
     * 实锤）。参考图的桌影/家具影本就是弥散软影，已改为在 roomFloor 顶点色
     * 里直接烘焙（blob 系列，方向与实时灯一致），实时阴影只负责家具/桌体
     * 自身的明暗。
     *
     * v2.9.0：GLB 布景的地板（MAT_Floor）要接收阴影，否则家具/球桌投影全丢；
     * 上面那段「地面不接收」只适用于程序化 IndoorFloor。
     */
    m.receiveShadow = !(isWall || isCeiling) && (!isFloor || /^MAT_Floor$/i.test(n))
    m.castShadow = !(isFloor || isCeiling || NON_CAST_RE.test(n))
  })
}

export {
  CAMERA_CEILING_Z,
  ENV_SPECS,
  GROUND_Z,
  INDOOR_CEIL_Z,
  enlargeIndoorEnv,
  getEnvSpec,
  isSceneEnvironmentReady,
  markSceneReady,
} from "./sceneenv/spec"
export type { EnvSpec } from "./sceneenv/spec"
export { bakeVertices, setEnvFogEnabled } from "./sceneenv/bake"
export { INDOOR_ENLARGE } from "./roomscale"
