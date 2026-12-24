/** 台球桌皮肤贴图公共工具：画布尺寸常量、画布创建、颜色与哈希/噪声/wrap-safe 绘制。 */

import { makeCanvas } from "../texture-canvas"

export const W = 512 // 纹理单元宽

export const H = 512 // 纹理单元高

export function newCanvas(): {
  cv: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
} {
  return makeCanvas(W, H)
}

export function hex(n: number): string {
  return "#" + (n >>> 0).toString(16).padStart(6, "0").slice(-6)
}

/**
 * 基础台呢底纹（v1.3.61 重做，v1.3.87 加对比度）。
 *
 * 旧版是「线性渐变 + 4000 个噪点」：渐变沿对角线铺设，而台呢贴图是
 * RepeatWrapping 平铺的，接缝处颜色突变；噪点在 512² 画布上每 6~7px 才一个，
 * 放大到桌面上更像溅上去的脏点而不是绒毛。
 *
 * v1.3.61 改为**周期函数逐像素生成**：
 * - 几组不同频率 / 方向的正弦波叠加出大尺度明暗斑（灯光不均、绒毛倒伏）
 *   与小尺度编织起伏，函数本身以画布为周期 → 平铺严格无缝；
 * - 噪点密度提高 3.5 倍、尺寸压到 1px、透明度随机 —— 1px 噪点无结构性，
 *   相邻平铺单元统计特性相同，接缝不可辨。
 *
 * ⚠️ v1.3.88：v1.3.87 的「双尺度正弦」方案被**实机截图证伪**，已推翻重做。
 *
 * v1.3.87 用了 4 组高频**规则正弦波**去堆「编织颗粒」。离线小尺寸截图里
 * 看着像织物，但在**实机俯视全屏**（2400×1080 超宽屏、台呢铺满整屏）下，
 * 规则正弦必然产生**等间距的斜向条纹**，视觉上就是一块「格子布」，
 * 非常假。用户反馈「越改越垃圾」，判定正确。
 *
 * 教训：**规则函数 = 可见的周期结构 = 假**。真实台呢的绒面起伏是
 * **各向同性、无方向性、随机**的，不可能有等间距条纹。
 *
 * 本版改为**值噪声（value noise）**：
 *   · 用哈希函数在格点上取随机值，再做双线性/平滑插值；
 *   · 三层倍频（fBm）叠加 —— 低频定大块走向、高频给细颗粒；
 *   · 三层都用**整数格点周期**，且周期整除画布宽高 → 平铺严格无缝；
 *   · 关键：噪声没有方向性偏好，不会形成条纹或网格。
 *
 * 幅度也整体收敛（不再追求「对比度越大越好」）：对比度服务于「像织物」，
 * 而不是「看得出来我改了」—— 上一版恰恰栽在后者。
 *
 * ⚠️ 保底：`velvet` 的斜线菱格纹（`buildVelvet`）同时移除，见该函数注释。
 */
