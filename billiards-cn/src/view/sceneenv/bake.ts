/**
 * 顶点色烘焙、环境材质与解析式 AO 工具。
 *
 * 3D 环境搭建（Request D-v3 / D-v4）拆分子模块之一；对外入口见 ../sceneenvironment.ts。
 */

import {
  BufferAttribute,
  BufferGeometry,
  Color,
  MeshBasicMaterial,
  MeshStandardMaterial,
  SRGBColorSpace,
  Vector3,
} from "three"
import { ROOM_FLOOR_Z } from "./spec"

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
  return t * t * (3 - 2 * t)
}

/**
 * 把一批带顶点色的几何体合并成一个（v1.3.63）。
 *
 * 森林的树干柱廊有上百根柱子 —— 每根一个 Mesh 就是上百个 draw call，
 * 移动端帧率直接崩。InstancedMesh 能省 draw call，但它的 instanceColor
 * 与 vertexColors 是相乘关系、且都在线性空间，没法像顶点色那样精确
 * 控制「每根柱子的明暗 × 色调」。合并几何体则两者兼得：一个 draw call，
 * 顶点色完全可控。
 *
 * 要求所有输入几何体都有 position / normal / color 属性且非索引。
 *
 * v1.3.84j：新增 `opts.uv` —— 合并时一并搬运 uv 属性。
 * 环境物体挂细节贴图时，`map` 必须有 uv 才能采样；原来这个函数只搬
 * position/normal/color，合并后 uv 就丢了，贴图会失效。默认 false，
 * 现有调用行为完全不变。
 * 注意：开启时**每个**输入几何体都必须带 uv，否则跳过该属性并保持不合并 uv。
 */
export function mergeColored(
  geos: BufferGeometry[],
  opts?: { uv?: boolean }
): BufferGeometry {
  // v1.3.89c：防御性展开 index（现有调用方在 push 前已自行 toNonIndexed，
  // 这里兜底防直传 indexed 件撕裂 —— 机制同 mergePlain 注释）。
  const flat = geos.map((g) => {
    const ni = g.index ? g.toNonIndexed() : g
    if (ni !== g) g.dispose()
    return ni
  })
  let total = 0
  for (const g of flat) total += g.attributes.position.count
  const wantUv = opts?.uv === true && flat.every((g) => !!g.attributes.uv)
  const pos = new Float32Array(total * 3)
  const nrm = new Float32Array(total * 3)
  const col = new Float32Array(total * 3)
  const uv = wantUv ? new Float32Array(total * 2) : null
  let o = 0
  for (const g of flat) {
    const p = g.attributes.position.array as Float32Array
    const n = g.attributes.normal.array as Float32Array
    const c = g.attributes.color.array as Float32Array
    pos.set(p, o * 3)
    nrm.set(n, o * 3)
    col.set(c, o * 3)
    if (uv) {
      uv.set(g.attributes.uv.array as Float32Array, o * 2)
    }
    o += g.attributes.position.count
    g.dispose()
  }
  const out = new BufferGeometry()
  out.setAttribute("position", new BufferAttribute(pos, 3))
  out.setAttribute("normal", new BufferAttribute(nrm, 3))
  out.setAttribute("color", new BufferAttribute(col, 3))
  if (uv) out.setAttribute("uv", new BufferAttribute(uv, 2))
  return out
}

/**
 * 给一个几何体烘焙「显示空间」的顶点色。
 *
 * 室内场景没有开启真实太阳/半球光，环境物体必须自己算完光照写进顶点色，
 * 配 MeshBasicMaterial + toneMapped=false 所见即所得。
 *
 * @param base  基色回调：拿到法线 z 分量与顶点索引，写线性工作空间的反照率
 * @param post  可选：光照算完后的后处理，直接在**显示空间**改 rgb
 *              （大气透视必须在这里做）
 */
