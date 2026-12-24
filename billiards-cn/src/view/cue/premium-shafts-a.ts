import { toTexture } from "../texture-canvas"
import { Texture } from "three"
import {
  H,
  W,
  band,
  cloudRibbon,
  drawWrapped,
  newCanvas,
  rr,
  speckle,
  srand,
  vBand,
  woodGrain,
} from "./texture-kit"

// ==================== 12 款特色球杆皮肤 · 杆身 ====================

/** 墨云龙阙：乌墨黑致密木质杆身 + 暗金龙鳞 + 连绵云纹环绕 */
export function buildMoyunlongqueShaft(): Texture {
  srand(101)
  const { cv, ctx } = newCanvas()
  // 乌墨黑致密木质基底
  vBand(ctx, 0, H, [
    [0, "#2a2318"],
    [0.35, "#1a1610"],
    [0.7, "#221d13"],
    [1, "#14110b"],
  ])
  woodGrain(ctx, 0, H, {
    dark: "rgba(0,0,0,0.55)",
    light: "rgba(150,130,90,0.16)",
    lines: 150,
    wave: 4,
    width: 1,
  })
  // 表层浮刻细腻暗金龙鳞：小型菱形，中心暗、边缘微凸，整体压低对比度
  // v1.22.4：每片鳞补「左上受光 / 右下背光」的斜向受光 + 内高光边，
  // 浮雕从单色径向块升级为有体积的凸鳞，暗部仍压住保住黑金调。
  const rows = 44
  const cols = 16
  const sw = W / cols
  const sh = H / rows
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c * sw + (r % 2 ? sw / 2 : 0)
      const y = r * sh
      const cx = x + sw / 2
      const cy = y + sh / 2
      const diamond = () => {
        ctx.beginPath()
        ctx.moveTo(cx, y)
        ctx.lineTo(x + sw, cy)
        ctx.lineTo(cx, y + sh)
        ctx.lineTo(x, cy)
        ctx.closePath()
      }
      // 浮雕凸面：中心深、边缘微亮的径向渐变
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, sw * 0.55)
      g.addColorStop(0, "rgba(45,35,12,0.25)")
      g.addColorStop(0.55, "rgba(115,95,42,0.55)")
      g.addColorStop(0.85, "rgba(145,120,55,0.22)")
      g.addColorStop(1, "rgba(0,0,0,0)")
      ctx.fillStyle = g
      diamond()
      ctx.fill()
      // 斜向受光：左上微亮 + 右下压暗，裁在鳞形内形成凸起体积
      ctx.save()
      diamond()
      ctx.clip()
      const light = ctx.createLinearGradient(x, y, x + sw, y + sh)
      light.addColorStop(0, "rgba(226,196,120,0.30)")
      light.addColorStop(0.45, "rgba(160,132,64,0.06)")
      light.addColorStop(1, "rgba(0,0,0,0.34)")
      ctx.fillStyle = light
      ctx.fillRect(x, y, sw, sh)
      ctx.restore()
      // 上缘内高光（受光侧描线），下缘暗金勾边
      ctx.strokeStyle = "rgba(232,204,132,0.42)"
      ctx.lineWidth = 1.1
      ctx.beginPath()
      ctx.moveTo(x, cy)
      ctx.lineTo(cx, y)
      ctx.lineTo(x + sw, cy)
      ctx.stroke()
      ctx.strokeStyle = "rgba(120,92,38,0.35)"
      ctx.beginPath()
      ctx.moveTo(x + sw, cy)
      ctx.lineTo(cx, y + sh)
      ctx.lineTo(x, cy)
      ctx.stroke()
    }
  }
  // 连绵云纹顺着杆身弧度环绕分布
  for (let i = 0; i < 7; i++) {
    const y = H * (0.06 + i * 0.135)
    cloudRibbon(ctx, y, 13, "rgba(220,182,94,0.46)", 3.2, i * 0.8)
    cloudRibbon(ctx, y + 7, 8, "rgba(220,182,94,0.26)", 1.6, i * 0.8 + 1)
  }
  // 低调厚重：整体轻微压暗（v1.22.1 由 0.12 降到 0.04，保住龙鳞/云纹可辨度）
  band(ctx, 0, H, "rgba(0,0,0,0.04)")
  return toTexture(cv)
}