export function baseClothGradient(
  ctx: CanvasRenderingContext2D,
  c1: number,
  c2: number
): void {
  const r1 = (c1 >> 16) & 255
  const g1 = (c1 >> 8) & 255
  const b1 = c1 & 255
  const r2 = (c2 >> 16) & 255
  const g2 = (c2 >> 8) & 255
  const b2 = c2 & 255

  /**
   * 整数格点哈希 → [0,1) 伪随机值。
   *
   * 用整数坐标做位运算（不依赖 Math.random），保证：
   *   · 同一格点每次调用结果一致（贴图缓存友好）；
   *   · 输入取模周期后，噪声在画布边界上严格周期 → 平铺无缝。
   */
  const hash2 = (xi: number, yi: number, seed: number): number => {
    // v2.4.7：原常量 1442695040888963407 超出双精度整数安全范围（会被静默取整），
    // 改用 31 位素数 1442695041，哈希分布不变且结果确定。
    let h = (xi * 374761393 + yi * 668265263 + seed * 1442695041) | 0
    h = (h ^ (h >>> 13)) * 1274126177
    h = h ^ (h >>> 16)
    // 映射到 [0,1)
    return (h >>> 0) / 4294967296
  }

  /** 五次平滑插值（比线性插值少很多方向性伪影） */
  const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10)

  /**
   * 二维值噪声。period 必须是整数，且整除画布宽高，
   * 这样 x=0 与 x=W 落在同一格点 → 平铺无缝。
   */
  const valueNoise = (
    x: number,
    y: number,
    period: number,
    seed: number
  ): number => {
    const gx = Math.floor(x)
    const gy = Math.floor(y)
    const fx = fade(x - gx)
    const fy = fade(y - gy)
    const w = (n: number): number => ((n % period) + period) % period
    const v00 = hash2(w(gx), w(gy), seed)
    const v10 = hash2(w(gx + 1), w(gy), seed)
    const v01 = hash2(w(gx), w(gy + 1), seed)
    const v11 = hash2(w(gx + 1), w(gy + 1), seed)
    const a = v00 + (v10 - v00) * fx
    const b = v01 + (v11 - v01) * fx
    return a + (b - a) * fy
  }

  const img = ctx.createImageData(W, H)
  const d = img.data
  for (let y = 0; y < H; y++) {
    // 归一化到 [0, period) 的连续坐标（period 整除尺寸 → 边界连续）
    const ny = y / H
    for (let x = 0; x < W; x++) {
      const nx = x / W
      // ── 三层倍频（fBm）：低频大块走向 + 中频 + 高频细颗粒 ──
      // 每层周期都是整数且整除 512，保证无限平铺不露接缝。
      const n1 = valueNoise(nx * 4, ny * 4, 4, 1) - 0.5
      const n2 = valueNoise(nx * 16, ny * 16, 16, 2) - 0.5
      const n3 = valueNoise(nx * 64, ny * 64, 64, 3) - 0.5
      // 幅度刻意克制：这是绒面，不是噪点图。
      // v1.3.87 的「对比度 +59%」在实机全屏下被判定为过头，这里整体收敛。
      const n = 0.5 + n1 * 0.34 + n2 * 0.16 + n3 * 0.07
      const t = n < 0 ? 0 : n > 1 ? 1 : n
      const i = (y * W + x) * 4
      d[i] = r1 + (r2 - r1) * t
      d[i + 1] = g1 + (g2 - g1) * t
      d[i + 2] = b1 + (b2 - b1) * t
      d[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  // 绒毛细噪点：密度回落（v1.3.87 的 30000 在实机全屏下显得脏）
  for (let i = 0; i < 16000; i++) {
    ctx.globalAlpha = 0.02 + Math.random() * 0.05
    ctx.fillStyle = Math.random() > 0.5 ? "#ffffff" : "#000000"
    ctx.fillRect(Math.random() * W, Math.random() * H, 1, 1)
  }
  ctx.globalAlpha = 1
}

// ============ 【v1.4.4】经典 5 款独有底纹 ============

/**
 * 设计硬约束（承接 v1.3.87 / v1.3.88 两次翻车的教训）：
 *
 * v1.3.87 用高频**规则正弦**堆「编织颗粒」、v1.3.88 用等间距**斜线菱格**
 * 堆「压花」，两者在离线小图里都像织物，但在实机俯视全屏（台呢铺满整屏）
 * 下必然暴露**等间距周期结构**，视觉上就是一块格子布，被判定为假。
 *
 * 结论：**规则函数 = 可见的周期 = 假**。真实台呢是绒面，起伏各向同性、
 * 无方向性、无等间距。因此这 5 款一律走：
 *   · 基础层：baseClothGradient（值噪声 + 三层 fBm，整数周期 → 平铺无缝）；
 *   · 特征层：各向异性噪声 / 域扭曲噪声 / 随机分叉线 —— 有机、无周期；
 *   · 跨边界的线：wrap-safe（在 x-W / x / x+W 三处各画一遍）；
 *   · 幅度克制：经典款对比度 ±6% 上下，宁可「看不出我改了」也不要「假」。
 */

/** 整数格点哈希 → [0,1)（与 baseClothGradient 内部同构） */
export function hash2d(xi: number, yi: number, seed: number): number {
  let h = (xi * 374761393 + yi * 668265263 + seed * 1442695041) | 0
  h = (h ^ (h >>> 13)) * 1274126177
  h = h ^ (h >>> 16)
  return (h >>> 0) / 4294967296
}

/**
 * 模块级值噪声（供特征层使用；baseClothGradient 内部那份是闭包拿不到）。
 *
 * px / py 分别指定 x / y 方向的格点周期 —— 两者**独立**是刻意的：
 * 各向异性纹理（如顺毛）需要两个方向频率不同，若共用一个周期会算错。
 * 只要 px 整除 x 方向的坐标跨度、py 整除 y 方向跨度，平铺即无缝。
 */
export function vn(
  x: number,
  y: number,
  px: number,
  py: number,
  seed: number
): number {
  const gx = Math.floor(x)
  const gy = Math.floor(y)
  const fx = x - gx
  const fy = y - gy
  const sx = fx * fx * fx * (fx * (fx * 6 - 15) + 10)
  const sy = fy * fy * fy * (fy * (fy * 6 - 15) + 10)
  const wx = (n: number): number => ((n % px) + px) % px
  const wy = (n: number): number => ((n % py) + py) % py
  const v00 = hash2d(wx(gx), wy(gy), seed)
  const v10 = hash2d(wx(gx + 1), wy(gy), seed)
  const v01 = hash2d(wx(gx), wy(gy + 1), seed)
  const v11 = hash2d(wx(gx + 1), wy(gy + 1), seed)
  const a = v00 + (v10 - v00) * sx
  const b = v01 + (v11 - v01) * sx
  return a + (b - a) * sy
}

/** 8bit 通道限幅 */
export function cl(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v
}

/**
 * wrap-safe 绘制：把同一组图元在 3×3 宫格（x-W/x/x+W × y-H/y/y+H）各画一遍。
 * 超出画布的部分被裁掉，跨界的那一段自然由相邻那份补上 → 平铺不断线。
 *
 * ⚠️ 为什么必须双向而不只是横向：台呢贴图 repeat(2,2)，**两个方向都会
 * 跨接缝**。只做 x 方向平移时，金箔斑与裂纹在 y 方向仍在边界处断裂
 * （实测 golden 的 seamY 达 3.23，即上下边界差是内部行差的 3 倍多）。
 */
export function wrapDraw(
  ctx: CanvasRenderingContext2D,
  draw: () => void
): void {
  for (const ox of [-W, 0, W]) {
    for (const oy of [-H, 0, H]) {
      ctx.save()
      ctx.translate(ox, oy)
      draw()
      ctx.restore()
    }
  }
}
