import {
  H,
  W,
  band,
  cloudRibbon,
  drawScales,
  ring,
  rnd,
  rr,
  speckle,
  vBand,
  woodGrain,
} from "./texture-kit"

// ==================== 杆尾端盖造型（butt cap）====================

/** 端盖底：压暗收口，营造端面 */
export function capBase(
  ctx: CanvasRenderingContext2D,
  y: number,
  fill: string
) {
  band(ctx, y, H, fill)
  // 端面向下渐暗（模拟端面曲率）
  const g = ctx.createLinearGradient(0, y, 0, H)
  g.addColorStop(0, "rgba(0,0,0,0)")
  g.addColorStop(1, "rgba(0,0,0,0.45)")
  ctx.fillStyle = g
  ctx.fillRect(0, y, W, H - y)
}

/** 哑光金属环 + 内侧极简云纹线条（墨云龙阙） */
export function capMatteRingCloud(ctx: CanvasRenderingContext2D, y: number) {
  vBand(ctx, y, H, [
    [0, "#151310"],
    [0.6, "#1c1a16"],
    [1, "#0a0908"],
  ])
  // 窄款哑光金属环
  ring(ctx, y + (H - y) * 0.34, (H - y) * 0.13, "#6e6a60", {
    edge: "rgba(255,255,255,0.16)",
  })
  speckle(
    ctx,
    y + (H - y) * 0.34,
    y + (H - y) * 0.47,
    220,
    "rgba(255,255,255,0.07)",
    1.3
  )
  // 金属环内侧极简云纹线条
  ctx.strokeStyle = "rgba(215,200,175,0.3)"
  ctx.lineWidth = 1.4
  cloudRibbon(ctx, y + (H - y) * 0.62, 7, "rgba(215,200,175,0.26)", 1.4)
  cloudRibbon(ctx, y + (H - y) * 0.78, 5, "rgba(215,200,175,0.18)", 1.2, 2)
}

/** 圆润竹根收口，无金属装饰（青竹听风） */
export function capBambooRound(ctx: CanvasRenderingContext2D, y: number) {
  vBand(ctx, y, H, [
    [0, "#7d9c46"],
    [0.45, "#5e7c33"],
    [1, "#435c22"],
  ])
  // 圆润：一道浅色凸环 + 竹根纤维
  const mid = y + (H - y) * 0.3
  ring(ctx, mid, (H - y) * 0.1, "rgba(160,190,110,0.35)")
  woodGrain(ctx, y, H, {
    dark: "rgba(35,55,18,0.5)",
    light: "rgba(200,225,170,0.3)",
    lines: 60,
    wave: 3,
  })
  speckle(ctx, y, H, 300, "rgba(255,255,255,0.07)", 1.4)
  capBase(ctx, y + (H - y) * 0.72, "rgba(30,45,15,0.35)")
}

/** 环形鎏金饰件 + 简约羽纹（凤羽鎏金） */
export function capGoldRingFeather(ctx: CanvasRenderingContext2D, y: number) {
  vBand(ctx, y, H, [
    [0, "#241a10"],
    [0.6, "#15100a"],
    [1, "#0a0806"],
  ])
  const h = H - y
  // 环形鎏金饰件（主环 + 细环）
  ring(ctx, y + h * 0.3, h * 0.16, "#c9a24a", { edge: "rgba(255,240,200,0.5)" })
  ring(ctx, y + h * 0.5, h * 0.045, "#e8c878")
  // 饰件表面简约羽纹（细弧线）
  ctx.strokeStyle = "rgba(255,235,180,0.4)"
  ctx.lineWidth = 1.3
  for (let i = 0; i < 7; i++) {
    const x = (i + 0.5) * (W / 7)
    ctx.beginPath()
    ctx.moveTo(x, y + h * 0.33)
    ctx.quadraticCurveTo(x + 9, y + h * 0.4, x, y + h * 0.46)
    ctx.stroke()
  }
  capBase(ctx, y + h * 0.62, "rgba(10,8,5,0.5)")
}

