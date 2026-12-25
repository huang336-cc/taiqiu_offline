import { R } from "../../model/physics/constants"
import { getTableSkin, Settings } from "../../utils/settings"
import { textureAnisotropy } from "../../utils/webgl"
import { makeValueNoise2D } from "../../utils/noise"
import {
  BufferAttribute,
  CanvasTexture,
  ClampToEdgeWrapping,
  Color,
  Group,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  Object3D,
  SRGBColorSpace,
  Texture,
  Vector3,
} from "three"
import { BASE, loader, mergeByMaterial } from "./gltf-kit"

/* ══════════════════════════════════════════════════════════════════════
 * v1.8.0 · 写实中式八球桌 pool_table_real_cn8.glb
 *
 * 与 pool_table.glb（程序化重建、Z-up、材质名可换肤）完全不同的另一套
 * 模型：来自 VRChat 中8桌 FBX（MIT），只有 4 个材质、整桌共用一张
 * 1024² albedo 图，而且是 **Y-up**（高度在 Y，短边在 Z）。
 *
 * 三件事必须在接入时一次做对，否则实机就是「球陷进桌面 / 桌子躺倒 /
 * 袋口全错位」：
 *
 *  1. Y-up → Z-up：绕 X 轴 +90°，(x,y,z) → (x, −z, y)。
 *  2. **非均匀缩放**对齐玩区，且必须对齐**台呢内沿**而非整桌外框。
 *     工程物理边界是球心口径 `tableX = R×43`，库边内表面在
 *     `X = tableX + R = R×44`；台呢可见矩形正好覆盖到库边内表面。
 *     所以目标尺寸是 **R×44 / R×22**，不是 R×43 / R×21。
 *  3. 台呢顶面落到 z = −R（球心 z=0、球半径 R 时球底贴台呢），
 *     整桌沿 Z 平移 −(clothTopY + R)。
 *
 * ⚠️ v1.8.0 的教训（v1.8.1 修正）：上面这两个数当时是**硬编码猜的**，
 * 而且猜错了 ——
 *   - 拿 `Plane.001` 的整桌外框 bbox（1.392 / 0.757）当成台呢内沿，
 *     缩放后台呢只剩 2.568×1.328，比物理玩区 2.8825×1.441 小一圈，
 *     球滚到贴库位置时会明显「越出台面」；
 *   - 把库边顶面 y=0.043 当成了台呢顶面，整桌多下移 42mm，球悬空 6.5mm。
 * 现改为**运行时几何自校准**：直接量出模型里「朝上且面积最大」的水平面
 * （= 台呢），用它的高度与半长/半宽反算缩放与平移。模型换代也不会再错。
 * 常量只在量测失败时兜底。
 *
 * 换肤：只有一张 albedo，没有 cloth/wood 材质可写。改为按**颜色分区**
 * 重着色——鲜绿台呢区换 clothColor、棕木纹区换 frameColor，黑/灰/白
 * 的金属件与皮革保持原样；亮度比例保留木纹与台呢的细密明暗。
 * ══════════════════════════════════════════════════════════════════════ */

export const CN8 = {
  FILE: "pool_table_real_cn8.glb",
  /**
   * 兜底常量（量测失败时才用）。实测值：台呢面 y = 0.0012、
   * 台呢半长 1.3214、半宽 0.6861（原始 Y-up 局部坐标）。
   * 注意 0.028/0.043 那两个高度是**库边顶面**，不是台呢。
   */
  CLOTH_TOP_Y: 0.0012,
  CLOTH_HALF_X: 1.3214,
  CLOTH_HALF_Z: 0.6861,
}

/** 台呢量测结果（模型原始 Y-up 局部坐标） */
export interface ClothMeasure {
  topY: number
  halfX: number
  halfZ: number
  /** 球心高度平面上、沿 ±x / ±z 的库边内表面距离（= 球与库边的接触点） */
  wallX: number
  wallZ: number
}

/**
 * 从模型几何里量出「台呢平面」：朝上（法线 ny > 0.9）且面积最大的水平层。
 *
 * 为什么用面积而不是按网格名找：这个 GLB 只有 `Plane.001` / `Cube.017`
 * 两个网格、共用 `Cn9ft_Albedo` 一张贴图，台呢与库边混在同一个 mesh 里，
 * 没有可辨识的命名。面积法对这类「台呢 + 库边 + 桌腿全揉在一起」的
 * FBX 导出件最稳：台呢是整张桌上最大的一块水平面（实测 3.59 m²，
 * 而库边顶面只有 0.86 m²），一抓一个准。
 */
