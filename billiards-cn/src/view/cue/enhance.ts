import { getCueTheme } from "../../utils/settings"
import { CanvasTexture, Texture } from "three"
import { H, JOINT_BUTT, JOINT_SHAFT, W, band, vBand } from "./texture-kit"

// ==================== v1.4.3 统一视觉增强层 ====================
// 背景见文件头注。所有主题（19 款 × 杆身/杆尾）构建完成后都经过 enhance()：
//   接缝金属接环 → 轴向形体 → 周向定向光照（强度自适应）。

/** 0xRRGGBB → "r,g,b" */
export function rgbOf(a: number): string {
  return `${(a >> 16) & 255},${(a >> 8) & 255},${a & 255}`
}

/**
 * 周向周期的横向**灰度**渐变（供 multiply / screen 合成使用）：
 * 展开图 x 轴对应周向 0~360°，fn(t) 必须满足 fn(0) === fn(1)，
 * 否则贴图左右缝合处会出现一道硬边。
 * 用 33 个 colorstop 采样，对余弦型的明暗函数足够平滑。
 */
export function hGray(
  ctx: CanvasRenderingContext2D,
  fn: (t: number) => number,
  n = 32
) {
  const g = ctx.createLinearGradient(0, 0, W, 0)
  for (let i = 0; i <= n; i++) {
    const t = i / n
    const v = Math.round(255 * Math.max(0, Math.min(1, fn(t))))
    g.addColorStop(t, `rgb(${v},${v},${v})`)
  }
  return g
}

export type ReliefOpts = {
  /** 主光方位（0~1 周向；默认 0.30，略偏左上、接近场景主光方向） */
  theta?: number
  /** 总强度倍率（主题 relief 配置） */
  gain?: number
  /** 背光暗面峰值（multiply：最暗处乘 1-dark） */
  dark?: number
  /** 高光总能量（拆成宽受光面 + 窄镜面带两层，screen） */
  spec?: number
  /** 轮廓反光峰值（screen，主题 accent 色） */
  rim?: number
  /** 镜面高光锐度（越大越窄） */
  power?: number
  /** 轮廓反光颜色（"r,g,b"） */
  rimRgb?: string
}

/**
 * 圆柱定向光照：Lambert 暗面 + 宽受光面 + 窄镜面高光带 + 背光侧轮廓反光。
 *
 * 【合成模式】暗面用 multiply（乘性压暗：保持下层图案与饱和度，只是变暗）、
 * 亮面用 screen（提亮但封顶 255，不会过曝）—— 两者都会**扩大**明度动态
 * 范围。第一版曾用 source-over 的黑/白半透明叠加，实测（260×120 缩略图）
 * 亮色主题 rms 对比度全线下滑（p98-p2 收缩 34~103）：黑叠灰、白漂白，
 * 整体被压向中间灰，必须用乘性/加性合成。
 *
 * 四层全为周期 1 的周向函数，左右缝合无痕。
 */
export function cylinderRelief(
  ctx: CanvasRenderingContext2D,
  o: ReliefOpts = {}
) {
  const th = o.theta ?? 0.3
  const gain = o.gain ?? 1
  const dark = Math.min(0.72, (o.dark ?? 0.3) * gain)
  const spec = Math.min(0.85, (o.spec ?? 0.4) * gain)
  const rim = Math.min(0.5, (o.rim ?? 0.14) * gain)
  const pw = o.power ?? 6
  const cs = (t: number) => Math.cos(2 * Math.PI * (t - th))
  ctx.save()
  // ① 背光暗面（主光正对面最暗，向两侧平滑回升）
  ctx.globalCompositeOperation = "multiply"
  ctx.fillStyle = hGray(ctx, (t) => 1 - (0.5 - 0.5 * cs(t)) * dark)
  ctx.fillRect(0, 0, W, H)
  // ② 受光亮面（宽而柔）+ ③ 镜面高光带（窄而亮）
  ctx.globalCompositeOperation = "screen"
  ctx.fillStyle = hGray(
    ctx,
    (t) => Math.pow(Math.max(0, cs(t)), 1.7) * spec * 0.3
  )
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = hGray(
    ctx,
    (t) => Math.pow(Math.max(0, cs(t)), pw) * spec * 0.7
  )
  ctx.fillRect(0, 0, W, H)
  // ④ 背光侧轮廓反光（环境 bounce，用主题 accent 作色彩点缀）
  const rc = (o.rimRgb ?? "190,215,255").split(",").map(Number)
  const g4 = ctx.createLinearGradient(0, 0, W, 0)
  for (let i = 0; i <= 32; i++) {
    const t = i / 32
    const a = Math.pow(Math.max(0, -cs(t)), 10) * rim
    g4.addColorStop(
      t,
      `rgb(${Math.round(rc[0] * a)},${Math.round(rc[1] * a)},${Math.round(rc[2] * a)})`
    )
  }
  ctx.fillStyle = g4
  ctx.fillRect(0, 0, W, H)
  ctx.restore()
}

/** 底图平均明度（0~1），供光照强度自适应 */
export function meanLuma(ctx: CanvasRenderingContext2D): number {
  const d = ctx.getImageData(0, 0, W, H).data
  let s = 0
  let n = 0
  for (let i = 0; i < d.length; i += 4 * 16) {
    s += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]
    n++
  }
  return n ? s / n / 255 : 0.5
}

