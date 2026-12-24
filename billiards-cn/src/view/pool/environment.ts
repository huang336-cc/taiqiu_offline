import { INDOOR_ENLARGE } from "../roomscale"
import { Box3, BufferAttribute, Color, Group, Mesh } from "three"
import {
  BASE,
  loader,
  mergeByMaterial,
  mergeSolidToVertexColors,
} from "./gltf-kit"

/* ══════════════════════════════════════════════════════════════════════
 * v1.8.0 · 三个新环境场景（茶室 / 细胞培养舱 / 巨型种子胚囊）
 *
 * 三个 GLB 都是「不含球桌」的纯环境，叠加到常驻球桌上；材质几乎全是
 * 纯色 PBR，正好复用 loadPoolRoom 的顶点色批处理，把上百个网格压到
 * 个位数的 draw call。接入时要处理三件资源包特有的问题：
 *
 *  1. **seed 自带 16 颗摆球与一根球杆**（预览器用的静止道具）。游戏里
 *     已有物理球和随击球动作的球杆，不剔除会看到两套球叠在一起。
 *  2. **保护柱净空**：俯视相机在 z=5.36、fov 20°，可见范围只有
 *     3.361×1.890 m；资源包预览器用 clearPlayView() 把装饰整簇外推。
 *     这里把台面正上方柱状区域内的低空装饰直接丢弃，高位装饰收进
 *     CeilingGroup（俯视自动隐藏、普通机位仍可见），保证两种机位都不挡球。
 *  3. **顶棚 / 囊膜 / 环形肋条**：z 上限远高于层高，俯视会整片糊在
 *     镜头前，一律归入 CeilingGroup。
 * ══════════════════════════════════════════════════════════════════════ */

export const ENV_FILES: Record<string, string> = {
  // v1.8.8：room 也从旧 pool_room.glb（房间与家具）升级为资源包新版
  // 「现代台球厅」全场景 —— 自带 16 球 + 球杆，由下面的剔除规则清掉，
  // 只留家具 / 玻璃吊灯 / 装饰画，球桌依旧用游戏自己的常驻桌。
  room: "pool_scene_room.glb",
  tea: "pool_scene_tea.glb",
  cell: "pool_env_cell.glb",
  seed: "pool_env_seed.glb",
  // v1.14.0：资源包「极简」空房间（min）。资源包里游戏唯一尚未接入的
  // 环境场景 —— 米色墙 + 木地板 + 单吊灯 + 护墙板，纯净视线不抢球桌。
  // 同样自带 16 球 + 球杆，由 loadPoolEnvironment 的 Ball_XX / Cue_Placed
  // 规则剔除，只留墙 / 地 / 顶 / 护墙板 / 吊灯。
  min: "pool_scene_min.glb",
}

export const envPromises = new Map<string, Promise<Group>>()

/** 台面保护柱半宽 / 半深（俯视可见半宽 1.68/0.945，另留余量） */
export const PLAY_COL_X = 2.0

export const PLAY_COL_Y = 1.35

/** 高于此 z 的装饰归入 CeilingGroup，俯视隐藏 */
export const OVERHEAD_Z = 0.9

/** clone 网格几何、归一化属性集合、烘入世界矩阵（合并前置步骤）。 */
export function normalizeGeo(m: Mesh): any {
  const g = m.geometry.clone()
  for (const attr of Object.keys(g.attributes)) {
    if (attr !== "position" && attr !== "normal" && attr !== "uv") {
      g.deleteAttribute(attr)
    }
  }
  if (!g.attributes.normal) g.computeVertexNormals()
  if (!g.attributes.uv) {
    const n = g.attributes.position.count
    g.setAttribute("uv", new BufferAttribute(new Float32Array(n * 2), 2))
  }
  g.applyMatrix4(m.matrixWorld)
  return g
}

/** 把材质的 Base Color 烘进顶点色，供 mergeSolidToVertexColors 合成。 */
export function bakeVertexColor(g: any, mat: any): void {
  const n = g.attributes.position.count
  const col = new Float32Array(n * 3)
  const c = mat?.color ?? new Color(0xffffff)
  for (let i = 0; i < n; i++) {
    col[i * 3] = c.r
    col[i * 3 + 1] = c.g
    col[i * 3 + 2] = c.b
  }
  g.setAttribute("color", new BufferAttribute(col, 3))
}