export function bakeVertices(
  geo: BufferGeometry,
  shade: { AMB: number[]; SUN: number[]; GAMMA: number },
  bakeSun: number[],
  base: (out: Color, nz: number, i: number) => void,
  post?: (rgb: number[], i: number) => void
): void {
  geo.computeVertexNormals()
  const nrm = geo.attributes.normal
  const n = geo.attributes.position.count
  const colors = new Float32Array(n * 3)
  const tmp = new Color()
  const rgb: number[] = [0, 0, 0]
  const [sx, sy, sz] = bakeSun
  for (let i = 0; i < n; i++) {
    /**
     * v1.3.84h：法线 NaN 兜底。
     *
     * `computeVertexNormals()` 对退化三角形（坐标重合，如 RingGeometry /
     * CircleGeometry 的闭合圆心）会算出 0 长度法线 → NaN。NaN 一旦流入
     * `nz` 会同时污染光照项与顶点色，且写进 normal 属性后真机 WebGL 可能
     * 直接抛错（与 v1.3.84f 空几何体闪退同源）。
     * 这里对读到的法线逐分量校验，非法则退化为「朝上」——对贴地标线而言
     * 正是正确朝向，观感零影响。
     */
    let nx = nrm.getX(i)
    let ny = nrm.getY(i)
    let nz = nrm.getZ(i)
    if (!Number.isFinite(nx) || !Number.isFinite(ny) || !Number.isFinite(nz)) {
      nx = 0
      ny = 0
      nz = 1
      // 回写：把修复后的法线写回属性，避免 NaN 残留在 normal 里。
      nrm.setXYZ(i, nx, ny, nz)
    }
    base(tmp, nz, i)
    const nd = Math.max(0, nx * sx + ny * sy + nz * sz)
    const ndc = Math.pow(nd, shade.GAMMA)
    rgb[0] = SRGBToDisplay(tmp.r) * (shade.AMB[0] + shade.SUN[0] * ndc)
    rgb[1] = SRGBToDisplay(tmp.g) * (shade.AMB[1] + shade.SUN[1] * ndc)
    rgb[2] = SRGBToDisplay(tmp.b) * (shade.AMB[2] + shade.SUN[2] * ndc)
    if (post) post(rgb, i)
    tmp.setRGB(
      Math.min(1, Math.max(0, rgb[0])),
      Math.min(1, Math.max(0, rgb[1])),
      Math.min(1, Math.max(0, rgb[2])),
      SRGBColorSpace
    )
    colors[i * 3] = tmp.r
    colors[i * 3 + 1] = tmp.g
    colors[i * 3 + 2] = tmp.b
  }
  geo.setAttribute("color", new BufferAttribute(colors, 3))
  // 若上面回写过被修复的法线，标记更新，确保上传到 GPU 的是干净数据
  nrm.needsUpdate = true
}

/**
 * 环境物体统一材质。
 *
 * v1.3.85：新增可选 `pbr` 参数，实现**按场景分流**。
 *
 * 背景：顶点色是 CPU 侧烘焙好的「最终显示色」（`bakeIndoor` / `bakeVertices`
 * 用 `tmp.setRGB(..., SRGBColorSpace)` 转成**线性 albedo** 后写入 `color`
 * 属性）。three 的 `vertexColors` 路径**不对顶点色做 sRGB 解码**
 * （`color_vertex.glsl.js` 只有 `vColor.rgb *= color`，解码只存在于贴图
 * 路径），所以属性里的线性值可以直接喂给 PBR。
 *
 * 而 `MeshBasicMaterial` 把顶点色**原样喷到屏幕**，完全不参与光照计算
 * —— 这正是「画面像色块平涂、没有立体感」的根因。
 *
 * ⚠️ 为什么必须传参分流、不能全局换：
 * 景内太阳光与半球光都隐藏，环境物体**只吃** view.ts 里那盏
 * `AmbientLight(0x009922, 0.3)`（绿、强度 0.3）。全局换 PBR 会让它们整体
 * 变暗约九成并染绿。所以默认行为保持 basic 不变，只有显式传 `pbr` 的调用点
 * （室内场景）才升级。
 *
 * 「零变形」约束：PBR 的 `BRDF_Lambert` 带 1/π，要让改造后亮度与改造前
 * （直接输出顶点色）一致，需满足 `ambient + Σ dir·max(0,N·L) = π`。
 * 光照参数见 view.ts 的 indoorAmb / indoorDir。
 */
/**
 * v1.3.94：环境材质是否参与 scene.fog。
 *
 * 让环境材质跟随场景的 `spec.fog`：有雾的场景环境物体一起受雾，形成统一的
 * 大气透视；无雾场景保持 `fog:false`。当前所有在售场景的 `spec.fog` 都是
 * null，因此该标志实际不产生视觉差异，保留是为了让场景表仍可声明雾。
 *
 * 由 View.applyScene() 在切场景时设置。默认 true 与 Three.js 语义一致。
 */
export let envFogEnabled = true

/** 由 View.applyScene() 调用：切换环境材质的雾参与状态。 */
export function setEnvFogEnabled(enabled: boolean): void {
  envFogEnabled = enabled
}