/** 轴向形体：两端轻收暗（multiply 乘性，保细节），避免"一根均匀塑料管"的观感 */
export function axialDepth(
  ctx: CanvasRenderingContext2D,
  part: "shaft" | "butt"
) {
  const g = ctx.createLinearGradient(0, 0, 0, H)
  if (part === "shaft") {
    // 画布上=杆头，下=接缝
    g.addColorStop(0, "rgb(214,214,214)")
    g.addColorStop(0.24, "rgb(250,250,250)")
    g.addColorStop(0.85, "rgb(243,243,243)")
    g.addColorStop(1, "rgb(222,222,222)")
  } else {
    // 画布上=接缝，下=杆尾端
    g.addColorStop(0, "rgb(226,226,226)")
    g.addColorStop(0.16, "rgb(252,252,252)")
    g.addColorStop(1, "rgb(234,234,234)")
  }
  ctx.save()
  ctx.globalCompositeOperation = "multiply"
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)
  ctx.restore()
}

/**
 * 接缝金属接环：shaft 贴图画布底端画半枚 + butt 贴图画布顶端画半枚，
 * 两段 mesh 拼合后正好一整枚（宽度换算见 JOINT_SHAFT / JOINT_BUTT 注释）。
 * 用半透明叠加而非实色，让接环透出各主题的底色 —— 同一结构、各自成色。
 */
export function jointCollar(
  ctx: CanvasRenderingContext2D,
  part: "shaft" | "butt",
  accent: number
) {
  const ar = rgbOf(accent)
  if (part === "shaft") {
    const y0 = H - JOINT_SHAFT
    band(ctx, y0 - 3, y0, "rgba(0,0,0,0.5)") // 与杆身图案的分界压边
    vBand(ctx, y0, y0 + JOINT_SHAFT * 0.52, [
      [0, `rgba(${ar},0.38)`],
      [0.55, "rgba(255,255,255,0.45)"],
      [1, `rgba(${ar},0.28)`],
    ])
    vBand(ctx, y0 + JOINT_SHAFT * 0.52, H, [
      [0, `rgba(${ar},0.28)`],
      [0.6, "rgba(0,0,0,0.26)"],
      [1, `rgba(${ar},0.16)`],
    ])
    band(ctx, y0 + 1, y0 + 2.6, "rgba(255,255,255,0.7)") // 抛光亮线
    band(ctx, H - 2.6, H - 0.6, "rgba(255,255,255,0.3)")
    return
  }
  const y1 = JOINT_BUTT
  vBand(ctx, 0, y1 * 0.48, [
    [0, "rgba(255,255,255,0.38)"],
    [0.55, `rgba(${ar},0.38)`],
    [1, `rgba(${ar},0.28)`],
  ])
  vBand(ctx, y1 * 0.48, y1, [
    [0, `rgba(${ar},0.28)`],
    [0.5, "rgba(255,255,255,0.3)"],
    [1, "rgba(0,0,0,0.32)"],
  ])
  band(ctx, y1 - 3, y1, "rgba(0,0,0,0.4)")
}

/**
 * 统一后处理入口。光照强度 = 主题 relief × 底图明度自适应：
 *   · 底图越暗 → 高光/轮廓越强（深色主题全靠明暗轮廓表达形体）；
 *   · 底图越亮 → 暗面越深（亮色主题靠对比而不是提亮）。
 */
export function enhance(
  tex: Texture,
  themeId: string,
  part: "shaft" | "butt"
): Texture {
  const cv = (tex as CanvasTexture).image as HTMLCanvasElement
  const ctx = cv.getContext("2d")!
  const theme = getCueTheme(themeId)
  jointCollar(ctx, part, theme.accent)
  axialDepth(ctx, part)
  const v = meanLuma(ctx)
  /**
   * v1.22.1 精细建模：深色主题（底图明度 < 0.18）先做一次「暗部抬升」。
   * 旧版深色主题（墨云龙阙 / 虚空裂隙等）底图近黑，multiply 暗面后
   * 图案几乎不可见，看着像一根黑棍。这里用 screen 叠一层低饱和主题色底光，
   * 把暗部抬到「能看清龙鳞/云纹」的区间，同时保留暗色基调；亮色主题不动。
   */
  if (v < 0.18) {
    const ar = rgbOf(theme.accent).split(",").map(Number)
    const lift = Math.round((0.18 - v) * 0.9 * 255) // 0~40 级，越暗抬得越多
    ctx.save()
    ctx.globalCompositeOperation = "screen"
    ctx.fillStyle = `rgb(${Math.round(ar[0] * 0.16 + lift * 0.5)},${Math.round(ar[1] * 0.16 + lift * 0.5)},${Math.round(ar[2] * 0.16 + lift * 0.5)})`
    ctx.fillRect(0, 0, W, H)
    ctx.restore()
  }
  cylinderRelief(ctx, {
    gain: theme.relief ?? 1,
    // 底图越暗 → 高光/轮廓越强（深色主题全靠明暗轮廓表达形体）
    spec: 0.22 + 0.52 * Math.pow(1 - v, 1.2),
    rim: 0.08 + 0.2 * (1 - v),
    // 底图越亮 → 暗面越深，但系数压低：亮色主题的背光面若被压穿
    // 缩略图背景阈值（L≈23），整根杆会"瘦一圈"（实测青龙掩膜 8.0→4.5%）
    dark: 0.12 + 0.22 * v,
    power: part === "butt" ? 5 : 6,
    rimRgb: rgbOf(theme.accent),
  })
  tex.needsUpdate = true
  return tex
}
