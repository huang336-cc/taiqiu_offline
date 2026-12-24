import { H, W, band, rnd, rr, speckle, vBand, woodGrain } from "./texture-kit"

// ==================== 握把材质（grip）====================

/** 哑光黑檀 / 木质握把：细密天然木纹 */
export function gripWood(
  ctx: CanvasRenderingContext2D,
  y0: number,
  y1: number,
  base: string,
  dark: string,
  light: string
) {
  vBand(ctx, y0, y1, [
    [0, base],
    [0.5, dark],
    [1, base],
  ])
  woodGrain(ctx, y0, y1, {
    dark: "#000000",
    light,
    lines: 130,
    wave: 3,
    width: 1,
  })
  speckle(ctx, y0, y1, 260, "rgba(255,255,255,0.05)", 1.2)
  // 哑光：整体压一层暗，避免高光
  band(ctx, y0, y1, "rgba(0,0,0,0.18)")
}

/** 竹根粗糙肌理握把 */
export function gripBambooRoot(
  ctx: CanvasRenderingContext2D,
  y0: number,
  y1: number
) {
  vBand(ctx, y0, y1, [
    [0, "#8fae55"],
    [0.5, "#6d8f3c"],
    [1, "#55702e"],
  ])
  // 粗糙：不规则短纤维 + 结节
  ctx.save()
  for (let i = 0; i < 200; i++) {
    ctx.strokeStyle =
      rnd() > 0.5 ? "rgba(40,60,20,0.5)" : "rgba(200,225,170,0.35)"
    ctx.lineWidth = rr(0.6, 1.8)
    const x = rr(0, W)
    const y = rr(y0, y1)
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + rr(-6, 6), y + rr(6, 22))
    ctx.stroke()
  }
  // 竹根疙瘩
  for (let i = 0; i < 26; i++) {
    const x = rr(0, W)
    const y = rr(y0 + 10, y1 - 10)
    const r = rr(4, 11)
    const g = ctx.createRadialGradient(x, y, 1, x, y, r)
    g.addColorStop(0, "rgba(60,84,32,0.55)")
    g.addColorStop(1, "rgba(60,84,32,0)")
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
  speckle(ctx, y0, y1, 180, "rgba(255,255,255,0.06)", 1.3)
}

/** 单片竹叶：细长柳叶形 + 中脉 + 明暗，尖端指向 (ex,ey)，基部在 (bx,by) */
export function bambooLeaf(
  ctx: CanvasRenderingContext2D,
  bx: number,
  by: number,
  ex: number,
  ey: number,
  width: number,
  fill: string,
  vein: string
) {
  const dx = ex - bx
  const dy = ey - by
  const len = Math.hypot(dx, dy) || 1
  // 单位法向（垂直叶轴）
  const nx = -dy / len
  const ny = dx / len
  const mx = bx + dx * 0.5
  const my = by + dy * 0.5
  ctx.fillStyle = fill
  ctx.beginPath()
  ctx.moveTo(bx, by)
  // 一侧叶缘（贝塞尔鼓出）
  ctx.bezierCurveTo(
    bx + dx * 0.28 + nx * width,
    by + dy * 0.28 + ny * width,
    mx + nx * width * 0.92,
    my + ny * width * 0.92,
    ex,
    ey
  )
  // 另一侧叶缘回到基部
  ctx.bezierCurveTo(
    mx - nx * width * 0.92,
    my - ny * width * 0.92,
    bx + dx * 0.28 - nx * width,
    by + dy * 0.28 - ny * width,
    bx,
    by
  )
  ctx.closePath()
  ctx.fill()
  // 中脉
  ctx.strokeStyle = vein
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(bx, by)
  ctx.quadraticCurveTo(mx + nx * width * 0.06, my + ny * width * 0.06, ex, ey)
  ctx.stroke()
}

/** 一簇竹叶：从同一叶柄放射出 3~5 片，浓淡两色搭配 */
export function bambooLeafSprig(
  ctx: CanvasRenderingContext2D,
  bx: number,
  by: number,
  scale: number,
  flip = 1
) {
  // 叶簇由深到浅，模拟前后层次
  const leaves = [
    {
      a: -1.15,
      l: 34,
      w: 6.5,
      fill: "rgba(38,78,26,0.92)",
      vein: "rgba(150,190,110,0.5)",
    },
    {
      a: -0.55,
      l: 46,
      w: 8,
      fill: "rgba(52,104,32,0.95)",
      vein: "rgba(180,214,130,0.55)",
    },
    {
      a: 0.05,
      l: 40,
      w: 7,
      fill: "rgba(66,124,40,0.94)",
      vein: "rgba(198,228,150,0.6)",
    },
    {
      a: 0.62,
      l: 33,
      w: 6,
      fill: "rgba(48,96,30,0.9)",
      vein: "rgba(170,205,120,0.5)",
    },
    {
      a: 1.1,
      l: 24,
      w: 4.5,
      fill: "rgba(34,72,24,0.86)",
      vein: "rgba(140,180,100,0.45)",
    },
  ]
  for (const lf of leaves) {
    const ang = lf.a * flip
    const ex = bx + Math.cos(ang) * lf.l * scale
    // 叶轴沿贴图纵向（杆长方向），y 向下为杆尾
    const ey = by + Math.sin(ang) * lf.l * scale + lf.l * scale * 0.35
    bambooLeaf(ctx, bx, by, ex, ey, lf.w * scale, lf.fill, lf.vein)
  }
}

