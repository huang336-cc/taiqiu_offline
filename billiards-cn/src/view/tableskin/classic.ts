/** 经典台呢底纹：velvet / gild 与经典 5 款独有图案（精纺顺毛、叶脉、火焰、冰裂、金箔）。 */

import { getTableSkin } from "../../utils/settings"
import { toTexture } from "../texture-canvas"
import { Texture } from "three"
import { H, W, baseClothGradient, cl, vn, wrapDraw } from "./kit"

/**
 * v1.3.61：菱格压花暗纹（velvet，经典 5 款用）。
 *
 * ⚠️ v1.3.88：**斜线菱格纹已移除**。
 *
 * 原实现用两组正交斜线（`x±y = k·64`，透明度 0.05）堆「压花」效果。
 * 离线小尺寸截图里看着还行，但实机**俯视全屏**（台呢铺满 2400×1080 整屏）
 * 下，`step=64` 配合 `repeat.set(2,2)` 平铺后变成一块**等间距的格子布**，
 * 非常假。用户直接判定「越改越垃圾」，据此撤除。
 *
 * 现在 velvet 退化为「纯绒面底纹」，与 default 分支一致 ——
 * 保留独立 case 是为了后续若真要加织物细节时有个明确的落点。
 *
 * 教训记在这里：**台呢是绒面，绒面没有规则几何**。
 * 任何等间距的线、格、条纹都会立刻暴露「程序生成」的假。
 */
export function buildVelvet(
  cv: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  def: ReturnType<typeof getTableSkin>
): Texture {
  baseClothGradient(ctx, def.clothColor, def.clothColor2)
  return toTexture(cv)
}

/**
 * v1.3.61：金色菱格网纹（gild，翡翠鎏金用）。
 * 与 velvet 同构的斜线族，但线更亮、交点处点缀金铆钉，华丽度拉满。
 */