/** 方正小砚台造型，无亮色金属（千里砚山） */
export function capInkstone(ctx: CanvasRenderingContext2D, y: number) {
  vBand(ctx, y, H, [
    [0, "#4b565b"],
    [0.6, "#39444a"],
    [1, "#2b3439"],
  ])
  const h = H - y
  speckle(ctx, y, H, 1600, "rgba(255,255,255,0.1)", 1.8)
  speckle(ctx, y, H, 1200, "rgba(0,0,0,0.25)", 1.8)
  // 方正砚台：两道直角收边（无亮色）
  ring(ctx, y + h * 0.28, h * 0.06, "#2a3338", {
    edge: "rgba(255,255,255,0.1)",
  })
  ring(ctx, y + h * 0.72, h * 0.05, "#232b30", {
    edge: "rgba(255,255,255,0.07)",
  })
  // 砚池（端部凹陷墨池）
  const g = ctx.createRadialGradient(
    W / 2,
    H - h * 0.08,
    2,
    W / 2,
    H - h * 0.08,
    W * 0.5
  )
  g.addColorStop(0, "rgba(10,14,16,0.75)")
  g.addColorStop(1, "rgba(10,14,16,0)")
  ctx.fillStyle = g
  ctx.fillRect(0, y + h * 0.8, W, h * 0.2)
}

/** 圆形哑光金属饰片 + 极简电路标识（星核暗芒） */
export function capMetalDisc(ctx: CanvasRenderingContext2D, y: number) {
  vBand(ctx, y, H, [
    [0, "#10141f"],
    [0.6, "#080a12"],
    [1, "#04050a"],
  ])
  const h = H - y
  speckle(ctx, y, H, 420, "rgba(160,190,255,0.09)", 1.3)
  // 圆形哑光金属饰片（在展开图上表现为一条带内嵌圆点的环带）
  const discY = y + h * 0.34
  ring(ctx, discY, h * 0.15, "#3b4354", { edge: "rgba(180,205,255,0.22)" })
  speckle(ctx, discY, discY + h * 0.15, 260, "rgba(255,255,255,0.06)", 1.2)
  // 极简电路标识
  ctx.strokeStyle = "rgba(90,200,255,0.65)"
  ctx.lineWidth = 1.6
  for (let i = 0; i < 4; i++) {
    const cx = (i + 0.5) * (W / 4)
    const cy = discY + h * 0.075
    ctx.beginPath()
    ctx.moveTo(cx - 12, cy)
    ctx.lineTo(cx - 3, cy)
    ctx.lineTo(cx - 3, cy - 6)
    ctx.lineTo(cx + 3, cy - 6)
    ctx.lineTo(cx + 3, cy)
    ctx.lineTo(cx + 12, cy)
    ctx.stroke()
    ctx.fillStyle = "rgba(120,215,255,0.75)"
    ctx.fillRect(cx + 12, cy - 2.5, 5, 5)
  }
  capBase(ctx, y + h * 0.72, "rgba(3,4,8,0.5)")
}

/** 多边形金属切面 + 镜面反光（霓虹溯光） */
export function capPolyFacet(ctx: CanvasRenderingContext2D, y: number) {
  vBand(ctx, y, H, [
    [0, "#2b1a52"],
    [0.6, "#1a0f36"],
    [1, "#0d0722"],
  ])
  const h = H - y
  // 多边形切面：沿周向分面，每面不同明度 + 镜面亮边
  const faces = 8
  const fw = W / faces
  for (let i = 0; i < faces; i++) {
    const x0 = i * fw
    const t = i / faces
    const g = ctx.createLinearGradient(x0, y, x0 + fw, H)
    g.addColorStop(
      0,
      `rgba(${Math.round(150 + 90 * Math.sin(t * 6.3))},${Math.round(140 + 80 * Math.cos(t * 5.1))},210,0.55)`
    )
    g.addColorStop(1, "rgba(30,16,60,0.15)")
    ctx.fillStyle = g
    ctx.fillRect(x0, y + h * 0.18, fw, h * 0.72)
    // 镜面反光亮边
    ctx.fillStyle = "rgba(255,255,255,0.5)"
    ctx.fillRect(x0, y + h * 0.18, 1.6, h * 0.72)
    ctx.fillStyle = "rgba(200,150,255,0.22)"
    ctx.fillRect(x0 + fw - 1.6, y + h * 0.18, 1.6, h * 0.72)
  }
  ring(ctx, y + h * 0.12, h * 0.05, "#8f7fc0")
  capBase(ctx, y + h * 0.9, "rgba(8,4,20,0.4)")
}

