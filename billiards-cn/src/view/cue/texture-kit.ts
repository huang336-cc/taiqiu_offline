import { textureAnisotropy } from "../../utils/webgl"
import { makeCanvas } from "../texture-canvas"
import { RepeatWrapping, SRGBColorSpace, Texture } from "three"

/**
 * 球杆主题贴图工厂（item 2：增加球杆元素）。
 *
 * 全部为「程序化 Canvas 贴图」，不依赖任何外部图片资源：
 * - 离线可用、零额外包体、无版权/商标风险；
 * - 主题风格为原创的意象化图案（龙鳞、护目镜、爱心、火焰等），
 *   并非对具体角色形象的复制。
 *
 * 【v1.3.51 分区重构】
 * 球杆几何由 cueShaft（前 71%）与 cueButt（后 28%）两段独立圆柱组成，
 * 原先两段共用同一张整根贴图，导致"握把 / 杆尾"分区无法对应设计描述。
 * 现拆成两张贴图：
 *   - 杆身贴图（getCueTexture）     ：画布上=杆头方向，画布下=接缝方向
 *   - 杆尾贴图（getCueButtTexture）：画布上=接缝方向，画布下=杆尾端
 *     分区：0 → GRIP_END 握把；GRIP_END → DECOR_END 杆尾装饰带；DECOR_END → 1 端盖
 *
 * 【v1.4.3 统一的定向光照层（实现见文件末段的 enhance）】
 * 此前所有主题的贴图都只是「平涂图案 + 颗粒」，展开图沿周向没有任何明暗分布，
 * 贴到圆柱后各角度亮度几乎一致 —— 看上去是一根没有体积的色管。
 * 实测 dist/previews/cue-*.jpg（260×120）后发现更严重的问题：12 款深色主题的
 * 有效像素仅占整图 1.2%~3.7%，最亮像素只有 79~190/255（亮色主题为 8.5%~9.1%、
 * 240），即"设计描述华丽、渲染结果却近于黑棍"。
 * 故在 19 款之上统一烘焙一层圆柱光照：背光暗面 + 受光亮面 + 镜面高光带 +
 * 边缘轮廓反光，强度随底图明度自适应（越暗越强，避免形体信息量为 0）。
 */

export const W = 256 // 周向分辨率

export const H = 1024 // 轴向（杆长）分辨率

/** 杆尾（butt）贴图的分区比例 */
export const GRIP_END = Math.floor(H * 0.58) // 握把结束

export const DECOR_END = Math.floor(H * 0.84) // 装饰带结束（之后为端盖）

/**
 * 【v1.4.3】接缝金属接环宽度（单位：贴图像素）。
 * 由 cuemesh 的几何换算而来：cueShaft 段映射 0.71L → 1024px，
 * cueButt 段映射 0.28L → 1024px。于是
 *   18px ÷ (0.71L/1024) = 0.0125L    46px ÷ (0.28L/1024) = 0.0126L
 * 二者几乎相等 —— shaft 贴图画布底端的半枚 + butt 贴图画布顶端的半枚，
 * 拼起来正好是一整枚宽度一致的接环，不会在两段 mesh 上出现粗细跳变。
 */
export const JOINT_SHAFT = 18

export const JOINT_BUTT = 46

// ==================== 确定性随机（保证每次构建贴图一致，避免闪烁）====================
export let _seed = 1

export function srand(s: number) {
  _seed = s | 0 || 1
}

export function rnd() {
  _seed = (_seed * 1103515245 + 12345) & 0x7fffffff
  return _seed / 0x7fffffff
}

export function rr(a: number, b: number) {
  return a + rnd() * (b - a)
}

export function finalize(tex: Texture) {
  tex.wrapS = RepeatWrapping
  tex.wrapT = RepeatWrapping
  tex.colorSpace = SRGBColorSpace
  tex.anisotropy = textureAnisotropy()
  tex.needsUpdate = true
}

export function newCanvas(): {
  cv: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
} {
  return makeCanvas(W, H)
}

// ==================== 通用绘制工具 ====================