export function buildGild(
  cv: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  def: ReturnType<typeof getTableSkin>
): Texture {
  baseClothGradient(ctx, def.clothColor, def.clothColor2)
  ctx.save()
  ctx.strokeStyle = "rgba(217,162,58,0.5)"
  ctx.lineWidth = 2.5
  const step = 96
  for (let i = -H; i < W + H; i += step) {
    ctx.beginPath()
    ctx.moveTo(i, 0)
    ctx.lineTo(i + H, H)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(i, 0)
    ctx.lineTo(i - H, H)
    ctx.stroke()
  }
  ctx.restore()
  ctx.fillStyle = "rgba(240,200,96,0.75)"
  for (let gy = 0; gy < H; gy += step) {
    for (let gx = 0; gx < W; gx += step) {
      ctx.beginPath()
      ctx.arc(gx, gy, 3, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  return toTexture(cv)
}

/** 经典原木：精纺顺毛（各向异性噪声，纹理沿长边拉长） */
export function buildWorsted(
  cv: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  def: ReturnType<typeof getTableSkin>
): Texture {
  baseClothGradient(ctx, def.clothColor, def.clothColor2)
  const img = ctx.getImageData(0, 0, W, H)
  const d = img.data
  for (let y = 0; y < H; y++) {
    const ny = y / H
    for (let x = 0; x < W; x++) {
      const nx = x / W
      // y 方向频率是 x 的 6 倍 → 纹理沿 x 拉长 = 顺毛走向（各向异性）
      const n =
        vn(nx * 8, ny * 48, 8, 48, 31) * 0.62 +
        vn(nx * 24, ny * 144, 24, 144, 37) * 0.38
      const k = (n - 0.5) * 0.12 * 255 // ±6%
      const i = (y * W + x) * 4
      d[i] = cl(d[i] + k)
      d[i + 1] = cl(d[i + 1] + k)
      d[i + 2] = cl(d[i + 2] + k)
    }
  }
  ctx.putImageData(img, 0, 0)
  return toTexture(cv)
}

/** 翡翠绿：叶脉（域扭曲噪声 + ridged 脊线 → 有机流线） */
export function buildLeafVein(
  cv: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  def: ReturnType<typeof getTableSkin>
): Texture {
  baseClothGradient(ctx, def.clothColor, def.clothColor2)
  const img = ctx.getImageData(0, 0, W, H)
  const d = img.data
  for (let y = 0; y < H; y++) {
    const ny = y / H
    for (let x = 0; x < W; x++) {
      const nx = x / W
      // 域扭曲：先用低频噪声偏移采样坐标，直线族被掰成蜿蜒的有机流线。
      // 扭曲量自身周期（4）整除跨度 → x=0 与 x=W 处扭曲量相同，平铺无缝。
      const qx = vn(nx * 4, ny * 4, 4, 4, 51) - 0.5
      const qy = vn(nx * 4 + 11, ny * 4 + 7, 4, 4, 52) - 0.5
      const n = vn(nx * 6 + qx * 0.9, ny * 6 + qy * 0.9, 6, 6, 53)
      // ridged：把噪声翻成脊线（|中值| 处最亮）→ 叶脉那样的细亮线
      const ridge = 1 - Math.abs(n * 2 - 1)
      const k = Math.pow(ridge, 7) * 0.13 * 255
      const i = (y * W + x) * 4
      d[i] = cl(d[i] + k)
      d[i + 1] = cl(d[i + 1] + k * 0.92)
      d[i + 2] = cl(d[i + 2] + k * 0.7)
    }
  }
  ctx.putImageData(img, 0, 0)
  return toTexture(cv)
}

/**
 * 赤焰红：火焰暗纹。
 *
 * 火舌的「上扬感」**不用**线性渐变（1-ny 是非周期的，v 方向平铺时
 * 会在贴图上下边界处突变出一条横向接缝），改用低频噪声（周期 2）做
 * 上下的明暗调制 —— 既无缝，又不是规则正弦那种可察觉的规律渐变。
 */
export function buildFlame(
  cv: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  def: ReturnType<typeof getTableSkin>
): Texture {
  baseClothGradient(ctx, def.clothColor, def.clothColor2)
  const img = ctx.getImageData(0, 0, W, H)
  const d = img.data
  for (let y = 0; y < H; y++) {
    const ny = y / H
    for (let x = 0; x < W; x++) {
      const nx = x / W
      const qx = vn(nx * 4, ny * 2, 4, 2, 61) - 0.5
      // y 方向频率低（2）→ 纹理竖直拉长，像火舌
      const n = vn(nx * 5 + qx * 1.15, ny * 2, 5, 2, 62)
      const ridge = 1 - Math.abs(n * 2 - 1)
      // 低频噪声调制：整幅上下的火势强弱（周期 2 → 无缝）
      const draft = 0.55 + 0.45 * vn(nx * 1.5, ny * 2, 2, 2, 63)
      const k = Math.pow(ridge, 5) * draft * 0.2 * 255
      const i = (y * W + x) * 4
      d[i] = cl(d[i] + k)
      d[i + 1] = cl(d[i + 1] + k * 0.45)
      d[i + 2] = cl(d[i + 2] + k * 0.12)
    }
  }
  ctx.putImageData(img, 0, 0)
  return toTexture(cv)
}

/**
 * 随机分叉裂纹（冰裂 / 金箔龟裂共用）。
 *
 * 用随机游走而非等间距线：步长带随机扰动、随机触发分叉，
 * 生成的是**有机**裂纹网，不会形成周期结构。
 */
export function crackPoints(
  x0: number,
  y0: number,
  angle: number,
  steps: number,
  stepLen: number,
  jitter: number
): Array<[number, number]> {
  const pts: Array<[number, number]> = [[x0, y0]]
  let x = x0
  let y = y0
  let a = angle
  for (let s = 0; s < steps; s++) {
    a += (Math.random() - 0.5) * jitter
    x += Math.cos(a) * stepLen
    y += Math.sin(a) * stepLen
    pts.push([x, y])
  }
  return pts
}

export function strokePts(
  ctx: CanvasRenderingContext2D,
  pts: Array<[number, number]>
): void {
  ctx.beginPath()
  ctx.moveTo(pts[0][0], pts[0][1])
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1])
  ctx.stroke()
}

/** 蓝宝石：冰裂（冷白细裂纹，随机分叉 + wrap-safe） */
export function buildIceCrack(
  cv: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  def: ReturnType<typeof getTableSkin>
): Texture {
  baseClothGradient(ctx, def.clothColor, def.clothColor2)
  ctx.save()
  ctx.lineCap = "round"
  for (let i = 0; i < 26; i++) {
    const x0 = Math.random() * W
    const y0 = Math.random() * H
    const a0 = Math.random() * Math.PI * 2
    const pts = crackPoints(x0, y0, a0, 16, 7, 0.5)
    // 主裂纹
    ctx.strokeStyle = "rgba(206,232,255,0.30)"
    ctx.lineWidth = 1.4
    wrapDraw(ctx, () => strokePts(ctx, pts))
    // 分叉：从主裂纹中段随机抽出 1~2 条短支
    const forks = 1 + Math.floor(Math.random() * 2)
    for (let f = 0; f < forks; f++) {
      const p = pts[Math.floor(Math.random() * pts.length)]
      const fp = crackPoints(p[0], p[1], Math.random() * Math.PI * 2, 6, 5, 0.7)
      ctx.strokeStyle = "rgba(206,232,255,0.16)"
      ctx.lineWidth = 1
      wrapDraw(ctx, () => strokePts(ctx, fp))
    }
  }
  ctx.restore()
  return toTexture(cv)
}

/** 金辉：金箔龟裂（碎裂网 + 金箔斑，wrap-safe） */
export function buildGoldLeaf(
  cv: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  def: ReturnType<typeof getTableSkin>
): Texture {
  baseClothGradient(ctx, def.clothColor, def.clothColor2)
  // 金箔斑：先铺一层不规则的金箔块（椭圆，随机旋转，wrap-safe）
  ctx.save()
  for (let i = 0; i < 40; i++) {
    const x = Math.random() * W
    const y = Math.random() * H
    const rx = 8 + Math.random() * 26
    const ry = rx * (0.35 + Math.random() * 0.5)
    const rot = Math.random() * Math.PI
    ctx.fillStyle = `rgba(246,214,128,${0.05 + Math.random() * 0.07})`
    wrapDraw(ctx, () => {
      ctx.beginPath()
      ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2)
      ctx.fill()
    })
  }
  // 龟裂网：比冰裂更碎更密
  ctx.lineCap = "round"
  for (let i = 0; i < 44; i++) {
    const x0 = Math.random() * W
    const y0 = Math.random() * H
    const pts = crackPoints(x0, y0, Math.random() * Math.PI * 2, 7, 4.5, 0.85)
    ctx.strokeStyle = "rgba(236,198,104,0.34)"
    ctx.lineWidth = 1.1
    wrapDraw(ctx, () => strokePts(ctx, pts))
  }
  ctx.restore()
  return toTexture(cv)
}