/**
 * 带贴图 / 半透明 / 自发光的材质不能进顶点色批处理（会丢 alpha 与
 * emissive），按材质合并保留；其余纯色件走批处理。
 */
export function isSpecialMaterial(mat: any): boolean {
  if (!mat) return true
  if (mat.map || mat.normalMap || mat.roughnessMap || mat.metalnessMap)
    return true
  if (mat.transparent || (typeof mat.opacity === "number" && mat.opacity < 1)) {
    return true
  }
  const e = mat.emissive
  if (e && e.r + e.g + e.b > 0.02) return true
  return false
}

export function assembleEnvPart(
  solidGeos: any[],
  specialRoot: Group,
  name: string
): Group {
  const out = new Group()
  out.name = name
  const merged = mergeByMaterial(specialRoot)
  while (merged.children.length) out.add(merged.children[0])
  const solid = mergeSolidToVertexColors(solidGeos)
  if (solid) out.add(solid)
  return out
}

/** 加载并预处理一个新环境场景（首次调用后按 id 缓存 Promise）。 */
/**
 * v1.15.4：地板贴图重铺比例表 —— 键是材质名，值是「一张贴图在**原始坐标系**
 * 里覆盖多少米」。
 *
 * 病灶：这些 GLB 的地板都是一个 4 顶点 quad，uv 直接铺满 [0,1]，于是整张
 * 1K 贴图被拉伸铺到 8.6×6.9m 上。茶室那张人字砖贴图里约 10 块砖 → 一块砖
 * 近 0.9m，再乘 INDOOR_ENLARGE(1.4) 就是 1.2m，几乎顶半张球桌长（用户实机
 * 截图反馈「一块地板砖快等于半个球桌长度」）；木地板同理，一条板宽 1.7m。
 *
 * 取值依据（按放大 1.4 倍后的世界尺寸标定，除以 1.4 折回原始坐标系）：
 *   - MAT_TeaFloor 人字砖：贴图内约 10 块砖 → 目标砖长 0.20m
 *       period = 0.20 × 10 / 1.4 ≈ 1.43m
 *   - MAT_Floor 木地板：贴图内约 6 条板 → 目标板宽 0.28m（再窄会糊成一片）
 *       period = 0.28 × 6 / 1.4 = 1.20m
 */
export const FLOOR_UV_PERIOD_M: Record<string, number> = {
  MAT_TeaFloor: 1.43,
  MAT_Floor: 1.2,
}

/**
 * v1.20.10：极简房间的木地板单独标定。
 *
 * pool_scene_min.glb 的木地板贴图里是「横向 8 条板宽 × 纵向 2 个板长」，
 * 原 retile 把贴图纵向（板长方向）映射到房间 Y。默认机位下板缝全部朝
 * 画面深处延伸，端头接缝被透视压没，看起来就是一条木板从球桌一直铺到墙根，
 * 不符合常理。极简场景单独做两件事：
 *   ① uv 转 90°，板长方向改为沿球桌长边（X），端头接缝进入视野；
 *   ② 周期从 1.2m 收到 0.9m —— 放大 1.4 倍后单板长约 0.9/2×1.4 ≈ 0.63m、
 *      板宽约 0.9/8×1.4 ≈ 0.16m，是常见实木地板的比例。
 * 茶室与其它场景的 MAT_Floor 保持原参数不变。
 */
export const MIN_FLOOR_PERIOD_M = 0.9

/**
 * 按真实世界尺寸把地板 uv 平铺若干次。
 *
 * 注意：这些 GLB 的 uv **不是** [0,1] —— 实测 TeaFloor 的 u/v 跨度约 3.3/2.75，
 * 也就是说模型里本来就重复了 3 次多。所以不能直接 `uv *= k`，必须先用现有
 * 跨度反推「一张贴图当前覆盖多少米」，再按目标周期换算缩放比。
 *
 * x/y 分别换算：贴图原本在 8.6×6.9 的地面上就被拉伸了约 4%，分开算才能让
 * 砖恢复成正方形。缩放后把 uv 平移到从 0 起，保证四边落在整块砖上。
 */
