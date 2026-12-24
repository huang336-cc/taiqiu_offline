/** 桌框木纹画布、装饰镶线与发光边绘制。 */

import { getTableSkin } from "../../utils/settings"
import { toTexture } from "../texture-canvas"
import { Texture } from "three"
import { hex } from "./kit"

// ============ 桌框贴图（含发光边） ============

/**
 * v1.3.88：桌框木纹画布（颜色贴图）。
 *
 * 为什么重做：桌框在**俯视机位下占画面 67.5%**，是最大的表面，但此前
 * 画布只有 **256×64**，铺到那么大的面积上必然糊成一片；而且木纹只有
 * 「平行拉丝 + 一个节疤」，缺少真实木材的结构，俯视下就像一块上过色的塑料。
 *
 * 本版三处升级：
 *   1. 画布 **256×64 → 1024×256**（16 倍像素），细节经得起放大；
 *   2. 木纹从「平行拉丝」改成 **年轮 + 导管** 双结构 —— 真实木材的
 *      弦切面上，主导特征是**沿纤维方向拉长的椭圆年轮**，不是等距直线；
 *   3. 补法线 / 粗糙度贴图（见 getFrameNormalTexture /
 *      getFrameRoughnessTexture），让木纹在光下有真实的明暗凹凸。
 *
 * 平铺约束：年轮沿 x 方向是周期函数（整数周期）→ 水平无缝；
 * 沿 y 方向用「距中心的距离」生成环，并在上下边缘做淡出 → 垂直也接得上。
 */
