import { toTexture } from "../texture-canvas"
import { Texture } from "three"
import {
  capBambooRound,
  capBluntCone,
  capConeWeight,
  capGoldMedallion,
  capGoldRingFeather,
  capIceFacet,
  capInkstone,
  capLavaRock,
  capMatteRingCloud,
  capMetalDisc,
  capPolyFacet,
  capRoundedArc,
} from "./caps"
import {
  bambooLeafSprig,
  gripBambooRoot,
  gripCeramic,
  gripCoarseRubber,
  gripLeatherCord,
  gripLeatherEmboss,
  gripRubberDots,
  gripSiliconeMatte,
  gripSoftGrooves,
  gripTigerLeather,
  gripWood,
  gripWovenCord,
} from "./grips"
import {
  DECOR_END,
  GRIP_END,
  W,
  band,
  cloudRibbon,
  drawWrapped,
  newCanvas,
  ring,
  rr,
  speckle,
  srand,
  vBand,
  woodGrain,
} from "./texture-kit"

// ==================== 12 款特色球杆皮肤 · 杆尾（握把 + 装饰 + 端盖） ====================

/** 墨云龙阙：哑光黑檀握把（细密天然木纹）+ 窄哑光金属环（内侧极简云纹） */
export function buildMoyunlongqueButt(): Texture {
  srand(1101)
  const { cv, ctx } = newCanvas()
  // 接缝过渡（与杆身衔接的一小段）：延续浮雕暗金龙鳞的细密风格
  vBand(ctx, 0, 46, [
    [0, "#100d08"],
    [1, "#161209"],
  ])
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 10; c++) {
      const sw = W / 10
      const sh = 46 / 2
      const x = c * sw + (r % 2 ? sw / 2 : 0)
      const y = r * sh
      const cx = x + sw / 2
      const cy = y + sh / 2
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, sw * 0.55)
      g.addColorStop(0, "rgba(45,35,12,0.25)")
      g.addColorStop(0.55, "rgba(115,95,42,0.55)")
      g.addColorStop(0.85, "rgba(145,120,55,0.22)")
      g.addColorStop(1, "rgba(0,0,0,0)")
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.moveTo(cx, y)
      ctx.lineTo(x + sw, cy)
      ctx.lineTo(cx, y + sh)
      ctx.lineTo(x, cy)
      ctx.closePath()
      ctx.fill()
      ctx.strokeStyle = "rgba(190,155,75,0.16)"
      ctx.lineWidth = 1
      ctx.stroke()
    }
  }
  // 握把：哑光黑檀肌理（让细密木纹更可见但仍保持哑光）
  gripWood(ctx, 46, GRIP_END, "#241c12", "#100c07", "rgba(195,175,135,0.45)")
  // 杆尾装饰带
  vBand(ctx, GRIP_END, DECOR_END, [
    [0, "#1a150e"],
    [0.5, "#100d08"],
    [1, "#0a0805"],
  ])
  cloudRibbon(
    ctx,
    GRIP_END + (DECOR_END - GRIP_END) * 0.3,
    12,
    "rgba(201,162,74,0.32)",
    3
  )
  cloudRibbon(
    ctx,
    GRIP_END + (DECOR_END - GRIP_END) * 0.62,
    8,
    "rgba(201,162,74,0.2)",
    2,
    1.5
  )
  // 端盖
  capMatteRingCloud(ctx, DECOR_END)
  return toTexture(cv)
}