export function measureCloth(src: Group): ClothMeasure {
  src.updateMatrixWorld(true)
  const toLocal = new Matrix4().copy(src.matrixWorld).invert()
  const a = new Vector3()
  const b = new Vector3()
  const c = new Vector3()
  const ab = new Vector3()
  const ac = new Vector3()
  const nrm = new Vector3()
  const mat = new Matrix4()

  /** y(2mm 桶) → 累计面积 */
  const buckets = new Map<number, number>()
  /** 逐三角记录，第二遍挑层用（40k 顶点量级，内存可忽略） */
  const tris: {
    y: number
    x0: number
    x1: number
    z0: number
    z1: number
    area: number
  }[] = []

  src.traverse((o) => {
    const m = o as Mesh
    if (!(m as any).isMesh) return
    const g = m.geometry
    const pos = g.attributes.position as BufferAttribute
    if (!pos) return
    const idx = g.index
    const total = idx ? idx.count : pos.count
    mat.multiplyMatrices(toLocal, m.matrixWorld)
    for (let i = 0; i + 2 < total; i += 3) {
      const i0 = idx ? idx.getX(i) : i
      const i1 = idx ? idx.getX(i + 1) : i + 1
      const i2 = idx ? idx.getX(i + 2) : i + 2
      a.fromBufferAttribute(pos, i0).applyMatrix4(mat)
      b.fromBufferAttribute(pos, i1).applyMatrix4(mat)
      c.fromBufferAttribute(pos, i2).applyMatrix4(mat)
      ab.subVectors(b, a)
      ac.subVectors(c, a)
      nrm.crossVectors(ab, ac)
      const len = nrm.length()
      if (len < 1e-9) continue
      if (Math.abs(nrm.y) / len < 0.9) continue // 非水平面
      const area = len * 0.5
      const y = (a.y + b.y + c.y) / 3
      const k = Math.round(y / 0.002)
      buckets.set(k, (buckets.get(k) || 0) + area)
      tris.push({
        y,
        x0: Math.min(a.x, b.x, c.x),
        x1: Math.max(a.x, b.x, c.x),
        z0: Math.min(a.z, b.z, c.z),
        z1: Math.max(a.z, b.z, c.z),
        area,
      })
    }
  })

  let bestKey = NaN
  let bestArea = -1
  for (const [k, v] of buckets) {
    if (v > bestArea) {
      bestArea = v
      bestKey = k
    }
  }
  const fallback: ClothMeasure = {
    topY: CN8.CLOTH_TOP_Y,
    halfX: CN8.CLOTH_HALF_X,
    halfZ: CN8.CLOTH_HALF_Z,
    // 兜底：没有库边量测值时退化用台呢 bbox（会略偏内，但不至于天差地别）
    wallX: CN8.CLOTH_HALF_X,
    wallZ: CN8.CLOTH_HALF_Z,
  }
  if (!isFinite(bestKey) || bestArea < 0.5) return fallback

  const centerY = bestKey * 0.002
  // 该层 ±3mm 内（台呢可能带极轻微的弧度/倾斜）都算台呢，用面积加权求高度
  let wsum = 0
  let ysum = 0
  let x0 = Infinity
  let x1 = -Infinity
  let z0 = Infinity
  let z1 = -Infinity
  for (const t of tris) {
    if (Math.abs(t.y - centerY) > 0.003) continue
    wsum += t.area
    ysum += t.y * t.area
    x0 = Math.min(x0, t.x0)
    x1 = Math.max(x1, t.x1)
    z0 = Math.min(z0, t.z0)
    z1 = Math.max(z1, t.z1)
  }
  if (wsum <= 0 || !isFinite(x0) || x1 <= x0 || z1 <= z0) return fallback
  const topY = ysum / wsum

  /**
   * 第二遍：在「球心高度」平面上沿四个方向打水平射线，量库边内表面。
   *
   * 为什么不能直接用台呢平面的 bbox：模型的库边是**带斜度的包裹结构**，
   * 台呢平面一直延伸到库边底下，真正的「球能碰到的那面墙」比台呢平面
   * 边界内缩约 10cm。用台呢 bbox 去对齐物理边界，球心到达 tableX 时
   * 球已经有 2/3 埋在库边里 —— v1.8.0 实机就是这样。
   *
   * 射线高度取 `topY + R`：世界坐标里球心在台呢面之上 R，正好是这个
   * 平面；库边与球的接触点也在这里，所以量到的距离可以直接当边界用。
   * 四条射线都偏移出台面中线（避开中袋开口），取最小值以免打到袋口内壁。
   */
  const rayY = topY + R
  const a3 = new Vector3()
  const b3 = new Vector3()
  const c3 = new Vector3()
  const e1 = new Vector3()
  const e2 = new Vector3()
  const pv = new Vector3()
  const tv = new Vector3()
  const qv = new Vector3()
  const hit = (ox: number, oz: number, dx: number, dz: number): number => {
    let best = Infinity
    src.traverse((o) => {
      const m = o as Mesh
      if (!(m as any).isMesh) return
      const g = m.geometry
      const pos = g.attributes.position as BufferAttribute
      if (!pos) return
      const idx = g.index
      const total = idx ? idx.count : pos.count
      // 统一到 src 局部坐标（与 topY / rayY 同一空间）
      mat.multiplyMatrices(toLocal, m.matrixWorld)
      const e = mat.elements
      const at = (i: number, out: Vector3) => {
        const x = pos.getX(i)
        const y = pos.getY(i)
        const z = pos.getZ(i)
        out.set(
          e[0] * x + e[4] * y + e[8] * z + e[12],
          e[1] * x + e[5] * y + e[9] * z + e[13],
          e[2] * x + e[6] * y + e[10] * z + e[14]
        )
        return out
      }
      for (let i = 0; i + 2 < total; i += 3) {
        at(idx ? idx.getX(i) : i, a3)
        at(idx ? idx.getX(i + 1) : i + 1, b3)
        at(idx ? idx.getX(i + 2) : i + 2, c3)
        e1.subVectors(b3, a3)
        e2.subVectors(c3, a3)
        pv.set(dx, 0, dz).cross(e2)
        const det = e1.dot(pv)
        if (Math.abs(det) < 1e-12) continue
        const invDet = 1 / det
        tv.set(ox - a3.x, rayY - a3.y, oz - a3.z)
        const u = tv.dot(pv) * invDet
        if (u < 0 || u > 1) continue
        qv.crossVectors(tv, e1)
        const vv = (dx * qv.x + dz * qv.z) * invDet
        if (vv < 0 || u + vv > 1) continue
        const t = e2.dot(qv) * invDet
        if (t > 1e-6 && t < best) best = t
      }
    })
    return best
  }
  // 沿 +x / −x（z 偏移 0.30 避开中袋），沿 +z / −z（x 偏移 0.55）
  const hx = Math.min(hit(0, 0.3, 1, 0), hit(0, -0.3, -1, 0))
  const hz = Math.min(hit(0.55, 0, 0, 1), hit(-0.55, 0, 0, -1))

  return {
    topY,
    halfX: (x1 - x0) / 2,
    halfZ: (z1 - z0) / 2,
    wallX: isFinite(hx) ? hx : (x1 - x0) / 2,
    wallZ: isFinite(hz) ? hz : (z1 - z0) / 2,
  }
}