/** 青竹听风：浅青仿竹杆身 + 分段竹节 + 细银勾边 + 纵向竹丝 */
export function buildQingzhutingfengShaft(): Texture {
  srand(202)
  const { cv, ctx } = newCanvas()
  // v1.22.5：颜色层次增强 —— 竹青（黄绿）→ 中段鲜绿 → 竹梢（墨绿），
  // 多段色阶模拟新鲜竹竿的自然渐变，比旧版四段更丰富。
  vBand(ctx, 0, H, [
    [0, "#e2f0b8"],
    [0.16, "#cbe69a"],
    [0.38, "#a6d576"],
    [0.6, "#82bd58"],
    [0.82, "#5c9d40"],
    [1, "#3f7a2e"],
  ])
  // 纵向竹丝纹理：加密 + 双色（深绿纤维 + 浅黄高光丝），增强天然质感
  woodGrain(ctx, 0, H, {
    dark: "rgba(48,88,32,0.42)",
    light: "rgba(245,252,210,0.5)",
    lines: 240,
    wave: 1.2,
    width: 1,
  })
  // 竹节对应几何凸起：7 节，沿杆身 u=0.12~0.9（与 cueGeometry 竹节位置一致）。
  // 贴图上画「节下深轮毂 + 节环高光 + 节上亮边」，配合几何鼓包形成写实竹节。
  const NODE_COUNT = 7
  const NODE_START = 0.12
  const NODE_END = 0.9
  for (let i = 0; i < NODE_COUNT; i++) {
    const u = NODE_START + (NODE_END - NODE_START) * (i / (NODE_COUNT - 1))
    const y = H * u
    const gh = H * 0.026 // 节间带宽
    // 节环主体：中间深绿轮毂，两侧向外柔化（竹节"节"的暗部）
    const g = ctx.createLinearGradient(0, y - gh, 0, y + gh)
    g.addColorStop(0, "rgba(58,100,36,0)")
    g.addColorStop(0.3, "rgba(52,92,30,0.5)")
    g.addColorStop(0.46, "rgba(38,74,24,0.85)")
    g.addColorStop(0.54, "rgba(44,82,28,0.8)")
    g.addColorStop(0.72, "rgba(70,112,42,0.35)")
    g.addColorStop(1, "rgba(70,112,42,0)")
    ctx.fillStyle = g
    ctx.fillRect(0, y - gh, W, gh * 2)
    // 节环高光边（节凸起受光侧的浅黄绿细线）
    ctx.strokeStyle = "rgba(232,246,180,0.85)"
    ctx.lineWidth = 2.4
    ctx.beginPath()
    ctx.moveTo(0, y - gh * 0.42)
    ctx.lineTo(W, y - gh * 0.42)
    ctx.stroke()
    ctx.strokeStyle = "rgba(206,232,150,0.55)"
    ctx.lineWidth = 1.4
    ctx.beginPath()
    ctx.moveTo(0, y + gh * 0.5)
    ctx.lineTo(W, y + gh * 0.5)
    ctx.stroke()
    // 节下极细暗线（节的收腰阴影）
    ctx.strokeStyle = "rgba(30,64,20,0.5)"
    ctx.lineWidth = 1.2
    ctx.beginPath()
    ctx.moveTo(0, y + gh * 0.78)
    ctx.lineTo(W, y + gh * 0.78)
    ctx.stroke()
  }
  return toTexture(cv)
}