/** 青竹听风：竹根粗糙握把 + 圆润竹根收口（无金属） */
export function buildQingzhutingfengButt(): Texture {
  srand(1202)
  const { cv, ctx } = newCanvas()
  vBand(ctx, 0, 46, [
    [0, "#86bd63"],
    [1, "#7ab158"],
  ])
  gripBambooRoot(ctx, 46, GRIP_END)
  // v1.22.6：握把区点缀竹叶簇（占杆尾面积大，3D 预览里清晰可见）
  drawWrapped(ctx, () => {
    const grip = GRIP_END - 46
    const sprigs = [
      { x: W * 0.22, y: 46 + grip * 0.3, s: 0.95, f: 1 },
      { x: W * 0.58, y: 46 + grip * 0.46, s: 1.15, f: -1 },
      { x: W * 0.86, y: 46 + grip * 0.24, s: 0.8, f: 1 },
      { x: W * 0.38, y: 46 + grip * 0.62, s: 0.9, f: -1 },
      { x: W * 0.72, y: 46 + grip * 0.68, s: 0.75, f: 1 },
    ]
    for (const sp of sprigs) bambooLeafSprig(ctx, sp.x, sp.y, sp.s, sp.f)
  })
  // v1.22.5：杆尾装饰带色阶呼应杆身（竹青→竹黄→深绿），更丰富
  vBand(ctx, GRIP_END, DECOR_END, [
    [0, "#a9cf6a"],
    [0.28, "#7dab48"],
    [0.62, "#5c8a34"],
    [1, "#3f6b26"],
  ])
  // 竹节收束（深轮毂 + 上下高光边，呼应杆身竹节）
  const bnY = GRIP_END + (DECOR_END - GRIP_END) * 0.22
  const bnH = (DECOR_END - GRIP_END) * 0.07
  ring(ctx, bnY, bnH, "rgba(48,84,26,0.8)", {
    edge: "rgba(238,248,235,0.7)",
  })
  ctx.strokeStyle = "rgba(232,246,180,0.7)"
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(0, bnY - bnH * 0.3)
  ctx.lineTo(W, bnY - bnH * 0.3)
  ctx.stroke()
  woodGrain(ctx, GRIP_END, DECOR_END, {
    dark: "rgba(40,70,22,0.45)",
    light: "rgba(215,240,190,0.3)",
    lines: 45,
    wave: 2,
  })
  // v1.22.6：杆尾竹叶簇 —— 装饰带下半段错落分布数簇竹叶，
  // 浓淡双色 + 中脉，wrap 安全（drawWrapped 三份平移保证周向接缝连续）。
  drawWrapped(ctx, () => {
    const band = DECOR_END - GRIP_END
    const sprigs = [
      { x: W * 0.12, y: GRIP_END + band * 0.52, s: 0.92, f: 1 },
      { x: W * 0.42, y: GRIP_END + band * 0.66, s: 1.1, f: -1 },
      { x: W * 0.72, y: GRIP_END + band * 0.5, s: 0.85, f: 1 },
      { x: W * 0.9, y: GRIP_END + band * 0.72, s: 0.7, f: -1 },
    ]
    for (const sp of sprigs) bambooLeafSprig(ctx, sp.x, sp.y, sp.s, sp.f)
  })
  capBambooRound(ctx, DECOR_END)
  return toTexture(cv)
}

/** 凤羽鎏金：深色编织缠线握把 + 环形鎏金饰件（简约羽纹） */
export function buildFengyuliujinButt(): Texture {
  srand(1303)
  const { cv, ctx } = newCanvas()
  vBand(ctx, 0, 46, [
    [0, "#120d08"],
    [1, "#1a130c"],
  ])
  gripWovenCord(ctx, 46, GRIP_END, "#2c2114", "rgba(200,160,95,0.5)")
  vBand(ctx, GRIP_END, DECOR_END, [
    [0, "#1d1610"],
    [0.5, "#120d08"],
    [1, "#0a0705"],
  ])
  woodGrain(ctx, GRIP_END, DECOR_END, {
    dark: "rgba(0,0,0,0.6)",
    light: "rgba(160,130,90,0.14)",
    lines: 40,
    wave: 3,
  })
  // 装饰带上的细鎏金线
  ctx.strokeStyle = "rgba(232,200,120,0.5)"
  ctx.lineWidth = 1.6
  cloudRibbon(
    ctx,
    GRIP_END + (DECOR_END - GRIP_END) * 0.4,
    10,
    "rgba(232,200,120,0.45)",
    1.6
  )
  capGoldRingFeather(ctx, DECOR_END)
  return toTexture(cv)
}

/** 千里砚山：仿粗陶磨砂握把 + 方正小砚台端盖（无亮色金属） */
export function buildQianliyanshanButt(): Texture {
  srand(1404)
  const { cv, ctx } = newCanvas()
  vBand(ctx, 0, 46, [
    [0, "#5c6a71"],
    [1, "#6b797f"],
  ])
  gripCeramic(ctx, 46, GRIP_END)
  vBand(ctx, GRIP_END, DECOR_END, [
    [0, "#5f6b71"],
    [0.5, "#4e5a60"],
    [1, "#414c52"],
  ])
  speckle(ctx, GRIP_END, DECOR_END, 700, "rgba(255,255,255,0.1)", 1.6)
  speckle(ctx, GRIP_END, DECOR_END, 600, "rgba(0,0,0,0.22)", 1.6)
  capInkstone(ctx, DECOR_END)
  return toTexture(cv)
}