/** 简洁钝锥形金属收口（虚空裂隙） */
export function capBluntCone(ctx: CanvasRenderingContext2D, y: number) {
  vBand(ctx, y, H, [
    [0, "#15151a"],
    [0.6, "#0d0d10"],
    [1, "#070709"],
  ])
  const h = H - y
  // 钝锥：由宽到窄的暗金属渐变（端面收小）
  for (let i = 0; i < 26; i++) {
    const t = i / 26
    const yy = y + h * t
    const shade = 0.16 + 0.16 * (1 - t)
    ctx.fillStyle = `rgba(${Math.round(60 * shade * 4)},${Math.round(60 * shade * 4)},${Math.round(70 * shade * 4)},1)`
    ctx.fillRect(0, yy, W, h / 26 + 1)
  }
  // 幽紫内芯微光（与杆身裂隙呼应）
  const g = ctx.createLinearGradient(0, y, 0, H)
  g.addColorStop(0, "rgba(120,70,200,0)")
  g.addColorStop(1, "rgba(140,85,225,0.35)")
  ctx.fillStyle = g
  ctx.fillRect(0, y, W, h)
  ring(ctx, y + h * 0.06, h * 0.035, "rgba(150,150,165,0.5)")
  capBase(ctx, y + h * 0.88, "rgba(5,5,7,0.4)")
}

/** 小巧锥形金属配重，表面磨砂（幽刺夜影） */
export function capConeWeight(ctx: CanvasRenderingContext2D, y: number) {
  vBand(ctx, y, H, [
    [0, "#2b2b33"],
    [0.6, "#1a1a20"],
    [1, "#101014"],
  ])
  const h = H - y
  // 锥形配重：向端面逐渐收窄的明度带
  for (let i = 0; i < 24; i++) {
    const t = i / 24
    const v = Math.round(70 - 34 * t)
    ctx.fillStyle = `rgb(${v},${v},${v + 6})`
    ctx.fillRect(0, y + h * t, W, h / 24 + 1)
  }
  speckle(ctx, y, H, 900, "rgba(255,255,255,0.09)", 1.4) // 磨砂
  ring(ctx, y + h * 0.08, h * 0.04, "rgba(190,190,205,0.45)")
  capBase(ctx, y + h * 0.9, "rgba(8,8,11,0.42)")
}

/** 不规则熔岩岩石造型，凹凸粗糙（烬火焚风） */
export function capLavaRock(ctx: CanvasRenderingContext2D, y: number) {
  vBand(ctx, y, H, [
    [0, "#3a1a0e"],
    [0.6, "#24100a"],
    [1, "#150806"],
  ])
  const h = H - y
  // 粗糙岩块：随机多边形块面
  ctx.save()
  for (let i = 0; i < 130; i++) {
    const x = rr(0, W)
    const yy = rr(y, H)
    const r = rr(5, 16)
    const v = rr(0.06, 0.3)
    ctx.fillStyle =
      rnd() > 0.5 ? `rgba(0,0,0,${v})` : `rgba(255,140,60,${v * 0.5})`
    ctx.beginPath()
    ctx.moveTo(x + rr(-r, r), yy + rr(-r, r))
    for (let k = 0; k < 4; k++) ctx.lineTo(x + rr(-r, r), yy + rr(-r, r))
    ctx.closePath()
    ctx.fill()
  }
  ctx.restore()
  // 岩缝暗红余烬
  ctx.strokeStyle = "rgba(190,45,15,0.55)"
  ctx.lineWidth = 2
  for (let i = 0; i < 9; i++) {
    let x = rr(0, W)
    let yy = rr(y, H - 10)
    ctx.beginPath()
    ctx.moveTo(x, yy)
    for (let k = 0; k < 4; k++) {
      x += rr(-22, 22)
      yy += rr(4, 16)
      ctx.lineTo(x, yy)
    }
    ctx.stroke()
  }
  capBase(ctx, y + h * 0.86, "rgba(12,5,3,0.45)")
}

/** 圆润弧形收口，无硬质棱角（云糖幻梦） */
export function capRoundedArc(ctx: CanvasRenderingContext2D, y: number) {
  vBand(ctx, y, H, [
    [0, "#f7d3e2"],
    [0.55, "#f0bcd4"],
    [1, "#dda6c6"],
  ])
  const h = H - y
  // 圆润弧：连续柔和明暗过渡（无硬边）
  for (let i = 0; i < 30; i++) {
    const t = i / 30
    const a = 0.14 * Math.sin(t * Math.PI)
    ctx.fillStyle = `rgba(255,255,255,${a.toFixed(3)})`
    ctx.fillRect(0, y + h * t, W, h / 30 + 1)
  }
  speckle(ctx, y, H, 900, "rgba(255,255,255,0.16)", 1.5)
  const g = ctx.createLinearGradient(0, y + h * 0.6, 0, H)
  g.addColorStop(0, "rgba(190,150,200,0)")
  g.addColorStop(1, "rgba(190,150,200,0.35)")
  ctx.fillStyle = g
  ctx.fillRect(0, y + h * 0.6, W, h * 0.4)
}