export let realTablePromise: Promise<Group> | null = null

/** 未重着色的原始 albedo，classic 皮肤直接用它 */
export let baseAlbedo: Texture | null = null

export const albedoCache = new Map<string, Texture>()

/**
 * 把整张 albedo 按颜色分区换成当前皮肤色，生成一张 CanvasTexture。
 *
 * 取色空间：ImageData 与皮肤 hex 都是 sRGB 8bit，直接按通道比值算即可；
 * 不能用 three.Color（它把 hex 转成线性空间，乘完会整体偏暗）。
 * 亮度系数 k 由原像素亮度 / 该区域基准亮度得到，木纹、台呢的纹理明暗
 * 因此被完整保留，只是色相跟着皮肤走。
 */
export function recoloredAlbedo(skinId: string): Texture | null {
  if (!baseAlbedo) return null
  const hit = albedoCache.get(skinId)
  if (hit) return hit
  const src = baseAlbedo
  const img = src.image as any
  if (!img || !img.width || typeof document === "undefined") return null
  const cv = document.createElement("canvas")
  cv.width = img.width
  cv.height = img.height
  const ctx = cv.getContext("2d", { willReadFrequently: true })
  if (!ctx) return null
  ctx.drawImage(img, 0, 0)
  const id = ctx.getImageData(0, 0, cv.width, cv.height)
  const d = id.data
  const isClassic = skinId === "classic"
  const ts = getTableSkin(skinId)
  const cr = isClassic ? 1 : (ts.clothColor >> 16) & 255
  const cg = isClassic ? 135 : (ts.clothColor >> 8) & 255
  const cb = isClassic ? 0 : ts.clothColor & 255
  const fr = (ts.frameColor >> 16) & 255
  const fg = (ts.frameColor >> 8) & 255
  const fb = ts.frameColor & 255
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i]
    const g = d[i + 1]
    const b = d[i + 2]
    if (g > r * 1.25 && g > b * 1.25 && g > 45) {
      // 台呢：原始主色约 (1,135,0)，明度全在 G 通道。
      // 工程室内光照偏强（旧程序化桌把 clothColor 乘了 0.46 才压住），
      // 这里给 classic 同样乘 0.55，否则台呢会被洗成荧光绿。
      // 细密确定性颗粒补一点绒面质感，避免整块纯色塑料感。
      const grain = 0.97 + ((((i * 2654435761) >>> 8) & 255) / 255) * 0.06
      const k =
        Math.max(0.3, Math.min(1.7, g / 135)) * (isClassic ? 0.55 : 1) * grain
      d[i] = Math.min(255, cr * k)
      d[i + 1] = Math.min(255, cg * k)
      d[i + 2] = Math.min(255, cb * k)
    } else if (r > g * 1.08 && g > b * 1.15 && r > 45 && b < g * 0.9) {
      // 木框 / 库边木纹：classic 保留原始木纹比例，但整体压成深胡桃木色
      // （参考 ShootersPool 球台的深色上漆木框；原木色在 ACES 下偏浅橙，
      // 与墨绿台呢对比不够「高级」）。
      const lum = r * 0.5 + g * 0.35 + b * 0.15
      if (isClassic) {
        const k = Math.max(0.3, Math.min(1.2, lum / 95))
        d[i] = Math.min(255, 68 * k)
        d[i + 1] = Math.min(255, 40 * k)
        d[i + 2] = Math.min(255, 18 * k)
      } else {
        const k = Math.max(0.28, Math.min(1.9, lum / 95))
        d[i] = Math.min(255, fr * k)
        d[i + 1] = Math.min(255, fg * k)
        d[i + 2] = Math.min(255, fb * k)
      }
    }
  }
  ctx.putImageData(id, 0, 0)
  const tex = new CanvasTexture(cv)
  // GLTF 贴图 flipY=false；CanvasTexture 默认 true，不复制会整张上下翻
  tex.flipY = src.flipY
  tex.colorSpace = src.colorSpace
  tex.wrapS = src.wrapS
  tex.wrapT = src.wrapT
  tex.anisotropy = textureAnisotropy()
  tex.needsUpdate = true
  albedoCache.set(skinId, tex)
  return tex
}