/** 星核暗芒：防滑橡胶细密点阵握把 + 圆形哑光金属饰片（极简电路标识） */
export function buildXinghedanmangButt(): Texture {
  srand(1505)
  const { cv, ctx } = newCanvas()
  vBand(ctx, 0, 46, [
    [0, "#0a1020"],
    [1, "#0e1424"],
  ])
  speckle(ctx, 0, 46, 120, "rgba(150,175,220,0.08)", 1.2)
  gripRubberDots(ctx, 46, GRIP_END)
  vBand(ctx, GRIP_END, DECOR_END, [
    [0, "#101724"],
    [0.5, "#0a0f1a"],
    [1, "#06080f"],
  ])
  speckle(ctx, GRIP_END, DECOR_END, 500, "rgba(150,175,220,0.07)", 1.3)
  // 装饰带：青蓝细电路线
  ctx.save()
  ctx.shadowColor = "#39c6ff"
  ctx.shadowBlur = 6
  ctx.strokeStyle = "rgba(57,198,255,0.5)"
  ctx.lineWidth = 1.5
  for (let i = 0; i < 3; i++) {
    const y = GRIP_END + (DECOR_END - GRIP_END) * (0.25 + i * 0.25)
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.lineTo(W * 0.4, y)
    ctx.lineTo(W * 0.5, y - 12)
    ctx.lineTo(W, y - 12)
    ctx.stroke()
  }
  ctx.restore()
  capMetalDisc(ctx, DECOR_END)
  return toTexture(cv)
}

/** 霓虹溯光：黑色哑光软胶握把（竖向防滑凹槽）+ 多边形金属切面端盖 */
export function buildNihongsuguangButt(): Texture {
  srand(1606)
  const { cv, ctx } = newCanvas()
  vBand(ctx, 0, 46, [
    [0, "#241046"],
    [1, "#2b1453"],
  ])
  gripSoftGrooves(ctx, 46, GRIP_END)
  vBand(ctx, GRIP_END, DECOR_END, [
    [0, "#2b1a52"],
    [0.5, "#1e1140"],
    [1, "#150c30"],
  ])
  // 装饰带：粉蓝霓虹细线
  ctx.save()
  ctx.shadowColor = "#ff5fd0"
  ctx.shadowBlur = 10
  ctx.strokeStyle = "rgba(255,123,224,0.75)"
  ctx.lineWidth = 2.4
  ctx.beginPath()
  ctx.moveTo(0, GRIP_END + (DECOR_END - GRIP_END) * 0.5)
  ctx.lineTo(W, GRIP_END + (DECOR_END - GRIP_END) * 0.5)
  ctx.stroke()
  ctx.strokeStyle = "rgba(90,200,255,0.75)"
  ctx.beginPath()
  ctx.moveTo(0, GRIP_END + (DECOR_END - GRIP_END) * 0.62)
  ctx.lineTo(W, GRIP_END + (DECOR_END - GRIP_END) * 0.62)
  ctx.stroke()
  ctx.restore()
  capPolyFacet(ctx, DECOR_END)
  return toTexture(cv)
}

/** 虚空裂隙：哑光皮革压纹握把 + 简洁钝锥形金属收口 */
export function buildXukonglilieButt(): Texture {
  srand(1707)
  const { cv, ctx } = newCanvas()
  vBand(ctx, 0, 46, [
    [0, "#111112"],
    [1, "#151517"],
  ])
  gripLeatherEmboss(ctx, 46, GRIP_END)
  vBand(ctx, GRIP_END, DECOR_END, [
    [0, "#141416"],
    [0.5, "#0d0d0e"],
    [1, "#08080a"],
  ])
  speckle(ctx, GRIP_END, DECOR_END, 700, "rgba(255,255,255,0.04)", 1.2)
  // 装饰带：一道幽紫细缝（与杆身裂隙呼应）
  const g = ctx.createLinearGradient(0, 0, W, 0)
  g.addColorStop(0, "rgba(155,92,255,0.1)")
  g.addColorStop(0.5, "rgba(155,92,255,0.55)")
  g.addColorStop(1, "rgba(155,92,255,0.1)")
  ctx.fillStyle = g
  ctx.fillRect(0, GRIP_END + (DECOR_END - GRIP_END) * 0.42, W, 5)
  capBluntCone(ctx, DECOR_END)
  return toTexture(cv)
}

/** 幽刺夜影：虎纹压花真皮握把 + 小巧锥形金属配重（磨砂） */
export function buildYouciyeyingButt(): Texture {
  srand(1808)
  const { cv, ctx } = newCanvas()
  vBand(ctx, 0, 46, [
    [0, "#18181e"],
    [1, "#1e1e25"],
  ])
  gripTigerLeather(ctx, 46, GRIP_END)
  vBand(ctx, GRIP_END, DECOR_END, [
    [0, "#1c1c22"],
    [0.5, "#131317"],
    [1, "#0c0c0f"],
  ])
  speckle(ctx, GRIP_END, DECOR_END, 600, "rgba(255,255,255,0.05)", 1.3)
  // 装饰带：金属细环
  ring(
    ctx,
    GRIP_END + (DECOR_END - GRIP_END) * 0.3,
    (DECOR_END - GRIP_END) * 0.05,
    "#4a4a56",
    {
      edge: "rgba(200,200,220,0.22)",
    }
  )
  capConeWeight(ctx, DECOR_END)
  return toTexture(cv)
}