export function envMaterial(pbr?: {
  roughness?: number
  metalness?: number
}): MeshBasicMaterial | MeshStandardMaterial {
  if (!pbr) {
    return new MeshBasicMaterial({
      vertexColors: true,
      toneMapped: false,
      fog: envFogEnabled,
    })
  }
  return new MeshStandardMaterial({
    vertexColors: true,
    // 材质基色保持默认白：顶点色已是最终 albedo，再乘个底色会二次压暗
    roughness: pbr.roughness ?? 0.9,
    metalness: pbr.metalness ?? 0,
    // NoToneMapping 下与 true 等效；保留是为了防止将来被误共享进 ACES 场景
    toneMapped: false,
    fog: envFogEnabled,
  })
}

/** 线性工作空间分量 → 显示空间（sRGB 传递函数的正变换） */
export function SRGBToDisplay(c: number): number {
  const v = Math.min(1, Math.max(0, c))
  return v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055
}

export interface IndoorLamp {
  pos: number[]
  /**
   * 距离 ≤ near 全亮，≥ far 只剩 floor —— 模拟吊灯的光池衰减。
   *
   * ⚠️ v1.3.85：`far` 必须收在**真实光池尺度**内（2~4m），否则 `att` 在
   * 全房间都接近 1.0，衰减形同虚设 → 整面墙均匀受光 → 平涂色块。
   * v1.3.94：已按本约束改到 3.6~3.8m（此前注释写了要求但数值仍是
   * room 10.5，与实际不符）。
   */
  near: number
  far: number
  floor: number
}

export interface IndoorPalette {
  name: string
  AMB: number[]
  SUN: number[]
  GAMMA: number
  lamps: IndoorLamp[]
  /** 地面反弹光：按 max(0,−nz) 补一点，免得家具下沿死黑 */
  bounce: number[]
  /** 大气透视（室内也有）：远处墙角轻微退色，把层次拉开 */
  haze: { color: number[]; start: number; end: number; max: number }
  floor: (out: Color, x: number, y: number, r: number) => void
  wall: (out: Color, s: number, u: number, onX: boolean) => void
  ceil: (out: Color, x: number, y: number) => void
}

/** 0~1 的确定性散列（给每块地板/墙板一个稳定的随机色差） */
export function hash2(i: number, j: number): number {
  const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453
  return s - Math.floor(s)
}

/* ══════════════════════════════════════════════════════════════════════
 * v1.3.85：环境遮蔽（AO）—— 室内立体感的真正来源
 *
 * 【为什么需要】
 * 此前 `bakeIndoor` 的光照项只与**法线方向**有关（N·L 和距离衰减）。
 * 同一个盒面的所有顶点法线完全相同 → 算出同一个色值 → 整面一个颜色，
 * 这就是家具像「色块剪纸」的根本原因。
 *
 * 【为什么细分没用（已验证）】
 * 曾给 boxGeo 加 1~4 段面内细分，期望靠「顶点更多」出现渐变 ——
 * 实测逐像素无差异。因为 N·L 只看法线方向，同面法线相同，细分后
 * 每个顶点的光照值依旧相同。顶点数不是瓶颈，**光照模型才是**。
 *
 * 【AO 为什么有效】
 * AO 取决于**顶点位置在世界中的空间关系**（周围有没有别的面挡着），
 * 同面的不同顶点位置不同 → AO 不同 → 面内自然出现明暗渐变。
 * 墙角、家具贴地处、物体相接处会自然变暗，立体感由此产生。
 * ══════════════════════════════════════════════════════════════════════ */

/**
 * 轻量 AO 采样器：把场景几何灌进一个 XY 空间网格，逐顶点向上半球
 * 打若干条射线，统计被挡比例。
 *
 * 选择「向上半球」而非全球：室内光主要来自上方吊灯与顶棚反射，
 * 顶点上方被遮挡才是视觉上「暗」的主因。这既是物理近似，也能把
 * 采样数压到很低（8 条/顶点），保证构建耗时可控。
/**
 * 室内环境遮蔽（AO）上下文 —— v1.3.85。
 *
 * 【为什么需要 AO】
 * `bakeIndoor` 的光照项只与**法线方向**有关（`N·L` 与到灯的距离衰减）。
 * 同一个盒面的所有顶点法线完全相同 → 算出同一个色值 → 整面一个颜色。
 * 这就是家具像「色块剪纸」、画面像平涂的根本原因。
 *
 * 【为什么「加细分」没用（已实测否定）】
 * 曾给 boxGeo 加 1~4 段面内细分，期望顶点更多就有渐变 —— 实测逐像素
 * 无差异。因为 N·L 只看法线方向，同面法线相同，细分后每个顶点算出的
 * 光照值依旧相同。**瓶颈不是顶点数，是光照模型。**
 *
 * 【AO 为什么能解决】
 * AO 取决于**顶点位置**（离墙多近、上方是否被家具压住），与法线无关。
 * 同一面的不同顶点位置不同 → 遮蔽率不同 → 面内自然出现明暗渐变。
 * 墙角、家具贴地处、物体相接处自然变暗，立体感由此而来。
 *
 * 【实现选择：解析式而非光线投射】
 * 曾写过一个基于空间网格 + Möller–Trumbore 射线求交的采样器（约 170 行），
 * 但它要求「先收集全场景几何、再统一烘焙」，与现有流式构建顺序冲突，
 * 反而引入了脆弱的两遍耦合。改为**解析式**：直接按「顶点与房间六面体
 * 的贴近度」算遮蔽。房间是规整长方体，这个近似与真实 AO 高度吻合，
 * 且零顺序依赖、零额外内存。
 */