/**
 * 写实中8桌的「材质细节贴图组」：台呢法线 / 分区粗糙度 / 台呢 sheen 遮罩 /
 * 木框清漆遮罩。
 *
 * 整桌只有一张 albedo 贴图、一个材质，台呢与木框揉在一起，单靠粗糙度常数
 * 永远是「一块染色塑料」。这里按 albedo 的颜色分区（与 recoloredAlbedo 同一
 * 套判据）生成 4 张与 UV 对齐的贴图：
 *   - normalMap：台呢区绒面噪声法线（makeValueNoise2D 无缝），木框区由亮度
 *     梯度生成细木纹浮雕；其余区域保持平面法线。
 *   - roughnessMap：台呢 0.92（哑光绒面）/ 木框 0.34（上漆后偏亮）/ 其余 0.45。
 *   - sheenColorMap：仅台呢区为白，sheen 只作用于台呢，不会让木框泛白。
 *   - clearcoatMap：仅木框区有清漆（0.55），台呢区为 0。
 *
 * 贴图与皮肤无关（只依赖原始 albedo 的区域划分），整个会话只生成一次。
 */
interface Cn8DetailMaps {
  normal: Texture
  roughness: Texture
  sheen: Texture
  clearcoat: Texture
}

let cn8DetailMaps: Cn8DetailMaps | null = null