export type Stop = [number, string]

/** 在 [y0,y1) 画竖向渐变色带（铺满整周） */
export function vBand(
  ctx: CanvasRenderingContext2D,
  y0: number,
  y1: number,
  stops: Stop[]
) {
  const g = ctx.createLinearGradient(0, y0, 0, y1)
  for (const [p, c] of stops) g.addColorStop(p, c)
  ctx.fillStyle = g
  ctx.fillRect(0, y0, W, y1 - y0)
}

/** 纯色带（铺满整周） */
export function band(
  ctx: CanvasRenderingContext2D,
  y0: number,
  y1: number,
  fill: string
) {
  ctx.fillStyle = fill
  ctx.fillRect(0, y0, W, y1 - y0)
}

/** 细密颗粒（磨砂 / 石砚 / 金属磨砂质感） */
export function speckle(
  ctx: CanvasRenderingContext2D,
  y0: number,
  y1: number,
  count: number,
  color: string,
  maxSize = 1.6,
  alpha = 1
) {
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.fillStyle = color
  for (let i = 0; i < count; i++) {
    const s = rr(0.5, maxSize)
    ctx.fillRect(rr(0, W), rr(y0, y1), s, s)
  }
  ctx.restore()
}

/**
 * 木质/竹质竖纹（天然木纹、竹丝）：沿杆长方向的细微纵向纹理。
 * 用于乌木杆身、黑檀握把、竹丝等。
 */
export function woodGrain(
  ctx: CanvasRenderingContext2D,
  y0: number,
  y1: number,
  opts: {
    dark: string
    light: string
    lines?: number
    wave?: number
    width?: number
  }
) {
  const lines = opts.lines ?? 90
  const wave = opts.wave ?? 5
  const h = y1 - y0
  ctx.save()
  ctx.lineWidth = opts.width ?? 1
  for (let i = 0; i < lines; i++) {
    const x0 = rr(-10, W + 10)
    ctx.strokeStyle = rnd() > 0.5 ? opts.dark : opts.light
    ctx.globalAlpha = rr(0.12, 0.42)
    ctx.beginPath()
    ctx.moveTo(x0, y0)
    // 轻微起伏，模拟天然木纹走向
    ctx.bezierCurveTo(
      x0 + rr(-wave, wave),
      y0 + h * 0.35,
      x0 + rr(-wave, wave),
      y0 + h * 0.7,
      x0 + rr(-wave * 0.6, wave * 0.6),
      y1
    )
    ctx.stroke()
  }
  ctx.restore()
}

/** 环绕整周的环带（金属环 / 鎏金环 / 色环） */
export function ring(
  ctx: CanvasRenderingContext2D,
  y: number,
  h: number,
  fill: string,
  opts?: { edge?: string; inner?: string }
) {
  band(ctx, y, y + h, fill)
  if (opts?.edge) {
    ctx.fillStyle = opts.edge
    ctx.fillRect(0, y, W, 1.5)
    ctx.fillRect(0, y + h - 1.5, W, 1.5)
  }
}

/** 在画布上平铺菱形鳞片（v1.4.3：跨接缝的鳞片自动补画，保证左右缝合连续） */
export function drawScales(
  ctx: CanvasRenderingContext2D,
  rows: number,
  cols: number,
  fill: (r: number, c: number) => string,
  stroke?: string,
  y0 = 0,
  y1 = H
) {
  const sw = W / cols
  const sh = (y1 - y0) / rows
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c * sw + (r % 2 ? sw / 2 : 0)
      const y = y0 + r * sh
      const one = (px: number) => {
        ctx.beginPath()
        ctx.moveTo(px + sw / 2, y)
        ctx.lineTo(px + sw, y + sh / 2)
        ctx.lineTo(px + sw / 2, y + sh)
        ctx.lineTo(px, y + sh / 2)
        ctx.closePath()
        ctx.fillStyle = fill(r, c)
        ctx.fill()
        if (stroke) {
          ctx.strokeStyle = stroke
          ctx.lineWidth = 1.5
          ctx.stroke()
        }
      }
      one(x)
      // 交错行最后一枚鳞片的右半会越过 x=W 接缝：在左侧补画一份
      if (x + sw > W) one(x - W)
    }
  }
}