export interface AoCtx {
  /** 房间半宽（X 方向，到墙面距离） */
  hx: number
  /** 房间半长（Y 方向） */
  hy: number
  /** 地板高度 */
  floorZ: number
  /**
   * 遮蔽影响范围（米）。顶点离墙面/地板在这个距离内开始变暗，
   * 越近越暗 —— 这就是「墙角发暗」的物理来源。
   */
  reach: number
  /** 遮蔽强度 0~1 */
  strength: number
  /** 纵向遮蔽：顶棚对家具上沿的压暗（0 = 关闭） */
  ceilBias: number
}

/**
 * 解析式遮蔽率 0~1（0 = 开阔、1 = 完全贴角）。
 *
 * 三个来源相加后 clamp：
 *   1. 侧向贴墙：min(离四面墙的距离) 越小越暗；
 *   2. 贴地：离地板越近越暗（物体与地面的接触阴影）；
 *   3. 纵向：越靠近顶棚越暗（顶棚对高处家具的压暗）。
 *
 * ⚠️ 与法线无关 —— 这正是它能为「同一个面」产生渐变的原因。
 */
export function aoFactor(
  px: number,
  py: number,
  pz: number,
  nz: number,
  ao: AoCtx
): number {
  // 朝上的面豁免：地板/桌面朝上，上方开阔本就不该被遮蔽。
  // 强行压暗会让地面出现脏斑。
  const expose = 1 - Math.max(0, nz)
  if (expose <= 0) return 0

  // 1. 侧向贴墙
  const dx = ao.hx - Math.abs(px)
  const dy = ao.hy - Math.abs(py)
  const dWall = Math.min(dx, dy)
  const wallO = 1 - smoothstep(0, ao.reach, dWall)

  // 2. 贴地（只对非朝下的面生效，朝下的面由 bounce 项补偿）
  const dFloor = pz - ao.floorZ
  const floorO = 1 - smoothstep(0, ao.reach * 0.7, dFloor)

  // 3. 纵向（靠近顶棚）
  const ceilO = ao.ceilBias > 0 ? smoothstep(1.6, 2.85, pz) * ao.ceilBias : 0

  const o = Math.max(0, Math.min(1, wallO + floorO + ceilO))
  return o * ao.strength * expose
}

/** 各室内场景共用的 AO 参数（reach 按房间尺度 12×8×3 取值） */
export const INDOOR_AO: AoCtx = {
  hx: 6,
  hy: 4,
  /**
   * v1.3.97：−0.207 → ROOM_FLOOR_Z(−0.804)。
   * 旧值是 v1.3.95 地坪下沉前的遗物 —— 家具按旧地坪 z≈0 摆时它“碰巧”
   * 让贴地 AO 落在家具中部；本版家具已真正落地（以 ROOM_FLOOR_Z 为基线），
   * AO 的贴地压暗必须跟着对齐，否则家具底部接触阴影错位。
   */
  floorZ: ROOM_FLOOR_Z,
  reach: 1.0,
  strength: 0.55,
  ceilBias: 0.15,
}

/**
 * 给一个几何体烘焙室内光照。
 *
 * 与户外地形的 `bakeVertices` 同一套显示空间模型（out = albedo × 光照），
 * 区别只有两点：
 *   1. 光源是**吊灯点光**而非平行光 —— 平行光打在水平地面上处处一样亮，
 *      室内会平得像一张贴图；点光才能形成「桌边亮、墙根暗」的光池。
 *   2. 多一项地面反弹光，家具下沿不至于死黑。
 *
 * v1.3.85 新增第 3 项：**环境遮蔽（AO）**。这是室内立体感的真正来源 ——
 * 详见 AoCtx 的注释。`ao` 缺省（undefined）时行为与改造前**逐像素
 * 一致**，保证范围外场景不受影响。
 */