function buildCn8DetailMaps(src: Texture): Cn8DetailMaps | null {
  if (cn8DetailMaps) return cn8DetailMaps
  const img = src.image as any
  if (!img || !img.width || typeof document === "undefined") return null
  const w = img.width as number
  const h = img.height as number
  const cv = document.createElement("canvas")
  cv.width = w
  cv.height = h
  const ctx = cv.getContext("2d", { willReadFrequently: true })
  if (!ctx) return null
  ctx.drawImage(img, 0, 0)
  const d = ctx.getImageData(0, 0, w, h).data

  // 区域：0 其它（金属/黑胶等），1 台呢，2 木框
  const region = new Uint8Array(w * h)
  const lum = new Float32Array(w * h)
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const r = d[i]
    const g = d[i + 1]
    const b = d[i + 2]
    lum[p] = (r * 0.299 + g * 0.587 + b * 0.114) / 255
    if (g > r * 1.25 && g > b * 1.25 && g > 45) region[p] = 1
    else if (r > g * 1.08 && g > b * 1.15 && r > 45 && b < g * 0.9)
      region[p] = 2
  }

  // 高度场：台呢用周期 value-noise 叠出绒面；木框用亮度作浮雕高度
  const n1 = makeValueNoise2D(1337, 64)
  const n2 = makeValueNoise2D(7331, 16)
  const n3 = makeValueNoise2D(997, 8)
  const height = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x
      if (region[p] === 1) {
        height[p] =
          n1(x * 3.6, y * 3.6) * 0.38 +
          n2(x * 1.4, y * 1.4) * 0.36 +
          n3(x * 6.0, y * 6.0) * 0.26
      } else if (region[p] === 2) {
        height[p] = lum[p]
      }
    }
  }

  const normalCv = document.createElement("canvas")
  const roughCv = document.createElement("canvas")
  const sheenCv = document.createElement("canvas")
  const coatCv = document.createElement("canvas")
  for (const c of [normalCv, roughCv, sheenCv, coatCv]) {
    c.width = w
    c.height = h
  }
  const nctx = normalCv.getContext("2d")!
  const rctx = roughCv.getContext("2d")!
  const sctx = sheenCv.getContext("2d")!
  const cctx = coatCv.getContext("2d")!
  const nImg = nctx.createImageData(w, h)
  const rImg = rctx.createImageData(w, h)
  const sImg = sctx.createImageData(w, h)
  const cImg = cctx.createImageData(w, h)
  const nd = nImg.data
  const rd = rImg.data
  const sd = sImg.data
  const cd = cImg.data

  const at = (x: number, y: number): number =>
    height[((y + h) % h) * w + ((x + w) % w)]

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x
      const reg = region[p]
      let nx = 0
      let ny = 0
      if (reg !== 0) {
        // Sobel 梯度 → 切线空间法线
        const gx =
          at(x + 1, y - 1) +
          2 * at(x + 1, y) +
          at(x + 1, y + 1) -
          at(x - 1, y - 1) -
          2 * at(x - 1, y) -
          at(x - 1, y + 1)
        const gy =
          at(x - 1, y + 1) +
          2 * at(x, y + 1) +
          at(x + 1, y + 1) -
          at(x - 1, y - 1) -
          2 * at(x, y - 1) -
          at(x + 1, y - 1)
        const strength = reg === 1 ? 0.32 : 0.32
        nx = -gx * strength
        ny = -gy * strength
      }
      const len = Math.sqrt(nx * nx + ny * ny + 1) || 1
      const i = p * 4
      nd[i] = Math.round(((nx / len) * 0.5 + 0.5) * 255)
      nd[i + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255)
      nd[i + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255)
      nd[i + 3] = 255

      const rough = reg === 1 ? 0.92 : reg === 2 ? 0.34 : 0.45
      const rv = Math.round(rough * 255)
      rd[i] = rv
      rd[i + 1] = rv
      rd[i + 2] = rv
      rd[i + 3] = 255

      const sv = reg === 1 ? 255 : 0
      sd[i] = sv
      sd[i + 1] = sv
      sd[i + 2] = sv
      sd[i + 3] = 255

      const cvv = reg === 2 ? Math.round(0.28 * 255) : 0
      cd[i] = cvv
      cd[i + 1] = 0
      cd[i + 2] = 0
      cd[i + 3] = 255
    }
  }
  nctx.putImageData(nImg, 0, 0)
  rctx.putImageData(rImg, 0, 0)
  sctx.putImageData(sImg, 0, 0)
  cctx.putImageData(cImg, 0, 0)

  const mk = (cv: HTMLCanvasElement, srgb = false): Texture => {
    const tex = new CanvasTexture(cv)
    // GLTF 贴图 flipY=false；CanvasTexture 默认 true，不复制会整张上下翻
    tex.flipY = src.flipY
    tex.wrapS = tex.wrapT = ClampToEdgeWrapping
    if (srgb) tex.colorSpace = SRGBColorSpace
    tex.anisotropy = textureAnisotropy()
    tex.needsUpdate = true
    return tex
  }
  cn8DetailMaps = {
    normal: mk(normalCv),
    roughness: mk(roughCv),
    sheen: mk(sheenCv, true),
    clearcoat: mk(coatCv),
  }
  return cn8DetailMaps
}

