import { toTexture } from "../texture-canvas"
import { Texture } from "three"
import { capGoggleDisc, capHeartCap, capHexPlates, capScaleRing } from "./caps"
import {
  gripCoarseRubber,
  gripRubberDots,
  gripSiliconeMatte,
  gripWood,
} from "./grips"
import {
  DECOR_END,
  GRIP_END,
  H,
  W,
  band,
  drawMinionFigure,
  drawPeppaFigure,
  drawScales,
  drawWrapped,
  newCanvas,
  ring,
  speckle,
  srand,
  vBand,
} from "./texture-kit"

export function buildDragon(): Texture {
  srand(11)
  const { cv, ctx } = newCanvas()
  const g = ctx.createLinearGradient(0, 0, 0, H)
  g.addColorStop(0, "#5a1414")
  g.addColorStop(0.5, "#3a0d0d")
  g.addColorStop(1, "#220707")
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)
  drawScales(
    ctx,
    26,
    8,
    (r, c) => ((r + c) % 2 ? "#caa23a" : "#9c7a1e"),
    "rgba(40,20,0,0.5)"
  )
  // 剑光斜纹
  ctx.strokeStyle = "rgba(255,240,200,0.55)"
  ctx.lineWidth = 6
  for (let i = -1; i < 4; i++) {
    ctx.beginPath()
    ctx.moveTo(i * 90, 0)
    ctx.lineTo(i * 90 + H * 0.32, H)
    ctx.stroke()
  }
  // 尾部金属金箍
  ctx.fillStyle = "#e8c878"
  ctx.fillRect(0, H - 60, W, 60)
  return toTexture(cv)
}

export function buildAzure(): Texture {
  srand(22)
  const { cv, ctx } = newCanvas()
  const g = ctx.createLinearGradient(0, 0, 0, H)
  g.addColorStop(0, "#1f6f9c")
  g.addColorStop(0.5, "#0e4a6e")
  g.addColorStop(1, "#093b54")
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)
  drawScales(
    ctx,
    28,
    8,
    (r, c) => ((r + c) % 2 ? "#5fd0e0" : "#2f9fc0"),
    "rgba(5,30,45,0.55)"
  )
  // 青色流光
  ctx.strokeStyle = "rgba(180,255,255,0.4)"
  ctx.lineWidth = 4
  ctx.beginPath()
  ctx.moveTo(W / 2, 0)
  ctx.bezierCurveTo(W * 0.9, H * 0.3, W * 0.1, H * 0.7, W / 2, H)
  ctx.stroke()
  ctx.fillStyle = "#3fe0c0"
  ctx.fillRect(0, H - 60, W, 60)
  return toTexture(cv)
}

/** 小黄人（v2.1.9）：黄底 + 周向正反两组完整小黄人角色贴图 */
export function buildMinions(): Texture {
  srand(33)
  const { cv, ctx } = newCanvas()
  const bg = ctx.createLinearGradient(0, 0, W, 0)
  bg.addColorStop(0, "#d9b400")
  bg.addColorStop(0.28, "#ffe23a")
  bg.addColorStop(0.5, "#fff36e")
  bg.addColorStop(0.72, "#ffe23a")
  bg.addColorStop(1, "#d9b400")
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, W, H)
  const figure = () => {
    drawMinionFigure(ctx, W * 0.25, H * 0.3)
    drawMinionFigure(ctx, W * 0.75, H * 0.72)
  }
  drawWrapped(ctx, figure)
  return toTexture(cv)
}

/** 小猪佩奇（v2.1.9）：粉底 + 周向正反两组完整佩奇角色贴图 */
export function buildPeppa(): Texture {
  srand(44)
  const { cv, ctx } = newCanvas()
  const bg = ctx.createLinearGradient(0, 0, W, 0)
  bg.addColorStop(0, "#f275a4")
  bg.addColorStop(0.3, "#ffa9cd")
  bg.addColorStop(0.5, "#ffc4de")
  bg.addColorStop(0.7, "#ffa9cd")
  bg.addColorStop(1, "#f275a4")
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, W, H)
  const figure = () => {
    drawPeppaFigure(ctx, W * 0.25, H * 0.3)
    drawPeppaFigure(ctx, W * 0.75, H * 0.72)
  }
  drawWrapped(ctx, figure)
  for (let i = 0; i < 90; i++) {
    const x = (i * 71 + 13) % W
    const y = (i * 137 + 29) % H
    ctx.fillStyle = "rgba(255,255,255,0.45)"
    ctx.beginPath()
    ctx.arc(x, y, 1.1, 0, Math.PI * 2)
    ctx.fill()
  }
  return toTexture(cv)
}