export function bakeIndoor(
  geo: BufferGeometry,
  pal: IndoorPalette,
  albedo: (out: Color, p: Vector3, i: number) => void,
  post?: (rgb: number[], p: Vector3, i: number) => void,
  ao?: AoCtx
): void {
  geo.computeVertexNormals()
  const pos = geo.attributes.position
  const nrm = geo.attributes.normal
  const n = pos.count
  const colors = new Float32Array(n * 3)
  const tmp = new Color()
  const P = new Vector3()
  const rgb = [0, 0, 0]
  const { AMB, SUN, GAMMA, bounce } = pal
  for (let i = 0; i < n; i++) {
    P.fromBufferAttribute(pos, i)
    albedo(tmp, P, i)
    /**
     * v1.3.85：法线 NaN 兜底（照抄 bakeVertices 的同名处理）。
     *
     * `computeVertexNormals()` 对退化三角形会算出 0 长度法线 → NaN。
     * 此前 `MeshBasicMaterial` 不用法线，NaN 只污染顶点色且被
     * `Math.min(1, Math.max(0, NaN))` 的 NaN 传播掩盖；**换成 PBR 后
     * 法线直接进 `dot(N, L)`，NaN 会让整个三角形黑掉或闪白**。
     * 这里失效时退化为「朝上」（室内墙面/地面出现退化面时是合理近似）。
     */
    let nx = nrm.getX(i)
    let ny = nrm.getY(i)
    let nz = nrm.getZ(i)
    if (!Number.isFinite(nx) || !Number.isFinite(ny) || !Number.isFinite(nz)) {
      nx = 0
      ny = 0
      nz = 1
      nrm.setXYZ(i, nx, ny, nz)
    }
    let lr = AMB[0]
    let lg = AMB[1]
    let lb = AMB[2]
    for (let k = 0; k < pal.lamps.length; k++) {
      const lp = pal.lamps[k]
      const dx = lp.pos[0] - P.x
      const dy = lp.pos[1] - P.y
      const dz = lp.pos[2] - P.z
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1
      const nd = Math.max(0, (nx * dx + ny * dy + nz * dz) / d)
      const att =
        lp.floor + (1 - lp.floor) * (1 - smoothstep(lp.near, lp.far, d))
      const ndc = Math.pow(nd, GAMMA) * att
      lr += SUN[0] * ndc
      lg += SUN[1] * ndc
      lb += SUN[2] * ndc
    }
    const up = Math.max(0, -nz)
    lr += bounce[0] * up
    lg += bounce[1] * up
    lb += bounce[2] * up

    /**
     * v1.3.85：环境遮蔽（AO）—— 室内立体感的来源。
     *
     * 此前光照项只与**法线方向**有关（N·L），同一盒面的顶点法线全同 →
     * 整面一个色值 → 家具像色块剪纸。AO 取决于**顶点位置的空间关系**
     * （上方有没有别的面挡着），同面不同位置 → 遮蔽率不同 → 面内出现
     * 渐变。墙角、家具贴地处、物体相接处自然变暗。
     *
     * 只对**非朝上**的面生效：朝上的面（地板/桌面）上方开阔，本就不该
     * 被遮蔽，强行压暗会让地面出现脏斑。`1 - max(0,nz)` 在水平面上为 1、
     * 在朝上的面上为 0，正好实现这个豁免。
     */
    if (ao) {
      const k = 1 - aoFactor(P.x, P.y, P.z, nz, ao)
      lr *= k
      lg *= k
      lb *= k
    }

    rgb[0] = SRGBToDisplay(tmp.r) * lr
    rgb[1] = SRGBToDisplay(tmp.g) * lg
    rgb[2] = SRGBToDisplay(tmp.b) * lb
    if (post) post(rgb, P, i)
    const r = Math.sqrt(P.x * P.x + P.y * P.y)
    const hz = pal.haze.max * smoothstep(pal.haze.start, pal.haze.end, r)
    if (hz > 0) {
      rgb[0] += (pal.haze.color[0] - rgb[0]) * hz
      rgb[1] += (pal.haze.color[1] - rgb[1]) * hz
      rgb[2] += (pal.haze.color[2] - rgb[2]) * hz
    }
    tmp.setRGB(
      Math.min(1, Math.max(0, rgb[0])),
      Math.min(1, Math.max(0, rgb[1])),
      Math.min(1, Math.max(0, rgb[2])),
      SRGBColorSpace
    )
    colors[i * 3] = tmp.r
    colors[i * 3 + 1] = tmp.g
    colors[i * 3 + 2] = tmp.b
  }
  geo.setAttribute("color", new BufferAttribute(colors, 3))
}
