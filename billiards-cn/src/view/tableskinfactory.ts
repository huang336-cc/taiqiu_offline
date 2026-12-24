/**
 * 台球桌皮肤贴图工厂（item 5：增加台球桌皮肤）。
 *
 * 全部为「程序化 Canvas 贴图」，不依赖任何外部图片资源：
 * - 离线可用、零额外包体、无版权风险；
 * - 风格为原创意象化图案（玻璃反光、熔岩裂纹、霓虹灯带、鎏金云纹、
 *   全息薄膜、果冻质感等），并非对具体品牌/角色的复制。
 *
 * 台呢贴图沿平面平铺（wrapS/wrapT = RepeatWrapping），画布代表桌面的
 * 一小块纹理单元，循环铺满整张台呢；桌框贴图同理（沿杆向/周向平铺）。
 *
 * 按职责拆分为 ./tableskin/*（kit / classic / cloth / marks / frame / cushion），
 * 本文件保留缓存、对外接口与模块分发，导出面与拆分前完全一致。
 */

import { makeValueNoise2D } from "../utils/noise"
import { getTableSkin } from "../utils/settings"
import { textureAnisotropy } from "../utils/webgl"
import { CanvasTexture, RepeatWrapping, SRGBColorSpace, Texture } from "three"
import { buildCloth } from "./tableskin/cloth"
import { buildFrame, buildFrameCanvas } from "./tableskin/frame"

export { getCushionTexture } from "./tableskin/cushion"
export { getClothMarksTexture } from "./tableskin/marks"

const clothCache = new Map<string, Texture>()
const frameCache = new Map<string, Texture>()
/** v1.3.88：桌框法线 / 粗糙度贴图缓存（与颜色贴图分开存） */
const frameNormalCache = new Map<string, Texture>()
const frameRoughnessCache = new Map<string, Texture>()

/** 取台呢贴图（按 tableSkin id 缓存） */
export function getClothTexture(tableSkinId: string): Texture | null {
  if (clothCache.has(tableSkinId)) return clothCache.get(tableSkinId)!
  const def = getTableSkin(tableSkinId)
  if (def.clothTexture === "none") return null
  const tex = buildCloth(def)
  tex.wrapS = tex.wrapT = RepeatWrapping
  tex.colorSpace = SRGBColorSpace
  tex.anisotropy = textureAnisotropy()
  tex.repeat.set(2, 2)
  tex.needsUpdate = true
  clothCache.set(tableSkinId, tex)
  return tex
}

/** 取桌框贴图（木纹或发光边纹理）。
 * v1.3.61：原先无发光主题直接返回 null（桌框就是一块纯色，GLTF 的 wood
 * 材质同样无贴图），现在统一返回程序化木纹 / 发光边纹理。
 * v1.3.88：画布 256×64 → 1024×256，并补法线/粗糙度贴图。 */
export function getFrameTexture(tableSkinId: string): Texture | null {
  if (frameCache.has(tableSkinId)) return frameCache.get(tableSkinId)!
  const def = getTableSkin(tableSkinId)
  const tex = buildFrame(def)
  tex.wrapS = tex.wrapT = RepeatWrapping
  tex.colorSpace = SRGBColorSpace
  tex.anisotropy = textureAnisotropy()
  tex.needsUpdate = true
  frameCache.set(tableSkinId, tex)
  return tex
}

/**
 * v1.3.88：桌框法线贴图（木纹凹凸）。
 *
 * 为什么必须补这一张：桌框在**俯视机位下占画面 67.5%**，是最大的表面。
 * 但此前只有一张颜色贴图 —— 颜色变化不产生明暗，俯视下光线接近垂直，
 * 一块「有色但无凹凸」的木板看起来就是**一块上过色的塑料**。
 * 木纹之所以能被看见，靠的是纤维沟槽在掠射光下产生的**明暗差**，
 * 这必须由法线贴图提供。
 *
 * 实现：把颜色贴图的亮度场当作高度场（height map），
 * 用 Sobel 算子求梯度 → 转成切线空间法线（RGB 编码 xyz）。
 * 这样凹凸与颜色天然对齐，不会出现「纹理和凹凸对不上」的割裂感。
 */