export function buildFrameCanvas(
  def: ReturnType<typeof getTableSkin>
): HTMLCanvasElement {
  const FW = 1024
  const FH = 256
  const cv = document.createElement("canvas")
  cv.width = FW
  cv.height = FH
  const ctx = cv.getContext("2d")!

  // 底色
  ctx.fillStyle = hex(def.frameColor)
  ctx.fillRect(0, 0, FW, FH)

  if (!def.frameGlow) {
    const TAU = Math.PI * 2

    /**
     * ⚠️ v1.3.88 关键教训：木纹要**提亮**表达，不是**加深**。
     *
     * 首版用 `rgba(20,10,4,0.16)` 这类近乎全黑的线去画沟槽。但桌框底色
     * `frameColor` 本身已经是很深的棕（如 `0x6a4a1a`，8bit 最大通道仅 106），
     * 再往上叠黑线 → 整条桌框糊成一条暗带，木纹完全看不见（实测
     * 裁图确认「几乎被压成一条暗色带」）。
     *
     * 正确做法是**两头都走**，且以提亮为主：
     *   · 浅色纤维（提亮）—— 主表达，让木纹真正"亮"出来；
     *   · 深色沟槽（压暗）—— 仅作辅助，幅度必须远小于提亮。
     * 这样木纹才是在底色上「浮」出来的，而不是被压进去的。
     */
    const KL = (x: number, y: number) => ((x % y) + y) % y

    // ── 结构一：年轮（疏密不均）──
    // 真实木材的年轮间距**不等宽**（生长速度随季节变化）。用非线性的
    // 位置映射来制造疏密不均，避免等距平行线那种「斑马纹」的假感。
    for (let i = 0; i < 460; i++) {
      const t0 = i / 460
      // 非线性映射：t^1.6 让靠近一侧的环更密、另一侧更疏
      const y0 = Math.pow(t0, 1.6) * FH
      const sway = 2.5 + KL(i * 7919, 11) * 0.45

      // 主年轮：提亮的高光纤维
      const bright = 0.05 + KL(i * 104729, 100) / 700
      ctx.strokeStyle = "rgba(226,190,138," + bright.toFixed(3) + ")"
      ctx.lineWidth = 1.0 + KL(i * 31, 10) * 0.14
      ctx.beginPath()
      for (let x = 0; x <= FW; x += 4) {
        // 整数周期（2/3/5）保证 x=0 与 x=FW 取值相同 → 水平平铺无缝
        const y =
          y0 +
          Math.sin((x / FW) * TAU * 2 + i * 0.7) * sway * 0.5 +
          Math.sin((x / FW) * TAU * 3 + i * 1.3) * sway * 0.3
        if (x === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.stroke()

      // 伴随的深色沟槽：每 6 条才来一条，且幅度明显小于提亮线
      if (i % 6 === 0) {
        const dark = 0.035 + KL(i * 53, 60) / 1400
        ctx.strokeStyle = "rgba(28,14,4," + dark.toFixed(3) + ")"
        ctx.lineWidth = 1.6
        ctx.beginPath()
        for (let x = 0; x <= FW; x += 4) {
          const y =
            y0 +
            1.6 +
            Math.sin((x / FW) * TAU * 2 + i * 0.7) * sway * 0.5 +
            Math.sin((x / FW) * TAU * 3 + i * 1.3) * sway * 0.3
          if (x === 0) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        }
        ctx.stroke()
      }
    }

    // ── 结构二：导管（木材的细长孔隙）──
    // 沿纤维方向的短促细线。v1.3.88：以**提亮**为主（浅色导管壁），
    // 深色只占少数 —— 深色在深色底上不可见（见上方注释）。
    for (let i = 0; i < 340; i++) {
      const y0 = ((i * 613) % FH) + ((i * 17) % 7) * 0.15
      const x0 = (i * 3571) % FW
      const len = 30 + ((i * 97) % 190)
      const isDark = i % 4 === 0
      const alpha = isDark
        ? 0.03 + ((i * 53) % 40) / 1600
        : 0.05 + ((i * 53) % 60) / 700
      ctx.strokeStyle = isDark
        ? "rgba(28,14,4," + alpha.toFixed(3) + ")"
        : "rgba(232,198,146," + alpha.toFixed(3) + ")"
      ctx.lineWidth = 0.6 + ((i * 11) % 5) * 0.18
      ctx.beginPath()
      for (let x = 0; x <= len; x += 4) {
        const y = y0 + Math.sin((x / len) * Math.PI) * 1.6
        if (x === 0) ctx.moveTo(x0 + x, y)
        else ctx.lineTo(x0 + x, y)
      }
      ctx.stroke()
    }

    // ── 结构三：高光丝（浅色纤维，让木纹「浮」出来）──
    // v1.3.88：幅度明显加强（0.025~0.05 → 0.05~0.13）。
    // 这是木纹可见度的**主要来源** —— 之前太小，等于白画。
    for (let i = 0; i < 260; i++) {
      const y0 = ((i * 271) % FH) + ((i * 13) % 5) * 0.3
      const alpha = 0.05 + ((i * 41) % 40) / 500
      ctx.strokeStyle = "rgba(255,238,204," + alpha.toFixed(3) + ")"
      ctx.lineWidth = 0.7 + ((i * 23) % 6) * 0.18
      ctx.beginPath()
      for (let x = 0; x <= FW; x += 4) {
        const y =
          y0 +
          Math.sin((x / FW) * TAU * 2 + i * 1.9) * 2.4 +
          Math.sin((x / FW) * TAU * 5 + i * 0.4) * 1.1
        if (x === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.stroke()
    }

    // ── 结构四：节疤（年轮密集处，2 个）──
    // v1.3.88：提亮相间的同心环。真实节疤是「一圈亮一圈暗」的交替年轮，
    // 只画暗环在深色底上看不见；只画亮环又像贴纸。交替才是对的。
    for (let i = 0; i < 2; i++) {
      const kx = 140 + i * 460
      const ky = 70 + i * 105
      const kr = 26 + i * 12
      let ring = 0
      for (let r = kr; r > 2; r -= 4.5) {
        const bright = ring % 2 === 0
        ctx.strokeStyle = bright
          ? "rgba(235,204,156," + (0.1 * (1 - r / kr) + 0.05).toFixed(3) + ")"
          : "rgba(32,16,5," + (0.09 * (1 - r / kr) + 0.03).toFixed(3) + ")"
        ctx.lineWidth = 1.5
        ctx.beginPath()
        // 椭圆（沿纤维方向拉长）
        ctx.ellipse(kx, ky, r * 1.5, r, 0, 0, TAU)
        ctx.stroke()
        ring++
      }
      const knot = ctx.createRadialGradient(kx, ky, 1, kx, ky, kr * 1.5)
      knot.addColorStop(0, "rgba(26,13,4,0.5)")
      knot.addColorStop(0.55, "rgba(26,13,4,0.18)")
      knot.addColorStop(1, "rgba(26,13,4,0)")
      ctx.fillStyle = knot
      ctx.beginPath()
      ctx.ellipse(kx, ky, kr * 1.5, kr, 0, 0, TAU)
      ctx.fill()
    }
  }

  /**
   * 【v1.4.4】桌框装饰（内镶线 / 中轴暗槽 / 四角包角）。
   *
   * 前提：桌框走三平面 UV（fixFrameUVs），顶面 u=(x-minX)/scale、
   * v=(y-minY)/scale，侧面被挪到 v∈[0.62,0.677] 的独立带（见 assets.ts）。
   * 实测 wood mesh 世界尺寸 3.2917×1.8503×0.1887，scale=3.2917，于是：
   *   · 顶面占据贴图 u∈[0,1]、v∈[0,0.5621] —— flipY 下即 canvas
   *     y∈[(1-0.5621)*256, 256] = [112, 256]；
   *   · 桌框是**环**，内边界是库边外沿（±1.5006 / ±0.7799）→ u∈[0.0441,
   *     0.9559]、v∈[0.0441,0.5177] → canvas 内矩形 (45,123)-(979,245)。
   * 所以能画的只有这条环带，而且 x 方向 311px/m、y 方向 78px/m —— **严重
   * 各向异性**，任何"圆"都会被拉成横椭圆。装饰必须全用直线段。
   *
   * 另外：法线贴图由颜色贴图的亮度场 Sobel 生成，所以这些线画下去会
   * 自动获得对应的凹凸，不需要另画一套法线。
   */
  drawFrameTrim(ctx, def)

  /**
   * 桌框发光边（沿外沿一圈）。
   *
   * ⚠️ v1.4.4 修正：旧版把发光条画在 canvas y=0..14 与 y=242..256。但顶面
   * 只占 v∈[0,0.5621]（flipY 后即 y∈[112,256]）—— **上面那条 v≈0.95~1 的
   * 条子从来没被采样过，等于白画**，只有下面那条看得见，所以发光框一直是
   * 「只有一条边亮」。现在改成沿外沿描一圈，四条边都亮。
   */
  if (def.frameGlow) {
    ctx.strokeStyle = hex(def.frameGlow)
    ctx.globalAlpha = 0.85
    ctx.lineWidth = 9
    ctx.strokeRect(
      TRIM.ox0 + 5,
      TRIM.oyTop + 5,
      TRIM.ox1 - TRIM.ox0 - 10,
      TRIM.oyBot - TRIM.oyTop - 10
    )
    ctx.globalAlpha = 1
  }

  // 鎏金云纹（朱红鎏金款）
  if (def.clothTexture === "cloud") {
    ctx.strokeStyle = "rgba(240,200,96,0.7)"
    ctx.lineWidth = 4
    for (let i = 0; i < 32; i++) {
      const x = i * 32
      ctx.beginPath()
      ctx.moveTo(x, 128)
      ctx.bezierCurveTo(x, 84, x + 16, 84, x + 16, 128)
      ctx.stroke()
    }
  }

  return cv
}

/** 取桌框颜色贴图（内部转 Texture） */
export function buildFrame(def: ReturnType<typeof getTableSkin>): Texture {
  return toTexture(buildFrameCanvas(def))
}

/**
 * 桌框顶面在画布上的可用区域（常量来自实测，见 buildFrameCanvas 注释）。
 * 这些数字**只对这个 GLTF 桌模型成立** —— 换模型必须重测（probe-frameuv.js）。
 */
export const TRIM = {
  /** 桌框外沿矩形（顶面可见区的边界） */
  ox0: 0,
  ox1: 1024,
  oyTop: 112, // v=0.5621
  oyBot: 256, // v=0
  /** 桌框内沿矩形（贴着库边外沿） */
  ix0: 45,
  ix1: 979,
  iyTop: 123, // v=0.5177
  iyBot: 245, // v=0.0441
}

/**
 * 桌框装饰：内镶线 + 中轴暗槽 + 四角包角。
 *
 * 三条原则（都是踩过的坑）：
 *  · 只画**直线段**：贴图 x/y 是 311/78 px per m，画圆会变成横椭圆；
 *  · 线宽 ≤3px：环带在 y 方向只有 11px 高，画粗了会溢出到台面/侧面；
 *  · **提亮为主**：桌框底色是很深的木色（如 0x6a4a1a，最大通道仅 106），
 *    往上叠暗线会糊成一片，只有提亮的线才浮得出来（v1.3.88 教训）。
 */
export function drawFrameTrim(
  ctx: CanvasRenderingContext2D,
  def: ReturnType<typeof getTableSkin>
): void {
  const { ox0, ox1, oyTop, oyBot, ix0, ix1, iyTop, iyBot } = TRIM
  /**
   * 分级（用户选定的「经典克制 / 特效张扬」）：
   * 发光款用主题色 + 更高不透明度，经典款用木色系 + 低不透明度。
   */
  const glow = !!def.frameGlow
  const trimA = glow ? 0.62 : 0.34
  const grooveA = glow ? 0.34 : 0.2
  const cornerA = glow ? 0.72 : 0.4

  const line = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    w: number,
    style: string
  ) => {
    ctx.strokeStyle = style
    ctx.lineWidth = w
    ctx.beginPath()
    ctx.moveTo(x0, y0)
    ctx.lineTo(x1, y1)
    ctx.stroke()
  }
  const colorWithAlpha = (h: number, a: number): string => {
    const r = (h >> 16) & 255
    const g = (h >> 8) & 255
    const b = h & 255
    return `rgba(${r},${g},${b},${a})`
  }

  ctx.save()
  ctx.lineCap = "butt"

  // ── 1. 内镶线：沿内沿一圈的亮线 + 外侧 3px 的一条暗线（双线镶边）──
  const inner = glow
    ? colorWithAlpha(def.frameGlow || 0xf0d8a0, trimA)
    : `rgba(238,212,164,${trimA})`
  ctx.strokeStyle = inner
  ctx.lineWidth = glow ? 2.4 : 1.8
  ctx.strokeRect(ix0, iyTop, ix1 - ix0, iyBot - iyTop)

  // 外侧暗线：让亮线"浮"出来（真实球桌镶线两侧有阴影槽）
  ctx.strokeStyle = `rgba(26,13,4,${grooveA})`
  ctx.lineWidth = 1.2
  ctx.strokeRect(ix0 - 3, iyTop - 3, ix1 - ix0 + 6, iyBot - iyTop + 6)

  // ── 2. 中轴暗槽：沿环带中线一圈（左右带宽 45px、上下带高 11px）──
  const mx0 = (ox0 + ix0) / 2
  const mx1 = (ox1 + ix1) / 2
  const myTop = (oyTop + iyTop) / 2
  const myBot = (oyBot + iyBot) / 2
  ctx.strokeStyle = `rgba(22,11,3,${grooveA * 0.9})`
  ctx.lineWidth = glow ? 2.6 : 2.0
  ctx.strokeRect(mx0, myTop, mx1 - mx0, myBot - myTop)

  // 暗槽旁再补一条极淡的高光丝，避免暗槽看起来像"一条脏线"
  ctx.strokeStyle = glow
    ? colorWithAlpha(def.frameGlow || 0xf0d8a0, 0.22)
    : `rgba(246,226,190,0.14)`
  ctx.lineWidth = 0.9
  ctx.strokeRect(mx0, myTop - 2.5, mx1 - mx0, myBot - myTop + 5)

  // ── 3. 四角包角：角部加粗的 L 形亮线 ──
  // 长度换算：x 311px/m、y 78px/m，取视觉长度 0.30m → 水平 93px、垂直 23px
  const LEN_X = 93
  const LEN_Y = 23
  const cornerCol = glow
    ? colorWithAlpha(def.frameGlow || 0xf0d8a0, cornerA)
    : `rgba(244,220,178,${cornerA})`
  ctx.strokeStyle = cornerCol
  ctx.lineWidth = glow ? 4.5 : 3.2
  const corners: Array<[number, number, number, number]> = [
    // [内沿角点 x, 内沿角点 y, 水平延伸方向, 垂直延伸方向]
    [ix0, iyTop, 1, 1],
    [ix1, iyTop, -1, 1],
    [ix0, iyBot, 1, -1],
    [ix1, iyBot, -1, -1],
  ]
  for (const [cx, cy, sx, sy] of corners) {
    line(cx, cy, cx + LEN_X * sx, cy, ctx.lineWidth, cornerCol)
    line(cx, cy, cx, cy + LEN_Y * sy, ctx.lineWidth, cornerCol)
  }

  ctx.restore()
}
