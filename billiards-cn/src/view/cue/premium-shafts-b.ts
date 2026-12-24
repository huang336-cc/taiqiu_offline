import { toTexture } from "../texture-canvas"
import { Texture } from "three"
import {
  H,
  W,
  band,
  drawWrapped,
  newCanvas,
  ring,
  rr,
  speckle,
  srand,
  vBand,
} from "./texture-kit"

/** 虚空裂隙：纯哑光炭黑金属 + 纵向凹陷裂隙（内填半透幽紫） */
export function buildXukonglilieShaft(): Texture {
  srand(707)
  const { cv, ctx } = newCanvas()
  vBand(ctx, 0, H, [
    [0, "#191919"],
    [0.35, "#111112"],
    [0.7, "#0c0c0d"],
    [1, "#070708"],
  ])
  // 纯哑光：极细均匀磨砂，几乎无高光
  speckle(ctx, 0, H, 3600, "rgba(255,255,255,0.045)", 1.2)
  speckle(ctx, 0, H, 3000, "rgba(0,0,0,0.35)", 1.2)
  // 纵向分布数道凹陷裂隙
  const rifts = 5
  for (let i = 0; i < rifts; i++) {
    const x0 = ((i + 0.5) * W) / rifts + rr(-14, 14)
    const wdt = rr(7, 15)
    // 凹陷：先画暗槽（凹陷阴影）
    ctx.fillStyle = "rgba(0,0,0,0.85)"
    ctx.fillRect(x0 - wdt / 2 - 2, 0, wdt + 4, H)
    // 裂隙内部填充半透幽紫材质
    const g = ctx.createLinearGradient(0, 0, 0, H)
    g.addColorStop(0, "rgba(90,45,160,0.5)")
    g.addColorStop(0.5, "rgba(155,92,255,0.8)")
    g.addColorStop(1, "rgba(90,45,160,0.5)")
    ctx.fillStyle = g
    ctx.fillRect(x0 - wdt / 2, 0, wdt, H)
    // 内壁高光（凹陷边缘）
    ctx.fillStyle = "rgba(200,170,255,0.35)"
    ctx.fillRect(x0 - wdt / 2, 0, 1.6, H)
    ctx.fillStyle = "rgba(120,80,190,0.5)"
    ctx.fillRect(x0 + wdt / 2 - 1.6, 0, 1.6, H)
    // 裂隙走向轻微起伏（利落但不呆板）
    ctx.save()
    ctx.globalCompositeOperation = "destination-out"
    ctx.fillStyle = "rgba(0,0,0,0.5)"
    for (let y = 0; y < H; y += 40) {
      ctx.fillRect(x0 - wdt / 2 + Math.sin(y * 0.012 + i) * 2.2, y, 2.2, 22)
    }
    ctx.restore()
  }
  return toTexture(cv)
}