/** 编织缠线握把（深色） */
export function gripWovenCord(
  ctx: CanvasRenderingContext2D,
  y0: number,
  y1: number,
  base = "#2a2018",
  hi = "rgba(190,150,90,0.55)"
) {
  vBand(ctx, y0, y1, [
    [0, base],
    [0.5, "#191309"],
    [1, base],
  ])
  // 双向斜交编织
  const step = 16
  ctx.save()
  ctx.lineWidth = 4
  for (let d = -H; d < W + H; d += step) {
    ctx.strokeStyle = hi
    ctx.globalAlpha = 0.5
    ctx.beginPath()
    ctx.moveTo(d, y0)
    ctx.lineTo(d + (y1 - y0), y1)
    ctx.stroke()
    ctx.strokeStyle = "rgba(0,0,0,0.55)"
    ctx.globalAlpha = 0.6
    ctx.beginPath()
    ctx.moveTo(d, y1)
    ctx.lineTo(d + (y1 - y0), y0)
    ctx.stroke()
  }
  ctx.restore()
  speckle(ctx, y0, y1, 200, "rgba(255,255,255,0.05)", 1.2)
}

/** 仿粗陶磨砂握把 */
export function gripCeramic(
  ctx: CanvasRenderingContext2D,
  y0: number,
  y1: number
) {
  vBand(ctx, y0, y1, [
    [0, "#7d888c"],
    [0.5, "#5f6a6e"],
    [1, "#4c565a"],
  ])
  speckle(ctx, y0, y1, 1400, "rgba(255,255,255,0.16)", 2.0)
  speckle(ctx, y0, y1, 900, "rgba(0,0,0,0.22)", 2.0)
  // 粗陶颗粒团簇
  ctx.save()
  for (let i = 0; i < 60; i++) {
    const x = rr(0, W)
    const y = rr(y0, y1)
    const r = rr(3, 9)
    ctx.fillStyle = `rgba(${rnd() > 0.5 ? "255,255,255" : "0,0,0"},0.06)`
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

/** 防滑橡胶细密点阵（v1.4.3：底色可参数化，奥特曼银灰款复用） */
export function gripRubberDots(
  ctx: CanvasRenderingContext2D,
  y0: number,
  y1: number,
  base: [string, string, string] = ["#23262e", "#15171d", "#0e1014"]
) {
  vBand(ctx, y0, y1, [
    [0, base[0]],
    [0.5, base[1]],
    [1, base[2]],
  ])
  const step = 9
  for (let y = y0 + 4; y < y1; y += step) {
    const off = ((y - y0) / step) % 2 ? step / 2 : 0
    for (let x = off; x < W; x += step) {
      const r = 2.6
      const g = ctx.createRadialGradient(x, y, 0.2, x, y, r)
      g.addColorStop(0, "rgba(255,255,255,0.22)")
      g.addColorStop(0.6, "rgba(120,130,150,0.14)")
      g.addColorStop(1, "rgba(0,0,0,0.35)")
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  speckle(ctx, y0, y1, 400, "rgba(255,255,255,0.04)", 1.2)
}

/** 竖向防滑凹槽（黑色哑光软胶） */
export function gripSoftGrooves(
  ctx: CanvasRenderingContext2D,
  y0: number,
  y1: number
) {
  vBand(ctx, y0, y1, [
    [0, "#22242a"],
    [0.5, "#14161a"],
    [1, "#0c0d10"],
  ])
  const step = 13
  for (let x = 0; x < W; x += step) {
    // 凹槽：暗边 + 亮边形成立体感
    ctx.fillStyle = "rgba(0,0,0,0.55)"
    ctx.fillRect(x, y0, step * 0.45, y1 - y0)
    ctx.fillStyle = "rgba(255,255,255,0.07)"
    ctx.fillRect(x + step * 0.45, y0, step * 0.16, y1 - y0)
  }
  speckle(ctx, y0, y1, 300, "rgba(255,255,255,0.035)", 1.1)
}

/** 哑光皮革压纹 */
export function gripLeatherEmboss(
  ctx: CanvasRenderingContext2D,
  y0: number,
  y1: number
) {
  vBand(ctx, y0, y1, [
    [0, "#2e2a2c"],
    [0.5, "#1d1a1c"],
    [1, "#141213"],
  ])
  // 皮革不规则压纹胞格
  ctx.save()
  for (let i = 0; i < 240; i++) {
    const x = rr(0, W)
    const y = rr(y0, y1)
    const r = rr(5, 13)
    ctx.strokeStyle = `rgba(0,0,0,${rr(0.16, 0.4)})`
    ctx.lineWidth = rr(0.7, 1.5)
    ctx.beginPath()
    ctx.ellipse(x, y, r, r * rr(0.55, 0.95), rr(0, Math.PI), 0, Math.PI * 2)
    ctx.stroke()
    ctx.strokeStyle = `rgba(255,255,255,${rr(0.03, 0.09)})`
    ctx.beginPath()
    ctx.ellipse(x + 1, y + 1, r, r * 0.8, rr(0, Math.PI), 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.restore()
  speckle(ctx, y0, y1, 500, "rgba(255,255,255,0.04)", 1.3)
}

/** 虎纹压花真皮：虎纹斑条 + 凹凸压花 */
export function gripTigerLeather(
  ctx: CanvasRenderingContext2D,
  y0: number,
  y1: number
) {
  vBand(ctx, y0, y1, [
    [0, "#4a3a24"],
    [0.5, "#33260f"],
    [1, "#241a0a"],
  ])
  // 虎纹：沿杆长的黑色弯斑条
  ctx.save()
  for (let i = 0; i < 34; i++) {
    const x = rr(0, W)
    const y = rr(y0 - 20, y1)
    const len = rr(40, 120)
    ctx.strokeStyle = `rgba(18,12,6,${rr(0.5, 0.85)})`
    ctx.lineWidth = rr(3, 8)
    ctx.lineCap = "round"
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.quadraticCurveTo(
      x + rr(-18, 18),
      y + len * 0.5,
      x + rr(-10, 10),
      y + len
    )
    ctx.stroke()
  }
  ctx.restore()
  // 压花凹凸
  speckle(ctx, y0, y1, 700, "rgba(255,255,255,0.06)", 1.6)
  speckle(ctx, y0, y1, 500, "rgba(0,0,0,0.3)", 1.6)
}

/** 粗纹防滑橡胶 */
export function gripCoarseRubber(
  ctx: CanvasRenderingContext2D,
  y0: number,
  y1: number
) {
  vBand(ctx, y0, y1, [
    [0, "#2a2422"],
    [0.5, "#171312"],
    [1, "#0f0c0b"],
  ])
  // 粗横纹（大间距深槽）
  const step = 20
  for (let y = y0; y < y1; y += step) {
    ctx.fillStyle = "rgba(0,0,0,0.6)"
    ctx.fillRect(0, y, W, step * 0.5)
    ctx.fillStyle = "rgba(255,255,255,0.06)"
    ctx.fillRect(0, y + step * 0.5, W, 1.6)
  }
  speckle(ctx, y0, y1, 600, "rgba(255,255,255,0.05)", 1.7)
}

/** 哑光柔雾硅胶（可染色） */
export function gripSiliconeMatte(
  ctx: CanvasRenderingContext2D,
  y0: number,
  y1: number,
  c0: string,
  c1: string
) {
  vBand(ctx, y0, y1, [
    [0, c0],
    [0.5, c1],
    [1, c0],
  ])
  // 柔雾：大量极细颗粒 + 轻微明暗斑
  speckle(ctx, y0, y1, 2200, "rgba(255,255,255,0.13)", 1.5)
  speckle(ctx, y0, y1, 1200, "rgba(0,0,0,0.07)", 1.5)
  ctx.save()
  for (let i = 0; i < 40; i++) {
    const x = rr(0, W)
    const y = rr(y0, y1)
    const r = rr(20, 55)
    const g = ctx.createRadialGradient(x, y, 1, x, y, r)
    g.addColorStop(0, "rgba(255,255,255,0.05)")
    g.addColorStop(1, "rgba(255,255,255,0)")
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

/** 深色手工缠绕皮线 */
export function gripLeatherCord(
  ctx: CanvasRenderingContext2D,
  y0: number,
  y1: number
) {
  vBand(ctx, y0, y1, [
    [0, "#3a2c1c"],
    [0.5, "#241a10"],
    [1, "#181008"],
  ])
  // 螺旋缠绕的皮线（斜向粗股）
  const pitch = 26
  ctx.save()
  ctx.lineCap = "round"
  for (let d = -H; d < W + H; d += pitch) {
    ctx.strokeStyle = "rgba(20,12,6,0.75)"
    ctx.lineWidth = 11
    ctx.beginPath()
    ctx.moveTo(d, y0)
    ctx.lineTo(d + (y1 - y0), y1)
    ctx.stroke()
    ctx.strokeStyle = "rgba(205,170,115,0.42)"
    ctx.lineWidth = 7
    ctx.beginPath()
    ctx.moveTo(d + 2, y0)
    ctx.lineTo(d + 2 + (y1 - y0), y1)
    ctx.stroke()
    ctx.strokeStyle = "rgba(255,235,200,0.14)"
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(d - 2, y0)
    ctx.lineTo(d - 2 + (y1 - y0), y1)
    ctx.stroke()
  }
  ctx.restore()
  speckle(ctx, y0, y1, 300, "rgba(255,255,255,0.05)", 1.2)
}