/** 凤羽鎏金：黑檀底 + 鲍鱼贝珍珠层羽片（随角干涉色 + 火焰纹）+ 鎏金双线勾边 */
export function buildFengyuliujinShaft(): Texture {
  srand(303)
  const { cv, ctx } = newCanvas()
  vBand(ctx, 0, H, [
    [0, "#231b13"],
    [0.35, "#120d08"],
    [0.7, "#0d0906"],
    [1, "#070504"],
  ])
  woodGrain(ctx, 0, H, {
    dark: "rgba(0,0,0,0.6)",
    light: "rgba(160,130,90,0.14)",
    lines: 120,
    wave: 3,
  })
  // 鲍鱼贝羽片：每片带多层干涉色（青绿→蓝→紫→粉→暖金）、火焰状亮带
  // 与放射羽枝，鎏金双线勾边。相比旧版"单条线性渐变彩条"，干涉色随
  // 羽片位置错相、且被限制在羽形内，摆脱塑料彩条观感。wrap 安全。
  drawWrapped(ctx, () => {
    for (let r = 0; r < 11; r++) {
      for (let c = 0; c < 3; c++) {
        const x = 46 + c * 84 + (r % 2 ? 42 : 0)
        const y = 54 + r * 92
        ctx.save()
        ctx.translate(x, y)
        ctx.rotate(-0.35 + (c - 1) * 0.22)
        const hue0 = (r * 29 + c * 63) % 360
        // 羽形路径复用：填色 / 裁剪 / 描边共用同一轮廓，保证三者严丝合缝
        const featherPath = () => {
          ctx.beginPath()
          ctx.moveTo(0, -40)
          ctx.bezierCurveTo(24, -22, 24, 22, 0, 40)
          ctx.bezierCurveTo(-10, 22, -10, -22, 0, -40)
          ctx.closePath()
        }
        // 珍珠层干涉色：低饱和偏冷的多段渐变
        const g = ctx.createLinearGradient(-28, -36, 26, 36)
        g.addColorStop(0.0, `hsla(${hue0}, 42%, 72%, 0.90)`)
        g.addColorStop(0.24, `hsla(${(hue0 + 42) % 360}, 54%, 63%, 0.86)`)
        g.addColorStop(0.5, `hsla(${(hue0 + 98) % 360}, 48%, 58%, 0.88)`)
        g.addColorStop(0.76, `hsla(${(hue0 + 168) % 360}, 52%, 64%, 0.84)`)
        g.addColorStop(1.0, `hsla(${(hue0 + 42) % 360}, 58%, 70%, 0.90)`)
        ctx.fillStyle = g
        featherPath()
        ctx.fill()
        // 贝母火焰纹 + 放射羽枝，裁在羽形内（贝母随角变色的关键层次）
        ctx.save()
        featherPath()
        ctx.clip()
        for (let k = 0; k < 3; k++) {
          const off = -20 + k * 18
          ctx.strokeStyle = `hsla(${(hue0 + k * 72) % 360}, 68%, 88%, 0.42)`
          ctx.lineWidth = 2.4
          ctx.beginPath()
          ctx.moveTo(-14, -34)
          ctx.bezierCurveTo(off, -12, -off, 14, 12, 34)
          ctx.stroke()
        }
        ctx.strokeStyle = "rgba(255,255,255,0.20)"
        ctx.lineWidth = 0.7
        for (let b = -3; b <= 3; b++) {
          ctx.beginPath()
          ctx.moveTo(0, -38)
          ctx.quadraticCurveTo(b * 4, 0, b * 2.5, 36)
          ctx.stroke()
        }
        ctx.restore()
        // 鎏金双线勾边：外粗哑金 + 内细亮金
        featherPath()
        ctx.strokeStyle = "rgba(178,142,66,0.92)"
        ctx.lineWidth = 2.2
        ctx.stroke()
        ctx.strokeStyle = "rgba(245,220,150,0.68)"
        ctx.lineWidth = 0.7
        ctx.stroke()
        ctx.restore()
      }
    }
  })
  return toTexture(cv)
}