export function retileFloorUv(
  g: any,
  box: any,
  period: number,
  label = "",
  rotate90 = false
): void {
  const uv = g.attributes?.uv
  if (!uv) return
  const sx = box.max.x - box.min.x
  const sy = box.max.y - box.min.y
  if (!(sx > 0.1) || !(sy > 0.1) || !(period > 0.01)) return
  let umin = Infinity,
    umax = -Infinity,
    vmin = Infinity,
    vmax = -Infinity
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i)
    const v = uv.getY(i)
    if (u < umin) umin = u
    if (u > umax) umax = u
    if (v < vmin) vmin = v
    if (v > vmax) vmax = v
  }
  const uSpan = umax - umin
  const vSpan = vmax - vmin
  if (!(uSpan > 0.001) || !(vSpan > 0.001)) return
  // 目标：一张贴图在世界上覆盖 period 米
  const kx = sx / period / uSpan
  const ky = sy / period / vSpan
  for (let i = 0; i < uv.count; i++) {
    const su = (uv.getX(i) - umin) * kx
    const sv = (uv.getY(i) - vmin) * ky
    // rotate90：贴图 u（板宽轴）落到世界 Y，v（板长轴）落到世界 X。
    uv.setXY(i, rotate90 ? sv : su, rotate90 ? su : sv)
  }
  uv.needsUpdate = true
  if (Math.abs(kx - 1) > 0.01 || Math.abs(ky - 1) > 0.01) {
    console.log(
      `[poolenv] 地板重铺 ${label}: ${sx.toFixed(1)}×${sy.toFixed(1)}m ` +
        `×${kx.toFixed(2)}/${ky.toFixed(2)} → 贴图周期 ${period}m`
    )
  }
}