export function getFrameNormalTexture(tableSkinId: string): Texture | null {
  const key = tableSkinId + "#n"
  if (frameNormalCache.has(key)) return frameNormalCache.get(key)!
  const def = getTableSkin(tableSkinId)
  const src = buildFrameCanvas(def)
  const ctx = src.getContext("2d")!
  const w = src.width
  const h = src.height
  const px = ctx.getImageData(0, 0, w, h).data

  // 亮度场（Rec.709）
  const lum = new Float32Array(w * h)
  for (let i = 0, j = 0; i < px.length; i += 4, j++) {
    lum[j] = (0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]) / 255
  }

  const out = document.createElement("canvas")
  out.width = w
  out.height = h
  const octx = out.getContext("2d")!
  const img = octx.createImageData(w, h)
  const d = img.data

  /**
   * 凹凸强度。木头是**浅浮雕**，不是砖墙 —— 系数给太大会像搓衣板。
   * 1.8 是实测下来「俯视能看出纹路、近看又不夸张」的平衡点。
   */
  const strength = 1.8
  // 取模以支持平铺（贴图是 RepeatWrapping，边缘必须对得上）
  const at = (x: number, y: number): number =>
    lum[(((y % h) + h) % h) * w + (((x % w) + w) % w)]

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // Sobel 梯度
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

      // 切线空间法线：n = normalize(-gx*s, -gy*s, 1)
      let nx = -gx * strength
      let ny = -gy * strength
      const nz = 1
      const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1
      nx /= len
      ny /= len

      const i = (y * w + x) * 4
      d[i] = Math.round((nx * 0.5 + 0.5) * 255)
      d[i + 1] = Math.round((ny * 0.5 + 0.5) * 255)
      d[i + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255)
      d[i + 3] = 255
    }
  }
  octx.putImageData(img, 0, 0)

  const tex = new CanvasTexture(out)
  tex.wrapS = tex.wrapT = RepeatWrapping
  // 法线贴图**不能**设 sRGB —— 它是向量数据不是颜色。
  // 设错会让凹凸方向整体偏移，视觉上像「光照从错误的方向来」。
  tex.anisotropy = textureAnisotropy()
  tex.needsUpdate = true
  frameNormalCache.set(key, tex)
  return tex
}

/**
 * v1.6.0（3D 美化 P1）：台呢**法线贴图**（绒面微起伏）。
 *
 * 为什么必须补：台呢在俯视/斜视机位占画面绝大部分，而它此前只有
 * 颜色贴图 + sheen —— 视觉上是一块「染色的布」，没有织物的微观起伏。
 * 真实台呢在掠射光下能看出绒面颗粒的细密明暗闪烁，这必须由法线贴图提供。
 *
 * 与桌框不同，台呢的凹凸**不能**从颜色贴图亮度反推（颜色贴图是意象化
 * 图案，不是织物照片）。这里独立生成：
 *   - 周期性 value-noise 三层（粗/中/细）叠加成无缝绒面高度场
 *     （makeValueNoise2D 自带的 wrap 保证 RepeatWrapping 下无接缝）；
 *   - Sobel 求梯度 → 切线空间法线；
 *   - 强度刻意压得很低（0.55）—— 绒面是微起伏，不是搓衣板。
 */
const clothNormalCache = new Map<string, Texture>()