/** 火麒麟：橙红火焰渐变 + 金色火舌 */
export function buildQilin(): Texture {
  srand(55)
  const { cv, ctx } = newCanvas()
  const g = ctx.createLinearGradient(0, 0, 0, H)
  g.addColorStop(0, "#ff7a1f")
  g.addColorStop(0.5, "#d8320a")
  g.addColorStop(1, "#7a1404")
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)
  // 火舌（wrap 安全）
  drawWrapped(ctx, () => {
    ctx.fillStyle = "rgba(255,220,120,0.85)"
    for (let i = 0; i < 18; i++) {
      const x = (i * 53) % W
      const y = (i * 137) % H
      ctx.beginPath()
      ctx.moveTo(x, y + 40)
      ctx.quadraticCurveTo(x + 22, y - 10, x + 40, y + 30)
      ctx.quadraticCurveTo(x + 18, y + 20, x, y + 40)
      ctx.closePath()
      ctx.fill()
    }
  })
  ctx.fillStyle = "#ffd24a"
  ctx.fillRect(0, H - 60, W, 60)
  return toTexture(cv)
}

/** 奥特曼：银色金属底 + 红色能量条纹 + 六边形护甲块（原创意象，红银配色致敬） */
export function buildUltraman(): Texture {
  srand(66)
  const { cv, ctx } = newCanvas()
  const g = ctx.createLinearGradient(0, 0, 0, H)
  g.addColorStop(0, "#e8eef2")
  g.addColorStop(0.5, "#b9c4cc")
  g.addColorStop(1, "#8c98a2")
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)
  // 金属高光竖纹（wrap 安全）
  drawWrapped(ctx, () => {
    ctx.strokeStyle = "rgba(255,255,255,0.45)"
    ctx.lineWidth = 3
    for (let i = 0; i < W; i += 24) {
      ctx.beginPath()
      ctx.moveTo(i, 0)
      ctx.lineTo(i + 8, H)
      ctx.stroke()
    }
  })
  // 红色能量环带
  ctx.fillStyle = "#c81f1f"
  ctx.fillRect(0, H * 0.22, W, H * 0.05)
  ctx.fillRect(0, H * 0.62, W, H * 0.05)
  // 六边形护甲块
  const hex = (cx: number, cy: number, r: number) => {
    ctx.beginPath()
    for (let k = 0; k < 6; k++) {
      const a = (Math.PI / 3) * k - Math.PI / 6
      const x = cx + r * Math.cos(a)
      const y = cy + r * Math.sin(a)
      if (k === 0) {
        ctx.moveTo(x, y)
      } else {
        ctx.lineTo(x, y)
      }
    }
    ctx.closePath()
    ctx.fillStyle = "#d7dde2"
    ctx.fill()
    ctx.strokeStyle = "#9aa6ae"
    ctx.lineWidth = 2
    ctx.stroke()
  }
  for (let r = 0; r < H; r += 150) {
    hex(W * 0.3, r + 40, 26)
    hex(W * 0.7, r + 110, 26)
  }
  // 尾部红银金箍
  ctx.fillStyle = "#c81f1f"
  ctx.fillRect(0, H - 60, W, 60)
  return toTexture(cv)
}

// ==================== 遗留 6 款主题 · 杆尾（v1.4.3 补齐独立分区） ====================
// 此前这 6 款没有独立杆尾贴图（buildButt 返回 null → 整根共用一张贴图），
// 握把/装饰带/端盖三分区完全缺失，图案在杆尾段被拉伸错位。
// 现按各自母题补齐：握把（grip 工具）+ 装饰带（呼应杆身图案）+ 端盖（专属造型）。

/** 屠龙斩：暗红木握把 + 金鳞装饰带 + 鎏金鳞环端盖 */
export function buildDragonButt(): Texture {
  srand(3111)
  const { cv, ctx } = newCanvas()
  vBand(ctx, 0, 46, [
    [0, "#3a0d0d"],
    [1, "#4a1212"],
  ])
  gripWood(ctx, 46, GRIP_END, "#4a1414", "#2a0b0b", "rgba(215,170,110,0.4)")
  vBand(ctx, GRIP_END, DECOR_END, [
    [0, "#331010"],
    [0.5, "#230a0a"],
    [1, "#160606"],
  ])
  // 金鳞装饰带（呼应杆身龙鳞）
  drawScales(
    ctx,
    5,
    8,
    (r, c) => ((r + c) % 2 ? "#caa23a" : "#9c7a1e"),
    "rgba(40,20,0,0.5)",
    GRIP_END + 10,
    DECOR_END - 10
  )
  capScaleRing(ctx, DECOR_END, "#2a0d0d", "#caa23a", "#9c7a1e", "#e8c878")
  return toTexture(cv)
}