/** 多面冰晶切割造型，通透冷调（冰晶雪魄） */
export function capIceFacet(ctx: CanvasRenderingContext2D, y: number) {
  vBand(ctx, y, H, [
    [0, "#e8f6ff"],
    [0.5, "#cfe9fa"],
    [1, "#a9cee8"],
  ])
  const h = H - y
  // 多面切割：三角/菱形切面 + 冷调高光边
  const facets = 10
  const fw = W / facets
  for (let i = 0; i < facets; i++) {
    const x0 = i * fw
    ctx.fillStyle = i % 2 ? "rgba(255,255,255,0.5)" : "rgba(150,195,225,0.28)"
    ctx.beginPath()
    ctx.moveTo(x0, y + h * 0.2)
    ctx.lineTo(x0 + fw, y + h * 0.34)
    ctx.lineTo(x0 + fw, H)
    ctx.lineTo(x0, H)
    ctx.closePath()
    ctx.fill()
    ctx.strokeStyle = "rgba(255,255,255,0.65)"
    ctx.lineWidth = 1.2
    ctx.beginPath()
    ctx.moveTo(x0, y + h * 0.2)
    ctx.lineTo(x0 + fw, y + h * 0.34)
    ctx.stroke()
  }
  speckle(ctx, y, H, 400, "rgba(255,255,255,0.35)", 1.6)
  capBase(ctx, y + h * 0.88, "rgba(120,165,200,0.28)")
}

/** 宽大圆形鎏金浮雕饰盘 + 繁复卷草纹（万象权杖） */
export function capGoldMedallion(ctx: CanvasRenderingContext2D, y: number) {
  vBand(ctx, y, H, [
    [0, "#2a2113"],
    [0.6, "#181209"],
    [1, "#0c0905"],
  ])
  const h = H - y
  // 宽大圆形鎏金浮雕饰盘
  const discY = y + h * 0.16
  const discH = h * 0.5
  const g = ctx.createLinearGradient(0, discY, 0, discY + discH)
  g.addColorStop(0, "#f0d890")
  g.addColorStop(0.35, "#c9a24a")
  g.addColorStop(0.7, "#8a6a22")
  g.addColorStop(1, "#e0c070")
  ctx.fillStyle = g
  ctx.fillRect(0, discY, W, discH)
  // 繁复卷草纹（连续螺旋卷须）
  ctx.strokeStyle = "rgba(90,62,16,0.75)"
  ctx.lineWidth = 1.5
  for (let i = 0; i < 12; i++) {
    const cx = (i + 0.5) * (W / 12)
    const cy = discY + discH * 0.5
    ctx.beginPath()
    ctx.moveTo(cx - 10, cy + 12)
    ctx.bezierCurveTo(cx - 16, cy - 4, cx + 4, cy - 14, cx + 10, cy - 2)
    ctx.bezierCurveTo(cx + 15, cy + 6, cx + 4, cy + 12, cx, cy + 6)
    ctx.stroke()
  }
  // 局部哑光 / 局部抛光对比
  ctx.save()
  for (let i = 0; i < 40; i++) {
    const x = rr(0, W)
    const yy = rr(discY, discY + discH)
    ctx.fillStyle = `rgba(255,255,255,${rr(0.05, 0.3)})`
    ctx.fillRect(x, yy, rr(6, 26), rr(1, 3))
  }
  ctx.restore()
  ring(ctx, discY - h * 0.05, h * 0.035, "#e8c878", {
    edge: "rgba(255,245,210,0.6)",
  })
  capBase(ctx, discY + discH, "rgba(8,6,3,0.5)")
}