export function loadPoolEnvironment(id: string): Promise<Group> {
  const file = ENV_FILES[id]
  if (!file) return Promise.reject(new Error("[poolenv] 未知场景: " + id))
  const hit = envPromises.get(id)
  if (hit) return hit
  const p = loader()
    .loadAsync(BASE + file)
    .then((gltf) => {
      const src = gltf.scene
      src.scale.setScalar(1)
      src.updateMatrixWorld(true)

      const mainSolid: any[] = []
      const ceilSolid: any[] = []
      const mainSpecial = new Group()
      const ceilSpecial = new Group()

      src.traverse((o) => {
        const m = o as Mesh
        if (!(m as any).isMesh) return
        const mat: any = Array.isArray(m.material) ? m.material[0] : m.material
        const nodeName = String(m.name || "")
        const matName = String(mat?.name || "")

        // 预览器自带的静止摆球 / 球杆，游戏里必须剔除
        if (
          /^(Ball_\d+|Cue_Placed)$/i.test(nodeName) ||
          /SEED_(Ball|Cue)/i.test(matName) ||
          /SEED_(Ball|Cue)/i.test(nodeName)
        ) {
          return
        }

        /**
         * v1.22.9：极简场景剔除墙上三圈装饰横条（Crown 顶线 / Rail 腰线 / Skirt 踢脚线）。
         *
         * 这三组饰条在 pool_scene_min.glb 里是 5cm 厚的薄板条，名字既不含
         * wall/wain 也不含 plank，于是被下面的「非结构件家具」规则按
         * 1/INDOOR_ENLARGE 绕自身包围盒中心缩小 —— 但壳体是整体放大的，
         * 两者叠在一起就错位了：
         *   · Crown（z=2.22）跟着天花板抬到 3.2 左右，自己却停在 2.22 →
         *     变成悬在墙面中上部、两头缩进、拐角处断开的一道黑条；
         *   · Rail（护墙板上沿）被缩到护墙板中间，Skirt 被缩到地板之上。
         * 用户截图里「墙上的 3 个横条」正是这三道错位的残条。
         *
         * 极简场景本身追求纯净背景（米色墙 + 木护墙板），这里直接整圈剔除，
         * 不再保留任何贴墙饰条。
         */
        if (id === "min" && /^(Crown|Rail|Skirt)_/i.test(nodeName)) return

        const box = new Box3().setFromObject(m)
        // 地面 / 墙 / 护墙板 / 壳 / 格栅等基底不参与净空剔除
        const isStructure =
          /floor|wall|wain|plaster|shell|membrane|ceil|cap|ground|rug|lattice|paper|skirting|plank|rib|grille/i.test(
            nodeName + " " + matName
          )
        const inColumn =
          box.max.x > -PLAY_COL_X &&
          box.min.x < PLAY_COL_X &&
          box.max.y > -PLAY_COL_Y &&
          box.min.y < PLAY_COL_Y &&
          box.max.z > -0.75
        const overhead = box.max.z > OVERHEAD_Z
        // 柱内的低空装饰会挡住俯视球桌 → 丢弃；高位装饰交给 CeilingGroup
        if (!isStructure && inColumn && !overhead) return

        const g = normalizeGeo(m)
        /**
         * v1.22.1：家具比例对齐真实球桌。
         *
         * 房间外壳（墙/地/顶/护墙板）由 enlargeIndoorEnv 整体放大 INDOOR_ENLARGE
         * 给相机全桌机位让出空间；但家具跟着放大后，相对真实尺寸的 12 尺斯诺克桌
         * 偏大（用户反馈「室内椅子比斯诺克桌还大」）。这里把非结构件（家具/装饰/
         * 吊灯）按 1/INDOOR_ENLARGE 围绕**自身包围盒中心**缩小：
         *   - 壳体不动 → 相机净空、防穿墙、地板高度全部保持原行为；
         *   - 家具尺寸回到资源包预览器的 1:1 真实比例，与真实球桌协调；
         *   - 中心位置仍在放大后的坐标（贴着外扩的墙），房间显得更宽敞自然。
         *
         * 必须在合并（mergeByMaterial / mergeSolidToVertexColors）**之前**逐件做，
         * 合并后的 batch 已无单件边界，无法再精确缩放。
         */
        const ENV_FURNITURE_FLOOR_Z = -0.8 // 环境 GLB 地板标高（= GROUND_Z）
        if (!isStructure) {
          g.computeBoundingBox()
          const bb = g.boundingBox
          if (bb) {
            const cx = (bb.min.x + bb.max.x) * 0.5
            const cy = (bb.min.y + bb.max.y) * 0.5
            const k = 1 / INDOOR_ENLARGE
            // X/Y 绕单件自身中心缩（保持贴墙位置），Z 绕地坪缩（保证家具不悬空）：
            // 与外层 enlargeIndoorEnv 合成后，家具净尺寸 1:1、底面仍落在 -0.8。
            g.translate(-cx, -cy, -ENV_FURNITURE_FLOOR_Z)
            g.scale(k, k, k)
            g.translate(cx, cy, ENV_FURNITURE_FLOOR_Z)
          }
        }
        // v1.15.4：地板按真实尺寸重铺贴图（详见 FLOOR_UV_PERIOD_M 注释）
        // v1.20.10：极简房间单独收紧周期并把板纹转 90°，见 MIN_FLOOR_PERIOD_M
        const isMinFloor = id === "min" && matName === "MAT_Floor"
        const floorPeriod = isMinFloor
          ? MIN_FLOOR_PERIOD_M
          : FLOOR_UV_PERIOD_M[matName]
        if (floorPeriod) {
          retileFloorUv(
            g,
            box,
            floorPeriod,
            nodeName + "/" + matName,
            isMinFloor
          )
        }
        if (isSpecialMaterial(mat)) {
          const clone = new Mesh(g, m.material)
          clone.name = nodeName
          ;(overhead ? ceilSpecial : mainSpecial).add(clone)
        } else {
          bakeVertexColor(g, mat)
          ;(overhead ? ceilSolid : mainSolid).push(g)
        }
      })

      const out = assembleEnvPart(mainSolid, mainSpecial, "PoolEnv_" + id)
      const ceil = assembleEnvPart(ceilSolid, ceilSpecial, "PoolEnvCeiling")
      const cg = new Group()
      cg.name = "CeilingGroup"
      while (ceil.children.length) cg.add(ceil.children[0])
      out.add(cg)

      // 环境是大面积背景：只接收阴影，不投影（否则 shadow camera 被撑爆）
      out.traverse((o) => {
        const mm = o as Mesh
        if (!(mm as any).isMesh) return
        mm.castShadow = false
        mm.receiveShadow = true
      })
      return out
    })
    .catch((e) => {
      envPromises.delete(id)
      throw e
    })
  envPromises.set(id, p)
  return p
}