/** 青龙：青蓝木握把 + 青鳞装饰带 + 青玉鳞环端盖 */
export function buildAzureButt(): Texture {
  srand(3222)
  const { cv, ctx } = newCanvas()
  vBand(ctx, 0, 46, [
    [0, "#0e4a6e"],
    [1, "#12557a"],
  ])
  gripWood(ctx, 46, GRIP_END, "#0f4a68", "#09324a", "rgba(140,220,235,0.35)")
  vBand(ctx, GRIP_END, DECOR_END, [
    [0, "#0d4260"],
    [0.5, "#09344c"],
    [1, "#062838"],
  ])
  drawScales(
    ctx,
    5,
    8,
    (r, c) => ((r + c) % 2 ? "#5fd0e0" : "#2f9fc0"),
    "rgba(5,30,45,0.55)",
    GRIP_END + 10,
    DECOR_END - 10
  )
  capScaleRing(ctx, DECOR_END, "#0a3a52", "#5fd0e0", "#2f9fc0", "#3fe0c0")
  return toTexture(cv)
}

/** 小黄人：蓝色工装橡胶点阵握把 + 黄色装饰带（蓝口袋线）+ 护目镜圆盘端盖 */
export function buildMinionsButt(): Texture {
  srand(3333)
  const { cv, ctx } = newCanvas()
  vBand(ctx, 0, 46, [
    [0, "#f4d000"],
    [1, "#e0bd00"],
  ])
  gripRubberDots(ctx, 46, GRIP_END)
  vBand(ctx, GRIP_END, DECOR_END, [
    [0, "#f4d000"],
    [0.5, "#e5c400"],
    [1, "#cfae00"],
  ])
  // 工装裤口袋线（双蓝条）
  const dh = DECOR_END - GRIP_END
  band(ctx, GRIP_END + dh * 0.4, GRIP_END + dh * 0.46, "#1f6fb2")
  band(ctx, GRIP_END + dh * 0.56, GRIP_END + dh * 0.62, "#1f6fb2")
  capGoggleDisc(ctx, DECOR_END)
  return toTexture(cv)
}

/** 小猪佩奇：粉色柔雾硅胶握把 + 深粉装饰带 + 白色爱心端盖 */
export function buildPeppaButt(): Texture {
  srand(3444)
  const { cv, ctx } = newCanvas()
  vBand(ctx, 0, 46, [
    [0, "#ff9ec4"],
    [1, "#ff8fbb"],
  ])
  gripSiliconeMatte(ctx, 46, GRIP_END, "#ffaed0", "#f790ba")
  vBand(ctx, GRIP_END, DECOR_END, [
    [0, "#ff86b4"],
    [0.5, "#f2739f"],
    [1, "#e2618e"],
  ])
  speckle(ctx, GRIP_END, DECOR_END, 500, "rgba(255,255,255,0.18)", 1.4)
  capHeartCap(ctx, DECOR_END)
  return toTexture(cv)
}

/** 火麒麟：深红粗纹橡胶握把 + 火舌装饰带 + 鎏金鳞环端盖 */
export function buildQilinButt(): Texture {
  srand(3555)
  const { cv, ctx } = newCanvas()
  vBand(ctx, 0, 46, [
    [0, "#d8320a"],
    [1, "#b82a08"],
  ])
  gripCoarseRubber(ctx, 46, GRIP_END)
  vBand(ctx, GRIP_END, DECOR_END, [
    [0, "#a32608"],
    [0.5, "#8a1f06"],
    [1, "#6e1804"],
  ])
  // 火舌点缀（呼应杆身）
  ctx.fillStyle = "rgba(255,220,120,0.72)"
  for (let i = 0; i < 10; i++) {
    const x = (i * 61 + 17) % W
    const y = GRIP_END + 12 + ((i * 53) % (DECOR_END - GRIP_END - 30))
    ctx.beginPath()
    ctx.moveTo(x, y + 26)
    ctx.quadraticCurveTo(x + 15, y - 6, x + 27, y + 20)
    ctx.quadraticCurveTo(x + 12, y + 13, x, y + 26)
    ctx.closePath()
    ctx.fill()
  }
  capScaleRing(ctx, DECOR_END, "#7a1404", "#ffd24a", "#ff9a2a", "#e8c878")
  return toTexture(cv)
}

/** 奥特曼：银灰橡胶点阵握把 + 红色能量环装饰带 + 六角护甲端盖 */
export function buildUltramanButt(): Texture {
  srand(3666)
  const { cv, ctx } = newCanvas()
  vBand(ctx, 0, 46, [
    [0, "#c3ccd4"],
    [1, "#b3bec8"],
  ])
  gripRubberDots(ctx, 46, GRIP_END, ["#aeb9c2", "#8f9aa4", "#6f7a84"])
  vBand(ctx, GRIP_END, DECOR_END, [
    [0, "#b9c4cc"],
    [0.5, "#9aa6ae"],
    [1, "#7e8a92"],
  ])
  // 红色能量环带（呼应杆身）
  const dh = DECOR_END - GRIP_END
  ring(ctx, GRIP_END + dh * 0.26, dh * 0.09, "#c81f1f", {
    edge: "rgba(255,255,255,0.4)",
  })
  ring(ctx, GRIP_END + dh * 0.6, dh * 0.06, "#c81f1f")
  capHexPlates(ctx, DECOR_END)
  return toTexture(cv)
}