/** 写实桌换肤：分区重着色 albedo + 发光皮肤给金属轨道补 emissive。 */
export function applyRealTableSkin(root: Object3D, tableSkinId: string): void {
  const ts = getTableSkin(tableSkinId)
  const glow = ts.edgeGlow || ts.frameGlow || 0
  // classic 也走一次重算（压暗台呢 + 绒面颗粒），只是不换色相
  const tex = recoloredAlbedo(tableSkinId) ?? baseAlbedo
  root.traverse((o) => {
    const m = o as Mesh
    if (!(m as any).isMesh) return
    const mats = Array.isArray(m.material) ? m.material : [m.material]
    for (const mat of mats as any[]) {
      if (!mat) continue
      const n = String(mat.name || "")
      if (n === "Cn9ft_Albedo") {
        if (tex) mat.map = tex
        // 台呢 sheen 颜色跟随皮肤色，并提亮一点避免整片发白
        if (mat.sheenColor) {
          mat.sheenColor
            .setHex(ts.clothColor)
            .lerp(new Color(0xffffff), 0.18)
        }
        mat.needsUpdate = true
      } else if (/002|005/.test(n) && "emissive" in mat) {
        mat.emissive?.setHex(glow || 0x000000)
        mat.emissiveIntensity = glow ? 0.5 : 0
        mat.needsUpdate = true
      }
    }
  })
}

