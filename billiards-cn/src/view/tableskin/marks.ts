/** 台面标志覆盖层：开球线、置球点 / 头部点 / 中点及 7 种置球点样式。 */

import { getTableSkin } from "../../utils/settings"
import { toTexture } from "../texture-canvas"
import { LinearFilter, SRGBColorSpace, Texture } from "three"

// ============ 【v1.4.4】台面标志覆盖层 ============

/** 整台标志贴图尺寸（repeat 1,1 铺满台面；≈7px/m，够画开球线与置球点） */
export const MARK_W = 2048

export const MARK_H = 1024

export const markCache = new Map<string, Texture>()

/**
 * 台面标志元素贴图：开球线（head string）、置球点（foot spot）、
 * 头部点（head spot）、中点（center spot）。
 *
 * **为什么必须是独立覆盖层，而不是画进台呢贴图**：
 * 台呢贴图 `getClothTexture` 是 `repeat(2,2)` 平铺的（一个纹理单元代表
 * 桌面的一小块），任何「整台唯一」的元素画进去都会被重复 4 次 ——
 * 开球线会变成 4 条、置球点变成 4 个。所以这里另起一张 repeat(1,1) 的
 * 整台贴图，由 assets.applyClothMarks 以独立半透明 mesh 铺在台呢之上。
 *
 * **为什么画布是 2048×1024**：台面玩区 2.816×1.376m（比例 2.047），
 * 2048×1024 比例 2.0，误差 2.3% —— 圆点的椭圆度肉眼不可辨，换来的是
 * 2 的幂尺寸（兼容性好）。像素密度约 727×744 px/m，线宽 5px ≈ 7mm、
 * 点半径 10px ≈ 14mm，在俯视机位下清晰可见且不过分抢眼。
 *
 * **元素定位按真实美式台球规则**（u 沿长边、v 沿短边）：
 * - 开球线在长边 1/4 处，横跨整个短边；
 * - 置球点在长边 3/4 处（与开球线对称）、短边中线；
 * - 头部点在开球线与短边中线的交点；
 * - 中点在台面正中。
 */
export function getClothMarksTexture(tableSkinId: string): Texture | null {
  if (markCache.has(tableSkinId)) return markCache.get(tableSkinId)!
  const def = getTableSkin(tableSkinId)
  const ms = def.markStyle
  if (!ms) return null

  const cv = document.createElement("canvas")
  cv.width = MARK_W
  cv.height = MARK_H
  const ctx = cv.getContext("2d")!
  const r0 = (ms.color >> 16) & 255
  const g0 = (ms.color >> 8) & 255
  const b0 = ms.color & 255
  /** 主题色 + 指定透明度 */
  const col = (a: number): string => `rgba(${r0},${g0},${b0},${a})`

  ctx.save()
  ctx.lineCap = "round"
  // 特效款：整层外发光（覆盖层没有桌框那种 Sobel 法线顾虑，可放心用 shadowBlur）
  if (ms.glow > 0) {
    ctx.shadowColor = col(0.9)
    ctx.shadowBlur = 8 + ms.glow * 26
  }

  /**
   * ⚠️ v1.4.4 实测教训：**元素不能太小**。
   *
   * 首版点半径只有 10px（2048 宽贴图），线宽 5~7px。游戏里台面在 1280×720
   * 画面上只有约 960px 宽 —— 贴图被压缩到 0.47 倍后再走 mipmap，点的 alpha
   * 被各级 mip 平均成接近 0，实测三个置球点**一个都看不见**，只剩那条
   * 纵贯线（连续线不会被 mip 稀释）。
   * 现在点位放大到直径 40px 上下、线宽统一 ×1.6，屏幕上看是 19~24px 的
   * 圆点和 3.3~5px 的线 —— 与真实球桌（点 ~6mm、线 ~2mm）相比是夸张的，
   * 但这是「看得见」的底线，再小就会被 mipmap 吃掉。
   */
  // ── 开球线：长边 1/4 处，纵贯短边（两端各留 3% 不与库边相接）──
  ctx.strokeStyle = col(ms.alpha)
  ctx.lineWidth = ms.width * 2.2
  if (ms.dotted) ctx.setLineDash([26, 18])
  ctx.beginPath()
  ctx.moveTo(MARK_W * 0.25, MARK_H * 0.03)
  ctx.lineTo(MARK_W * 0.25, MARK_H * 0.97)
  ctx.stroke()
  ctx.setLineDash([])

  // ── 三个点：置球点 / 头部点 / 中点 ──
  // 分级：特效款（glow>0）点位张扬，经典款收一档 —— 与「经典克制/特效张扬」
  // 的视觉调性一致（用户选定的方向）。
  const r = 40 * (ms.glow > 0 ? 1 : 0.85)
  drawSpot(ctx, MARK_W * 0.75, MARK_H * 0.5, r, ms.spot, col) // foot spot
  drawSpot(ctx, MARK_W * 0.25, MARK_H * 0.5, r * 0.85, ms.spot, col) // head spot
  drawSpot(ctx, MARK_W * 0.5, MARK_H * 0.5, r * 0.72, ms.spot, col) // center

  ctx.restore()
  const tex = toTexture(cv)
  tex.colorSpace = SRGBColorSpace
  /**
   * ⚠️ 必须关掉 mipmap（v1.4.4 实测）。
   *
   * 覆盖层是**单张不平铺**的整台贴图：2048px 宽在游戏俯视画面上只占约
   * 512px，采样率 0.25。开 mipmap 时采样落在 mip2（512×256）上，孤立的
   * 小圆点（实心核只有几个像素）被逐级平均，alpha 被稀释到接近 0 —— 三个
   * 置球点**一个都看不见**；而纵贯的开球线因为沿一个方向连续，平均不掉，
   * 所以只有线可见。这正是「同一个贴图里画的东西，有的看得见有的看不见」
   * 的全部原因。关掉 mipmap + 各向异性拉到 8，点就回来了。
   */
  tex.generateMipmaps = false
  tex.minFilter = LinearFilter
  tex.magFilter = LinearFilter
  tex.anisotropy = 8
  tex.needsUpdate = true
  markCache.set(tableSkinId, tex)
  return tex
}