/** 千里砚山：青灰石砚哑光雾面 + 浅浮雕淡墨山水暗纹 */
export function buildQianliyanshanShaft(): Texture {
  srand(404)
  const { cv, ctx } = newCanvas()
  vBand(ctx, 0, H, [
    [0, "#98a5ab"],
    [0.35, "#75838a"],
    [0.7, "#5c6a71"],
    [1, "#454f56"],
  ])
  // 哑光雾面：细密颗粒（收细粒径、增加密度，去掉粗糙塑料感）
  speckle(ctx, 0, H, 3600, "rgba(255,255,255,0.09)", 1.1)
  speckle(ctx, 0, H, 2800, "rgba(0,0,0,0.12)", 1.1)
  // 写意淡墨山水：三层远近山 + 皴法短笔 + 山间留白雾气，替代旧版
  // 机械锯齿线。每层山脊用平滑正弦叠加，低频起伏 + 小峰，wrap 连续。
  const ridge = (
    baseY: number,
    amp: number,
    alpha: number,
    lw: number,
    phase: number
  ) => {
    // 山体填充：从山脊向下渐隐的淡墨
    ctx.beginPath()
    ctx.moveTo(0, baseY)
    for (let x = 0; x <= W; x += 4) {
      const y =
        baseY -
        amp *
          (0.6 + 0.4 * Math.sin(x * 0.021 + phase)) *
          (0.75 + 0.25 * Math.sin(x * 0.067 + phase * 2))
      ctx.lineTo(x, y)
    }
    ctx.lineTo(W, baseY + amp * 0.9)
    ctx.lineTo(0, baseY + amp * 0.9)
    ctx.closePath()
    const fg = ctx.createLinearGradient(0, baseY - amp, 0, baseY + amp)
    fg.addColorStop(0, `rgba(38,50,56,${alpha * 0.75})`)
    fg.addColorStop(1, `rgba(38,50,56,0)`)
    ctx.fillStyle = fg
    ctx.fill()
    // 山脊勾线
    ctx.strokeStyle = `rgba(30,42,48,${alpha})`
    ctx.lineWidth = lw
    ctx.beginPath()
    for (let x = 0; x <= W; x += 4) {
      const y =
        baseY -
        amp *
          (0.6 + 0.4 * Math.sin(x * 0.021 + phase)) *
          (0.75 + 0.25 * Math.sin(x * 0.067 + phase * 2))
      if (x === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.stroke()
  }
  ctx.save()
  ctx.filter = "blur(1px)"
  ridge(H * 0.26, 40, 0.2, 5, 0.4) // 远山：淡
  ridge(H * 0.46, 54, 0.26, 6, 2.1) // 中山
  ridge(H * 0.68, 34, 0.22, 5, 4.3) // 近山
  ctx.restore()
  // 皴法短笔：沿山势的干笔擦痕，增添宣纸/砚石的手工质感
  ctx.save()
  ctx.strokeStyle = "rgba(28,40,46,0.10)"
  ctx.lineWidth = 1.1
  for (let i = 0; i < 160; i++) {
    const x = rr(0, W)
    const y = rr(H * 0.2, H * 0.8)
    const len = rr(4, 14)
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + len * 0.4, y + len)
    ctx.stroke()
  }
  ctx.restore()
  // 山间雾气留白（横向柔光带）
  ctx.save()
  for (const fy of [H * 0.4, H * 0.6]) {
    const g = ctx.createLinearGradient(0, fy - 26, 0, fy + 26)
    g.addColorStop(0, "rgba(220,228,231,0)")
    g.addColorStop(0.5, "rgba(220,228,231,0.16)")
    g.addColorStop(1, "rgba(220,228,231,0)")
    ctx.fillStyle = g
    ctx.fillRect(0, fy - 26, W, 52)
  }
  ctx.restore()
  // 淡墨水痕
  ctx.save()
  for (let i = 0; i < 14; i++) {
    const x = rr(0, W)
    const y = rr(0, H)
    const r = rr(30, 90)
    const g = ctx.createRadialGradient(x, y, 1, x, y, r)
    g.addColorStop(0, "rgba(30,42,48,0.1)")
    g.addColorStop(1, "rgba(30,42,48,0)")
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
  // 低饱和沉静
  band(ctx, 0, H, "rgba(120,130,135,0.1)")
  return toTexture(cv)
}

/** 星核暗芒：深空哑光黑金属磨砂 + 星尘颗粒 + 青蓝电路螺旋 */
export function buildXinghedanmangShaft(): Texture {
  srand(505)
  const { cv, ctx } = newCanvas()
  vBand(ctx, 0, H, [
    [0, "#131c30"],
    [0.35, "#0a1020"],
    [0.7, "#070b16"],
    [1, "#04050a"],
  ])
  // 细腻金属磨砂质感
  speckle(ctx, 0, H, 3200, "rgba(150,175,220,0.075)", 1.3)
  speckle(ctx, 0, H, 2200, "rgba(0,0,0,0.3)", 1.3)
  // 细碎嵌入式星尘颗粒
  for (let i = 0; i < 300; i++) {
    const x = rr(0, W)
    const y = rr(0, H)
    const r = rr(0.6, 2.1)
    const g = ctx.createRadialGradient(x, y, 0.1, x, y, r * 3)
    g.addColorStop(0, `rgba(225,240,255,${rr(0.55, 1)})`)
    g.addColorStop(1, "rgba(180,210,255,0)")
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(x, y, r * 3, 0, Math.PI * 2)
    ctx.fill()
  }
  // 内嵌纤细青蓝电路纹路（顺着杆身螺旋延伸）
  ctx.save()
  ctx.shadowColor = "#39c6ff"
  ctx.shadowBlur = 7
  for (let i = 0; i < 5; i++) {
    ctx.strokeStyle = `rgba(57,198,255,${0.4 + i * 0.09})`
    ctx.lineWidth = 1.7
    ctx.beginPath()
    const x0 = (i * 61) % W
    ctx.moveTo(x0, 0)
    // 螺旋：沿杆长推进的同时绕周向平移
    for (let t = 0; t <= 1; t += 0.02) {
      const x = (x0 + t * W * 1.25) % W
      const y = t * H
      ctx.lineTo(x, y)
    }
    ctx.stroke()
    // 电路节点
    ctx.fillStyle = "rgba(120,215,255,0.85)"
    for (let k = 1; k < 5; k++) {
      const t = k / 5
      ctx.fillRect(((x0 + t * W * 1.25) % W) - 2.2, t * H - 2.2, 4.4, 4.4)
    }
  }
  ctx.restore()
  return toTexture(cv)
}

/** 霓虹溯光：半透深紫玻璃 + 内部粉蓝渐变带状螺旋 */
export function buildNihongsuguangShaft(): Texture {
  srand(606)
  const { cv, ctx } = newCanvas()
  vBand(ctx, 0, H, [
    [0, "#4a2a86"],
    [0.35, "#33195f"],
    [0.7, "#241046"],
    [1, "#180a30"],
  ])
  // 通透玻璃质感：竖向高光 + 内部层次（wrap 安全）
  ctx.save()
  drawWrapped(ctx, () => {
    for (let i = 0; i < 26; i++) {
      const x = rr(0, W)
      ctx.fillStyle = `rgba(255,255,255,${rr(0.03, 0.11)})`
      ctx.fillRect(x, 0, rr(2, 7), H)
    }
  })
  ctx.restore()
  // 内部粉蓝渐变带状结构（沿杆身螺旋延展；wrap 安全——辉光跨界补画）
  ctx.save()
  ctx.shadowColor = "#ff5fd0"
  ctx.shadowBlur = 14
  drawWrapped(ctx, () => {
    for (let i = 0; i < 3; i++) {
      const x0 = i * (W / 3)
      // 渐变相对「带自身起点」而非画布对角线：跨接缝补画的份与原件颜色一致
      const g = ctx.createLinearGradient(x0, 0, x0 + W * 0.9, H)
      g.addColorStop(0, "rgba(255,123,224,0.85)")
      g.addColorStop(0.5, "rgba(150,140,255,0.8)")
      g.addColorStop(1, "rgba(90,200,255,0.85)")
      ctx.strokeStyle = g
      ctx.lineWidth = 22
      ctx.beginPath()
      for (let t = 0; t <= 1; t += 0.01) {
        const x = (x0 + t * W * 0.9) % W
        const y = t * H
        if (t === 0) {
          ctx.moveTo(x, y)
        } else {
          ctx.lineTo(x, y)
        }
      }
      ctx.stroke()
    }
  })
  ctx.restore()
  // 内部色带层次通透分明：叠加细亮线（wrap 安全）
  ctx.save()
  ctx.globalAlpha = 0.5
  drawWrapped(ctx, () => {
    for (let i = 0; i < 3; i++) {
      ctx.strokeStyle =
        i % 2 ? "rgba(160,230,255,0.8)" : "rgba(255,190,240,0.8)"
      ctx.lineWidth = 2
      ctx.beginPath()
      const x0 = i * (W / 3) + 8
      for (let t = 0; t <= 1; t += 0.01) {
        const x = (x0 + t * W * 0.9) % W
        const y = t * H
        if (t === 0) {
          ctx.moveTo(x, y)
        } else {
          ctx.lineTo(x, y)
        }
      }
      ctx.stroke()
    }
  })
  ctx.restore()
  return toTexture(cv)
}