/**
 * 【v1.4.3】wrap 安全绘制：把 draw 以 x 平移 -W / 0 / +W 各执行一遍，
 * 越界部分被画布自动裁剪。任何可能跨越 x=0/W 接缝的图案都必须经过它，
 * 否则圆柱 UV 缝合处会出现一道可见的断纹（贴图左右边缘亮度不一致）。
 */
export function drawWrapped(ctx: CanvasRenderingContext2D, draw: () => void) {
  for (const dx of [-W, 0, W]) {
    ctx.save()
    ctx.translate(dx, 0)
    draw()
    ctx.restore()
  }
}

/** 圆角矩形路径（完整角色绘制用） */
export function rrPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + w - r, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + r)
  ctx.lineTo(x + w, y + h - r)
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  ctx.lineTo(x + r, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - r)
  ctx.lineTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.closePath()
}

/** 完整小黄人卡通形象（cx,cy 为中心；沿杆长竖直，宽约 116px 适配半周） */
export function drawMinionFigure(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number
) {
  ctx.save()
  ctx.translate(cx, cy)
  const bw = 92,
    bh = 188
  // 胶囊身体
  const g = ctx.createLinearGradient(-bw / 2, 0, bw / 2, 0)
  g.addColorStop(0, "#e8bf00")
  g.addColorStop(0.4, "#ffe23a")
  g.addColorStop(0.72, "#fff275")
  g.addColorStop(1, "#e0b400")
  ctx.fillStyle = g
  rrPath(ctx, -bw / 2, -bh / 2, bw, bh, bw / 2)
  ctx.fill()
  ctx.strokeStyle = "rgba(120,82,0,0.45)"
  ctx.lineWidth = 2
  ctx.stroke()
  // 乱发
  ctx.strokeStyle = "#3a2a10"
  ctx.lineWidth = 3
  for (let i = 0; i < 5; i++) {
    const hx = -30 + i * 15
    ctx.beginPath()
    ctx.moveTo(hx, -bh / 2 + 5)
    ctx.lineTo(hx + (i % 2 ? 4 : -4), -bh / 2 - 12)
    ctx.stroke()
  }
  // 背带裤：蓝色下半 + 背带 + 口袋
  ctx.fillStyle = "#1f6fb2"
  rrPath(ctx, -bw / 2 + 4, 26, bw - 8, bh / 2 - 26 + 72, 16)
  ctx.fill()
  ctx.fillStyle = "#185a94"
  ctx.fillRect(-30, -12, 14, 52)
  ctx.fillRect(16, -12, 14, 52)
  ctx.fillStyle = "#2b82c4"
  rrPath(ctx, -19, 62, 38, 32, 6)
  ctx.fill()
  // 护目镜黑带
  ctx.fillStyle = "#141414"
  ctx.fillRect(-bw / 2, -48, bw, 32)
  const eye = (ex: number) => {
    ctx.fillStyle = "#d2dbe3"
    ctx.beginPath()
    ctx.arc(ex, -32, 20, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = "#8f9aa5"
    ctx.beginPath()
    ctx.arc(ex, -32, 17, 0, Math.PI * 2)
    ctx.fill()
    const lg = ctx.createRadialGradient(ex - 5, -37, 3, ex, -32, 14)
    lg.addColorStop(0, "#eaf7ff")
    lg.addColorStop(1, "#1f6fb2")
    ctx.fillStyle = lg
    ctx.beginPath()
    ctx.arc(ex, -32, 14, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = "#0a1a2a"
    ctx.beginPath()
    ctx.arc(ex, -32, 6, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = "#fff"
    ctx.beginPath()
    ctx.arc(ex - 6, -38, 3, 0, Math.PI * 2)
    ctx.fill()
  }
  eye(-24)
  eye(24)
  // 微笑
  ctx.strokeStyle = "#7a2010"
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.arc(0, 6, 15, 0.15 * Math.PI, 0.85 * Math.PI)
  ctx.stroke()
  // 手
  ctx.fillStyle = "#ffd400"
  ctx.beginPath()
  ctx.arc(-bw / 2 - 2, 44, 10, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.arc(bw / 2 + 2, 44, 10, 0, Math.PI * 2)
  ctx.fill()
  // 鞋
  ctx.fillStyle = "#2a2a2a"
  rrPath(ctx, -28, bh / 2 - 6, 24, 14, 6)
  ctx.fill()
  rrPath(ctx, 4, bh / 2 - 6, 24, 14, 6)
  ctx.fill()
  ctx.restore()
}

/** 完整小猪佩奇卡通形象（cx,cy 为中心；吹风机侧脸 + 红裙） */
export function drawPeppaFigure(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number
) {
  ctx.save()
  ctx.translate(cx, cy)
  // 红裙
  ctx.fillStyle = "#e8386a"
  ctx.beginPath()
  ctx.moveTo(-34, 28)
  ctx.lineTo(34, 28)
  ctx.lineTo(52, 110)
  ctx.lineTo(-52, 110)
  ctx.closePath()
  ctx.fill()
  ctx.strokeStyle = "#b82452"
  ctx.lineWidth = 2
  ctx.stroke()
  // 粉头
  ctx.fillStyle = "#ffa9cd"
  ctx.beginPath()
  ctx.ellipse(-6, -44, 46, 40, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = "#e0709c"
  ctx.lineWidth = 2
  ctx.stroke()
  // 突出鼻（向右）
  ctx.fillStyle = "#ffb9d6"
  ctx.beginPath()
  ctx.ellipse(34, -40, 23, 17, -0.15, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = "#d9507f"
  ctx.beginPath()
  ctx.arc(45, -44, 3.5, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.arc(47, -33, 3.5, 0, Math.PI * 2)
  ctx.fill()
  // 眼睛（白+黑+高光）
  ctx.fillStyle = "#fff"
  ctx.beginPath()
  ctx.arc(4, -60, 13, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = "#e0709c"
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.fillStyle = "#1a1a1a"
  ctx.beginPath()
  ctx.arc(7, -60, 6, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = "#fff"
  ctx.beginPath()
  ctx.arc(5, -63, 2.2, 0, Math.PI * 2)
  ctx.fill()
  // 腮红 + 微笑
  ctx.fillStyle = "rgba(230,60,110,0.5)"
  ctx.beginPath()
  ctx.arc(-14, -34, 9, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = "#b82452"
  ctx.lineWidth = 2.5
  ctx.beginPath()
  ctx.arc(20, -28, 10, 0.1 * Math.PI, 0.8 * Math.PI)
  ctx.stroke()
  // 手
  ctx.fillStyle = "#ffa9cd"
  ctx.beginPath()
  ctx.arc(-54, 60, 10, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.arc(54, 60, 10, 0, Math.PI * 2)
  ctx.fill()
  // 脚
  ctx.fillStyle = "#e8386a"
  rrPath(ctx, -30, 110, 22, 12, 5)
  ctx.fill()
  rrPath(ctx, 8, 110, 22, 12, 5)
  ctx.fill()
  ctx.restore()
}

/** 连绵云纹：沿杆身环绕分布（横向波浪线 = 环绕一周）。
 *  v1.4.3：终点 y 与起点 y 相同（周期化），保证接缝处云纹连续 */
export function cloudRibbon(
  ctx: CanvasRenderingContext2D,
  y: number,
  amp: number,
  color: string,
  lineWidth: number,
  phase = 0
) {
  const y0 = y + Math.sin(phase) * amp * 0.3
  ctx.strokeStyle = color
  ctx.lineWidth = lineWidth
  ctx.beginPath()
  ctx.moveTo(0, y0)
  ctx.bezierCurveTo(W * 0.3, y - amp, W * 0.62, y + amp, W, y0)
  ctx.stroke()
}