/** 写实中式八球桌（米制 Y-up → 工程 Z-up 校准）。 */
export function loadRealCn8Table(): Promise<Group> {
  if (realTablePromise) return realTablePromise
  realTablePromise = loader()
    .loadAsync(BASE + CN8.FILE)
    .then((gltf) => {
      const src = gltf.scene
      /**
       * 运行时自校准（v1.8.1）：量出模型自带的台呢平面，再反算缩放与平移。
       *
       * 目标口径必须是**库边内表面**：
       *   tableX = R×43（球心边界）→ 库边内表面 X = tableX + R = R×44
       *   tableY = R×21（球心边界）→ 库边内表面 Y = tableY + R = R×22
       * 台呢可见矩形覆盖到库边内表面，所以缩放目标就是 R×44 / R×22。
       * 若按 R×43 缩放（v1.8.0 的错法），球心贴库时球面已经越过台呢
       * 半个球径，看起来就是「球跑出台面边缘」。
       */
      const cloth = measureCloth(src)
      /**
       * 校准口径（v1.8.1 修正版）：用**球与库边的接触面**对齐物理边界。
       *
       * 物理：`tableX = R×43` 是球心可达边界，球心到那里时球面正好贴库边，
       * 即库边内表面在 `tableX + R = R×44`（短边同理 `R×22`）。
       * 所以缩放目标就是 R×44 / R×22，基准量是 `wallX / wallZ`（球心高度
       * 平面上的库边内表面），**不是台呢平面 bbox** —— 这个模型的库边是
       * 包裹式斜面，台呢平面一直延伸到库边底下，两者实测差 11cm。用 bbox
       * 校准会让球心还没到 tableX 就先埋进库边，实机表现就是「球越出台面」。
       */
      const sx = (R * 44) / cloth.wallX
      const sy = (R * 22) / cloth.wallZ
      const M = new Matrix4()
        .makeTranslation(0, 0, -(cloth.topY + R))
        .multiply(new Matrix4().makeRotationX(Math.PI / 2))
        .multiply(new Matrix4().makeScale(sx, 1, sy))
      const holder = new Group()
      holder.add(src)
      holder.matrixAutoUpdate = false
      holder.matrix.copy(M)
      holder.updateMatrixWorld(true)

      /**
       * v1.14.0：只剔除「侧边多余深灰记分牌薄板」，**绝不误删集球盘**。
       *
       * 历史：旧规则是「材质名含 mscorecard 就整块剔除」，本意删作者标注的
       * 记分牌底板（Plane.138，4 顶点 / 2 三角形）。资源包 v1.6.1 已物理删除
       * 记分牌，却把 `mscorecard` 这个材质名复用到了 `集球器` 节点的**集球盘**
       * prim（681 顶点 / 594 三角形 / 有实体厚度 0.24）。旧规则于是把集球盘
       * 一起误删 —— 集球轨道还在，但球滚到轨道末端无处承接，表现为「球卡在
       * 通道里」。现改为按顶点数区分：薄板只有 4 顶点，集球盘是实体（>50）。
       */
      const filter = (m: Mesh) => {
        const mats = Array.isArray(m.material) ? m.material : [m.material]
        const isScorecard = mats.some((mm: any) =>
          /mscorecard/i.test(mm?.name || "")
        )
        if (!isScorecard) return true
        const vcount = (m.geometry as any)?.attributes?.position?.count ?? 0
        return vcount > 50
      }
      const merged = mergeByMaterial(src, filter)
      merged.name = "PoolTableReal"

      // 整桌共用材质：升级为 MeshPhysicalMaterial 并挂上分区细节贴图
      // （台呢绒面法线 + sheen、木框清漆 + 木纹浮雕 + 粗糙度），
      // 解决「单张 albedo 贴图 = 一块染色塑料」的质感问题。
      let tableMaterial: MeshPhysicalMaterial | null = null
      const oldMats = new Set<any>()
      merged.traverse((o) => {
        const m = o as Mesh
        if (!(m as any).isMesh) return
        const mats = Array.isArray(m.material) ? m.material : [m.material]
        for (const mat of mats as any[]) {
          if (!mat) continue
          const n = String(mat.name || "")
          if (n === "Cn9ft_Albedo") {
            if (mat.map && !baseAlbedo) baseAlbedo = mat.map
            if (!tableMaterial) {
              const detail = baseAlbedo ? buildCn8DetailMaps(baseAlbedo) : null
              const pm = new MeshPhysicalMaterial({
                name: "Cn9ft_Albedo",
                map: mat.map,
                color: new Color(0xffffff),
                side: mat.side,
                roughness: 1.0,
                metalness: 0.04,
                envMapIntensity: 0.8,
                sheen: 0.32,
                sheenRoughness: 0.5,
                sheenColor: new Color(0xffffff),
                clearcoat: 1.0,
                clearcoatRoughness: 0.24,
              })
              pm.transparent = false
              pm.depthWrite = true
              if (detail) {
                pm.normalMap = detail.normal
                pm.normalScale.set(0.38, 0.38)
                pm.roughnessMap = detail.roughness
                pm.sheenColorMap = detail.sheen
                pm.clearcoatMap = detail.clearcoat
              }
              pm.needsUpdate = true
              tableMaterial = pm
            }
            oldMats.add(mat)
            if (Array.isArray(m.material)) {
              m.material = m.material.map((mm: any) =>
                mm === mat ? tableMaterial! : mm
              )
            } else {
              m.material = tableMaterial
            }
          } else if (/002$/.test(n)) {
            // 金色集球轨道
            if ("metalness" in mat) mat.metalness = 0.65
            if ("roughness" in mat) mat.roughness = 0.38
            mat.envMapIntensity = 0.8
            mat.emissiveIntensity = 1
          } else if (/005$/.test(n)) {
            if ("roughness" in mat) mat.roughness = 0.85
            mat.emissiveIntensity = 1
          }
        }
        m.castShadow = true
        m.receiveShadow = true
      })
      oldMats.forEach((mm) => mm.dispose?.())
      applyRealTableSkin(merged, Settings.get().tableSkin)
      return merged
    })
    .catch((e) => {
      realTablePromise = null
      throw e
    })
  return realTablePromise
}