/** 幽刺夜影：炭黑金属 + 放射状尖刺暗纹 + 小块深海贝母幻彩 */
export function buildYouciyeyingShaft(): Texture {
  srand(808)
  const { cv, ctx } = newCanvas()
  vBand(ctx, 0, H, [
    [0, "#3d3d47"],
    [0.35, "#23232b"],
    [0.7, "#18181e"],
    [1, "#0e0e12"],
  ])
  // 金属细磨砂
  speckle(ctx, 0, H, 2400, "rgba(255,255,255,0.06)", 1.3)
  speckle(ctx, 0, H, 1800, "rgba(0,0,0,0.3)", 1.3)
  // 放射状尖刺暗纹（顺着杆身排布，尖刺朝杆头方向；wrap 安全）
  ctx.save()
  drawWrapped(ctx, () => {
    for (let i = 0; i < 76; i++) {
      const x = rr(0, W)
      const y = rr(-40, H)
      const h = rr(30, 74)
      const w = rr(9, 20)
      const g = ctx.createLinearGradient(x, y, x, y + h)
      g.addColorStop(0, "rgba(6,6,9,0.9)")
      g.addColorStop(1, "rgba(6,6,9,0.15)")
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.moveTo(x - w / 2, y + h)
      ctx.lineTo(x, y)
      ctx.lineTo(x + w / 2, y + h)
      ctx.closePath()
      ctx.fill()
      // 尖刺侧边微光（金属冷光）
      ctx.strokeStyle = "rgba(180,190,215,0.16)"
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(x - w / 2, y + h)
      ctx.lineTo(x, y)
      ctx.stroke()
    }
  })
  ctx.restore()
  // 局部点缀小块深海贝母（低调幻彩珠光）
  for (let i = 0; i < 16; i++) {
    const x = rr(10, W - 10)
    const y = rr(10, H - 10)
    const r = rr(9, 19)
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(rr(0, Math.PI))
    const g = ctx.createLinearGradient(-r, -r, r, r)
    g.addColorStop(0, "rgba(140,220,255,0.75)")
    g.addColorStop(0.25, "rgba(210,160,255,0.7)")
    g.addColorStop(0.55, "rgba(160,255,230,0.6)")
    g.addColorStop(0.85, "rgba(130,160,220,0.45)")
    g.addColorStop(1, "rgba(80,90,140,0.15)")
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.ellipse(0, 0, r, r * 0.66, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = "rgba(220,235,255,0.42)"
    ctx.lineWidth = 1.2
    ctx.stroke()
    ctx.restore()
  }
  return toTexture(cv)
}

/** 烬火焚风：黑红渐变 + 自然熔岩龟裂（缝隙暗红） */
export function buildJinhuofengfengShaft(): Texture {
  srand(909)
  const { cv, ctx } = newCanvas()
  vBand(ctx, 0, H, [
    [0, "#2a0d06"],
    [0.3, "#4a1207"],
    [0.6, "#240a04"],
    [1, "#100402"],
  ])
  // 厚重粗犷：岩石斑驳
  speckle(ctx, 0, H, 2200, "rgba(0,0,0,0.32)", 1.8)
  speckle(ctx, 0, H, 900, "rgba(120,50,25,0.2)", 1.8)
  // 自然熔岩龟裂纹理：多边形裂纹网
  const pts: [number, number][] = []
  for (let i = 0; i < 90; i++) pts.push([rr(0, W), rr(0, H)])
  ctx.save()
  ctx.lineCap = "round"
  for (const [x, y] of pts) {
    // 每个结点向 3~4 个方向延伸短裂痕
    const dirs = Math.floor(rr(3, 5))
    for (let d = 0; d < dirs; d++) {
      let cx = x
      let cy = y
      let a = rr(0, Math.PI * 2)
      // 暗红底色缝隙（先宽后窄的发光芯）
      ctx.strokeStyle = "rgba(120,20,6,0.85)"
      ctx.lineWidth = rr(4, 8)
      ctx.beginPath()
      ctx.moveTo(cx, cy)
      const steps = Math.floor(rr(2, 5))
      for (let s = 0; s < steps; s++) {
        a += rr(-0.7, 0.7)
        cx += Math.cos(a) * rr(14, 40)
        cy += Math.sin(a) * rr(14, 40)
        ctx.lineTo(cx, cy)
      }
      ctx.stroke()
      // 裂纹内芯余烬（橙红）
      ctx.strokeStyle = `rgba(255,110,30,${rr(0.35, 0.8)})`
      ctx.lineWidth = rr(1.2, 2.6)
      ctx.stroke()
    }
  }
  ctx.restore()
  // 龟裂块面：不规则暗块，增强"厚重"
  ctx.save()
  for (let i = 0; i < 40; i++) {
    const x = rr(0, W)
    const y = rr(0, H)
    const r = rr(18, 52)
    ctx.fillStyle = `rgba(0,0,0,${rr(0.1, 0.28)})`
    ctx.beginPath()
    ctx.moveTo(x + rr(-r, r), y + rr(-r, r))
    for (let k = 0; k < 5; k++) ctx.lineTo(x + rr(-r, r), y + rr(-r, r))
    ctx.closePath()
    ctx.fill()
  }
  ctx.restore()
  return toTexture(cv)
}

/** 云糖幻梦：粉白渐变半透果冻 + 朦胧柔和云朵暗纹 */
export function buildYuntianghuanmengShaft(): Texture {
  srand(1010)
  const { cv, ctx } = newCanvas()
  vBand(ctx, 0, H, [
    [0, "#fff2f7"],
    [0.3, "#ffe0ec"],
    [0.62, "#fbd5e6"],
    [1, "#e9d6ff"],
  ])
  // 朦胧柔和云朵暗纹（wrap 安全）
  ctx.save()
  ctx.filter = "blur(3px)"
  drawWrapped(ctx, () => {
    for (let r = 0; r < 10; r++) {
      for (let c = 0; c < 3; c++) {
        const x = 52 + c * 82 + (r % 2 ? 41 : 0)
        const y = 58 + r * 104
        ctx.fillStyle = "rgba(255,255,255,0.62)"
        ctx.beginPath()
        ctx.arc(x - 17, y, 23, 0, Math.PI * 2)
        ctx.arc(x + 17, y, 23, 0, Math.PI * 2)
        ctx.arc(x, y - 15, 27, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  })
  ctx.restore()
  // 果冻半透：柔和珠光 + 内部通透层次
  for (let i = 0; i < 22; i++) {
    const x = rr(0, W)
    const y = rr(0, H)
    const r = rr(18, 46)
    const g = ctx.createRadialGradient(x, y, 1, x, y, r)
    g.addColorStop(0, "rgba(255,255,255,0.5)")
    g.addColorStop(1, "rgba(255,255,255,0)")
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }
  // 整体色调柔和均匀：轻微提亮
  band(ctx, 0, H, "rgba(255,255,255,0.08)")
  return toTexture(cv)
}

/** 冰晶雪魄：透白半透冰晶 + 内部冰棱丝状纹路 + 薄冰切面轮廓 */
export function buildBingjingxuepoShaft(): Texture {
  srand(1111)
  const { cv, ctx } = newCanvas()
  vBand(ctx, 0, H, [
    [0, "#f4fbff"],
    [0.35, "#dfeeF9"],
    [0.7, "#c2ddf0"],
    [1, "#a6c8e2"],
  ])
  // 内部自然冰棱丝状纹路
  ctx.save()
  ctx.lineCap = "round"
  for (let i = 0; i < 70; i++) {
    const x = rr(0, W)
    const y = rr(0, H)
    const len = rr(50, 190)
    const a = rr(-0.45, 0.45) + Math.PI / 2 // 大致沿杆长
    ctx.strokeStyle = `rgba(255,255,255,${rr(0.5, 0.95)})`
    ctx.lineWidth = rr(0.8, 2.4)
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len)
    ctx.stroke()
    // 冷调冰棱阴影
    ctx.strokeStyle = `rgba(140,185,215,${rr(0.2, 0.5)})`
    ctx.lineWidth = rr(0.6, 1.6)
    ctx.beginPath()
    ctx.moveTo(x + 1.5, y + 1.5)
    ctx.lineTo(x + Math.cos(a) * len + 1.5, y + Math.sin(a) * len + 1.5)
    ctx.stroke()
  }
  ctx.restore()
  // 杆边缘薄冰切面轮廓（沿周向的清脆切面线；wrap 安全）
  ctx.save()
  drawWrapped(ctx, () => {
    for (let i = 0; i < 16; i++) {
      const x = (i * W) / 16 + rr(-5, 5)
      ctx.strokeStyle = "rgba(255,255,255,0.85)"
      ctx.lineWidth = rr(1, 2.6)
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x + rr(-10, 10), H)
      ctx.stroke()
      ctx.strokeStyle = "rgba(150,195,225,0.35)"
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(x + 3, 0)
      ctx.lineTo(x + 3 + rr(-10, 10), H)
      ctx.stroke()
    }
  })
  ctx.restore()
  // 通透干净：整体提亮 + 冷调
  band(ctx, 0, H, "rgba(230,245,255,0.14)")
  return toTexture(cv)
}

/** 万象权杖：黑金撞色金属 + 复古欧式几何浮雕雕花（层次立体） */
export function buildWanxiangquanzhangShaft(): Texture {
  srand(1212)
  const { cv, ctx } = newCanvas()
  vBand(ctx, 0, H, [
    [0, "#241c0f"],
    [0.3, "#14100a"],
    [0.62, "#1b150c"],
    [1, "#0b0805"],
  ])
  // 黑金撞色：沿杆身交替的黑金竖带
  for (let i = 0; i < 8; i++) {
    const x = (i * W) / 8
    ctx.fillStyle = i % 2 ? "rgba(201,162,74,0.16)" : "rgba(0,0,0,0.3)"
    ctx.fillRect(x, 0, W / 8, H)
  }
  // 金属细拉丝
  speckle(ctx, 0, H, 2000, "rgba(255,235,190,0.05)", 1.2)
  // 复古欧式几何浮雕雕花（层次立体：暗底 + 主体 + 高光）
  const motif = (cx: number, cy: number, s: number) => {
    // 浮雕暗底（下沉阴影菱形）
    ctx.strokeStyle = "rgba(0,0,0,0.8)"
    ctx.lineWidth = 6 * s
    ctx.beginPath()
    ctx.moveTo(cx, cy - 30 * s)
    ctx.lineTo(cx + 22 * s, cy)
    ctx.lineTo(cx, cy + 30 * s)
    ctx.lineTo(cx - 22 * s, cy)
    ctx.closePath()
    ctx.stroke()
    // 主体鎏金几何菱格外框
    ctx.strokeStyle = "rgba(201,162,74,0.95)"
    ctx.lineWidth = 2.8 * s
    ctx.beginPath()
    ctx.moveTo(cx, cy - 28 * s)
    ctx.lineTo(cx + 20 * s, cy)
    ctx.lineTo(cx, cy + 28 * s)
    ctx.lineTo(cx - 20 * s, cy)
    ctx.closePath()
    ctx.stroke()
    // 内十字（几何骨架）
    ctx.beginPath()
    ctx.moveTo(cx, cy - 14 * s)
    ctx.lineTo(cx, cy + 14 * s)
    ctx.moveTo(cx - 12 * s, cy)
    ctx.lineTo(cx + 12 * s, cy)
    ctx.stroke()
    // 四角卷草小涡
    ctx.strokeStyle = "rgba(232,200,120,0.85)"
    ctx.lineWidth = 1.8 * s
    for (let k = 0; k < 4; k++) {
      const a = (Math.PI / 2) * k + Math.PI / 4
      const x = cx + Math.cos(a) * 20 * s
      const y = cy + Math.sin(a) * 20 * s
      ctx.beginPath()
      ctx.arc(x, y, 5 * s, a, a + Math.PI * 1.3)
      ctx.stroke()
    }
    // 高光（凸起受光面）
    ctx.strokeStyle = "rgba(255,245,210,0.5)"
    ctx.lineWidth = 1.2 * s
    ctx.beginPath()
    ctx.moveTo(cx, cy - 28 * s)
    ctx.lineTo(cx + 20 * s, cy)
    ctx.lineTo(cx, cy + 28 * s)
    ctx.lineTo(cx - 20 * s, cy)
    ctx.closePath()
    ctx.stroke()
  }
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 2; c++) {
      motif(64 + c * 128, 60 + r * 112, 0.9)
    }
  }
  // 鎏金分隔环
  ring(ctx, H * 0.24, H * 0.022, "#c9a24a", { edge: "rgba(255,245,210,0.55)" })
  ring(ctx, H * 0.68, H * 0.022, "#c9a24a", { edge: "rgba(255,245,210,0.55)" })
  return toTexture(cv)
}