export function getClothNormalTexture(tableSkinId: string): Texture | null {
  const key = tableSkinId + "#cn"
  if (clothNormalCache.has(key)) return clothNormalCache.get(key)!
  const def = getTableSkin(tableSkinId)
  if (def.clothTexture === "none") return null

  const w = 256
  const h = 256
  const n1 = makeValueNoise2D(1337, 64) // 细密绒面
  const n2 = makeValueNoise2D(7331, 16) // 中频起伏
  const lum = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // 采样坐标落在噪声表周期内 → 左右/上下边缘天然衔接
      const a = n1(x * 4, y * 4)
      const b = n2(x, y)
      lum[y * w + x] = a * 0.72 + b * 0.28
    }
  }

  const out = document.createElement("canvas")
  out.width = w
  out.height = h
  const octx = out.getContext("2d")!
  const img = octx.createImageData(w, h)
  const d = img.data

  const strength = 0.55
  const at = (x: number, y: number): number =>
    lum[(((y % h) + h) % h) * w + (((x % w) + w) % w)]

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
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
      let nx = -gx * strength
      let ny = -gy * strength
      const nz = 1
      const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1
      nx /= len
      ny /= len
      const i = (y * w + x) * 4
      d[i] = Math.round((nx * 0.5 + 0.5) * 255)
      d[i + 1] = Math.round((ny * 0.5 + 0.5) * 255)
      d[i + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255)
      d[i + 3] = 255
    }
  }
  octx.putImageData(img, 0, 0)

  const tex = new CanvasTexture(out)
  tex.wrapS = tex.wrapT = RepeatWrapping
  // 法线贴图是向量数据，不能设 sRGB（否则凹凸方向整体偏移）
  tex.anisotropy = textureAnisotropy()
  // 比颜色贴图更密（repeat 2 → 5）：绒面颗粒要细，颜色图案要疏。
  // 8 时噪声格点周期太短，会在掠射光下显出规则网格；5 兼顾细密度与随机感。
  tex.repeat.set(5, 5)
  tex.needsUpdate = true
  clothNormalCache.set(key, tex)
  return tex
}

/**
 * v1.3.88：桌框粗糙度贴图。
 *
 * 真实木材表面的光泽是不均匀的：早材（颜色浅、密度低）更哑光，
 * 晚材（颜色深、密度高）略亮。单靠 `roughness` 一个常数做不到这种
 * 微妙变化，俯视下桌框就显得「一整片均匀的塑料」。
 *
 * 这里用同一张木纹的亮度场反推：亮处（浅色早材）→ 更粗糙；
 * 暗处（深色晚材）→ 略光滑。变化幅度刻意压小（0.55~0.75），
 * 只求打破均匀感，不求强烈反光。
 */
export function getFrameRoughnessTexture(tableSkinId: string): Texture | null {
  const key = tableSkinId + "#r"
  if (frameRoughnessCache.has(key)) return frameRoughnessCache.get(key)!
  const def = getTableSkin(tableSkinId)
  const src = buildFrameCanvas(def)
  const ctx = src.getContext("2d")!
  const w = src.width
  const h = src.height
  const px = ctx.getImageData(0, 0, w, h).data

  const out = document.createElement("canvas")
  out.width = w
  out.height = h
  const octx = out.getContext("2d")!
  const img = octx.createImageData(w, h)
  const d = img.data
  for (let i = 0; i < px.length; i += 4) {
    const l = (0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]) / 255
    // 亮度 0 → 0.75（较光滑的深色晚材），亮度 1 → 0.55（较哑光的浅色早材）
    const r = 0.75 - l * 0.2
    const v = Math.round(r * 255)
    d[i] = v
    d[i + 1] = v
    d[i + 2] = v
    d[i + 3] = 255
  }
  octx.putImageData(img, 0, 0)

  const tex = new CanvasTexture(out)
  tex.wrapS = tex.wrapT = RepeatWrapping
  // 粗糙度同样不是颜色数据，不设 sRGB
  tex.anisotropy = textureAnisotropy()
  tex.needsUpdate = true
  frameRoughnessCache.set(key, tex)
  return tex
}