/**
 * 置球点样式（7 种）。
 *
 * 全部为径向渐变/环带这类**中心对称**画法：置球点在真实球桌上就是一枚
 * 嵌进台呢的小圆片（象牙、珍珠贝或金属），不适合用任何方向性图案。
 */
export function drawSpot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  kind: string,
  col: (a: number) => string
): void {
  /**
   * 实心底盘（v1.4.4）。
   *
   * 没有它，pearl / frost 这类**径向渐变**样式的中心虽然 alpha 高，但真正
   * 不透明的区域只有几个像素；贴图缩到屏幕尺寸后走 mipmap 逐级平均，核心
   * alpha 被稀释到接近 0 —— 实测经典款置球点在 1280×720 画面上**完全
   * 看不见**（差异 0），而同一张贴画的连续开球线却清晰可见。
   * 真实球桌的置球点本来就是一枚嵌进台呢的实心圆片，所以先铺一层不透明
   * 底再叠样式，既修了可见性，也更写实。
   */
  ctx.fillStyle = col(0.85)
  ctx.beginPath()
  ctx.arc(x, y, r * 0.55, 0, Math.PI * 2)
  ctx.fill()

  switch (kind) {
    case "pearl": {
      // 珍珠贝：中心亮、边缘收，带一圈极淡的晕
      const g = ctx.createRadialGradient(
        x - r * 0.3,
        y - r * 0.3,
        r * 0.1,
        x,
        y,
        r
      )
      g.addColorStop(0, "rgba(255,255,255,0.95)")
      g.addColorStop(0.55, col(0.72))
      g.addColorStop(1, col(0.28))
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = col(0.35)
      ctx.lineWidth = r * 0.15
      ctx.stroke()
      break
    }
    case "gem": {
      // 宝石：主题色实体 + 亮心 + 深色内环
      ctx.fillStyle = col(0.8)
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = "rgba(0,0,0,0.35)"
      ctx.lineWidth = r * 0.2
      ctx.stroke()
      const g = ctx.createRadialGradient(
        x - r * 0.35,
        y - r * 0.35,
        0,
        x,
        y,
        r * 0.6
      )
      g.addColorStop(0, "rgba(255,255,255,0.85)")
      g.addColorStop(1, "rgba(255,255,255,0)")
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()
      break
    }
    case "gold": {
      // 鎏金：金属环 + 中心亮点（环比实体更有「镶嵌」感）
      ctx.strokeStyle = col(0.9)
      ctx.lineWidth = r * 0.3
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.stroke()
      ctx.fillStyle = col(0.35)
      ctx.beginPath()
      ctx.arc(x, y, r * 0.72, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = "rgba(255,250,225,0.9)"
      ctx.beginPath()
      ctx.arc(x - r * 0.25, y - r * 0.25, r * 0.22, 0, Math.PI * 2)
      ctx.fill()
      break
    }
    case "frost": {
      // 霜白：冷白径向 + 虚线外环（呼应蓝宝石的冰裂主题）
      const g = ctx.createRadialGradient(x, y, 0, x, y, r)
      g.addColorStop(0, "rgba(255,255,255,0.9)")
      g.addColorStop(1, col(0.25))
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(x, y, r * 0.8, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = col(0.5)
      ctx.lineWidth = r * 0.15
      ctx.setLineDash([4, 4])
      ctx.beginPath()
      ctx.arc(x, y, r * 1.25, 0, Math.PI * 2)
      ctx.stroke()
      ctx.setLineDash([])
      break
    }
    case "obsidian": {
      // 黑曜石：暗色实体 + 一道弧形高光（黑玻璃的辨识特征）
      ctx.fillStyle = "rgba(18,20,24,0.85)"
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = col(0.6)
      ctx.lineWidth = r * 0.2
      ctx.stroke()
      ctx.strokeStyle = "rgba(255,255,255,0.55)"
      ctx.lineWidth = r * 0.2
      ctx.beginPath()
      ctx.arc(x, y, r * 0.62, Math.PI * 1.05, Math.PI * 1.6)
      ctx.stroke()
      break
    }
    case "glow": {
      // 发光：强径向渐变（外圈透明）+ 过曝亮心
      const g = ctx.createRadialGradient(x, y, 0, x, y, r * 1.6)
      g.addColorStop(0, "rgba(255,255,255,0.98)")
      g.addColorStop(0.35, col(0.95))
      g.addColorStop(1, col(0))
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(x, y, r * 1.6, 0, Math.PI * 2)
      ctx.fill()
      break
    }
    case "candy": {
      // 糖果：粉白圆片 + 亮边环 + 高光点
      ctx.fillStyle = "rgba(255,255,255,0.92)"
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = col(0.85)
      ctx.lineWidth = r * 0.25
      ctx.stroke()
      ctx.fillStyle = "rgba(255,255,255,1)"
      ctx.beginPath()
      ctx.arc(x - r * 0.3, y - r * 0.32, r * 0.24, 0, Math.PI * 2)
      ctx.fill()
      break
    }
    default: {
      ctx.fillStyle = col(0.7)
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()
    }
  }
}