export function capHexPlates(ctx: CanvasRenderingContext2D, y: number) {
  vBand(ctx, y, H, [
    [0, "#c9d3da"],
    [0.6, "#9fabb4"],
    [1, "#77828c"],
  ])
  const h = H - y
  ring(ctx, y + h * 0.14, h * 0.07, "#c81f1f", {
    edge: "rgba(255,255,255,0.35)",
  })
  const hex = (cx: number, cy: number, r: number) => {
    ctx.beginPath()
    for (let k = 0; k < 6; k++) {
      const a = (Math.PI / 3) * k - Math.PI / 6
      const x = cx + r * Math.cos(a)
      const yy = cy + r * Math.sin(a)
      if (k === 0) {
        ctx.moveTo(x, yy)
      } else {
        ctx.lineTo(x, yy)
      }
    }
    ctx.closePath()
    ctx.fillStyle = "#d7dde2"
    ctx.fill()
    ctx.strokeStyle = "#8d99a2"
    ctx.lineWidth = 2
    ctx.stroke()
  }
  for (let r = 0; r < 3; r++) {
    hex(W * 0.28, y + h * (0.4 + r * 0.2), 22)
    hex(W * 0.72, y + h * (0.5 + r * 0.2), 22)
  }
  capBase(ctx, y + h * 0.92, "rgba(0,0,0,0.35)")
}

/** 主色环 + 细鳞纹端盖（屠龙斩 / 青龙 / 火麒麟共用，颜色参数化） */
export function capScaleRing(
  ctx: CanvasRenderingContext2D,
  y: number,
  baseDark: string,
  scaleA: string,
  scaleB: string,
  ringColor: string
) {
  vBand(ctx, y, H, [
    [0, baseDark],
    [0.6, "rgba(0,0,0,0.35)"],
    [1, "rgba(0,0,0,0.5)"],
  ])
  const h = H - y
  // 主色金属环
  ring(ctx, y + h * 0.24, h * 0.14, ringColor, {
    edge: "rgba(255,255,255,0.4)",
  })
  // 端面细鳞（呼应杆身母题）
  drawScales(
    ctx,
    5,
    8,
    (r, c) => ((r + c) % 2 ? scaleA : scaleB),
    "rgba(0,0,0,0.45)",
    y + h * 0.46,
    H
  )
  capBase(ctx, y + h * 0.88, "rgba(0,0,0,0.4)")
}

/** 小黄人端盖（v2.1.9）：简洁工装风——黄底 + 一圈蓝色饰环，不放眼睛造型（观感瘆人） */
export function capGoggleDisc(ctx: CanvasRenderingContext2D, y: number) {
  vBand(ctx, y, H, [
    [0, "#f4d000"],
    [1, "#d9b400"],
  ])
  const h = H - y
  // 双蓝饰环（呼应背带裤）
  band(ctx, y + h * 0.06, y + h * 0.13, "#1f6fb2")
  band(ctx, y + h * 0.86, y + h * 0.92, "#1f6fb2")
  // 中央简洁金属圆牌
  ctx.fillStyle = "rgba(210,219,227,0.85)"
  ctx.beginPath()
  ctx.arc(W / 2, y + h * 0.5, W * 0.22, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = "rgba(143,154,165,0.85)"
  ctx.beginPath()
  ctx.arc(W / 2, y + h * 0.5, W * 0.18, 0, Math.PI * 2)
  ctx.fill()
  capBase(ctx, y + h * 0.9, "rgba(0,0,0,0.35)")
}

/** 小猪佩奇端盖（v2.1.9）：简洁粉色端面 + 小爱心胸牌，不放鼻子造型（观感瘆人） */
export function capHeartCap(ctx: CanvasRenderingContext2D, y: number) {
  vBand(ctx, y, H, [
    [0, "#ffa9cd"],
    [1, "#f275a4"],
  ])
  const h = H - y
  const cy = y + h * 0.5
  // 白色圆牌
  ctx.fillStyle = "rgba(255,255,255,0.9)"
  ctx.beginPath()
  ctx.arc(W / 2, cy, W * 0.24, 0, Math.PI * 2)
  ctx.fill()
  // 中央小爱心（平面胸牌，不是立体鼻）
  ctx.save()
  ctx.translate(W / 2, cy)
  ctx.scale(1.05, 1.05)
  ctx.beginPath()
  ctx.moveTo(0, 8)
  ctx.bezierCurveTo(-12, -6, -22, 8, 0, 24)
  ctx.bezierCurveTo(22, 8, 12, -6, 0, 8)
  ctx.closePath()
  const hg = ctx.createLinearGradient(0, -8, 0, 26)
  hg.addColorStop(0, "#ff8fbb")
  hg.addColorStop(1, "#e2618e")
  ctx.fillStyle = hg
  ctx.fill()
  ctx.restore()
  capBase(ctx, y + h * 0.88, "rgba(0,0,0,0.22)")
}