/** 烬火焚风：粗纹防滑橡胶握把 + 不规则熔岩岩石端盖 */
export function buildJinhuofengfengButt(): Texture {
  srand(1909)
  const { cv, ctx } = newCanvas()
  vBand(ctx, 0, 46, [
    [0, "#240a04"],
    [1, "#33100a"],
  ])
  gripCoarseRubber(ctx, 46, GRIP_END)
  vBand(ctx, GRIP_END, DECOR_END, [
    [0, "#2e1208"],
    [0.5, "#1e0a05"],
    [1, "#140603"],
  ])
  // 装饰带：暗红余烬裂纹
  ctx.strokeStyle = "rgba(190,45,15,0.6)"
  ctx.lineWidth = 2.2
  for (let i = 0; i < 5; i++) {
    let x = rr(0, W)
    let y = GRIP_END + rr(0, (DECOR_END - GRIP_END) * 0.8)
    ctx.beginPath()
    ctx.moveTo(x, y)
    for (let k = 0; k < 3; k++) {
      x += rr(-26, 26)
      y += rr(6, 18)
      ctx.lineTo(x, y)
    }
    ctx.stroke()
  }
  capLavaRock(ctx, DECOR_END)
  return toTexture(cv)
}

/** 云糖幻梦：哑光柔雾硅胶握把（圆润）+ 圆润弧形端盖（无硬棱角） */
export function buildYuntianghuanmengButt(): Texture {
  srand(2010)
  const { cv, ctx } = newCanvas()
  vBand(ctx, 0, 46, [
    [0, "#fbd5e6"],
    [1, "#fce0ee"],
  ])
  gripSiliconeMatte(ctx, 46, GRIP_END, "#f7cfdf", "#eebcd2")
  vBand(ctx, GRIP_END, DECOR_END, [
    [0, "#f9d2e2"],
    [0.5, "#f4c3d8"],
    [1, "#eeb6cf"],
  ])
  speckle(ctx, GRIP_END, DECOR_END, 900, "rgba(255,255,255,0.14)", 1.5)
  capRoundedArc(ctx, DECOR_END)
  return toTexture(cv)
}

/** 冰晶雪魄：磨砂冷白硅胶握把 + 多面冰晶切割端盖 */
export function buildBingjingxuepoButt(): Texture {
  srand(2111)
  const { cv, ctx } = newCanvas()
  vBand(ctx, 0, 46, [
    [0, "#c2ddf0"],
    [1, "#d3e7f6"],
  ])
  gripSiliconeMatte(ctx, 46, GRIP_END, "#dfeef9", "#c6dcee")
  // 磨砂冷白：叠加冷调
  band(ctx, 46, GRIP_END, "rgba(200,225,245,0.16)")
  vBand(ctx, GRIP_END, DECOR_END, [
    [0, "#dfeeF9"],
    [0.5, "#cfe6f6"],
    [1, "#b9d6ec"],
  ])
  speckle(ctx, GRIP_END, DECOR_END, 700, "rgba(255,255,255,0.3)", 1.5)
  capIceFacet(ctx, DECOR_END)
  return toTexture(cv)
}

/** 万象权杖：深色手工缠绕皮线握把 + 宽大圆形鎏金浮雕饰盘（卷草纹） */
export function buildWanxiangquanzhangButt(): Texture {
  srand(2212)
  const { cv, ctx } = newCanvas()
  vBand(ctx, 0, 46, [
    [0, "#14100a"],
    [1, "#1b150c"],
  ])
  gripLeatherCord(ctx, 46, GRIP_END)
  vBand(ctx, GRIP_END, DECOR_END, [
    [0, "#1f1810"],
    [0.5, "#14100a"],
    [1, "#0b0805"],
  ])
  // 装饰带：鎏金细环 + 几何菱格
  ring(
    ctx,
    GRIP_END + (DECOR_END - GRIP_END) * 0.16,
    (DECOR_END - GRIP_END) * 0.05,
    "#c9a24a",
    {
      edge: "rgba(255,245,210,0.5)",
    }
  )
  ctx.strokeStyle = "rgba(201,162,74,0.4)"
  ctx.lineWidth = 1.4
  for (let i = 0; i < 8; i++) {
    const cx = (i + 0.5) * (W / 8)
    const cy = GRIP_END + (DECOR_END - GRIP_END) * 0.6
    ctx.beginPath()
    ctx.moveTo(cx, cy - 12)
    ctx.lineTo(cx + 9, cy)
    ctx.lineTo(cx, cy + 12)
    ctx.lineTo(cx - 9, cy)
    ctx.closePath()
    ctx.stroke()
  }
  capGoldMedallion(ctx, DECOR_END)
  return toTexture(cv)
}
