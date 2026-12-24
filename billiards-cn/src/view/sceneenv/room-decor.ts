/**
 * room 场景调色板、木地板/墙配色、家具构件与程序化房间装配。
 *
 * 3D 环境搭建（Request D-v3 / D-v4）拆分子模块之一；对外入口见 ../sceneenvironment.ts。
 */

import { Color, Group } from "three"
import { INDOOR_AO, IndoorPalette, hash2, smoothstep } from "./bake"
import { Props, boxGeo, cylGeo, cylGeoX, roundedBoxGeo } from "./geom"
import {
  buildBilliardLamp,
  buildIndoorCeiling,
  buildIndoorFloor,
  buildIndoorWalls,
} from "./room-shell"
import { ROOM_FLOOR_Z, ROOM_HX, ROOM_HY } from "./spec"

/**
 * v1.3.84l：按「期望的世界尺寸周期」取一张已配好 repeat 的地面贴图。
 *
 * 地板平面是 `PlaneGeometry(ROOM_HX*2, ROOM_HY*2)`（12×8m），uv 线性铺满
 * [0,1]，所以 `repeat = 平面尺寸 / 期望周期`。
 *
 * ⚠️ `repeat` 挂在**共享的** Texture 上，同 kind 只能设一次。v1.3.96 之后
 * 室内只剩 room 一种（kind=wood），不存在互相覆盖。
 * 若将来两个场景要共用同一 kind 但不同 repeat，必须**各建一张独立贴图**，
 * 不能用同一张改 repeat，更不能 clone（见 interiortexturefactory 的注释）。
 *
 * @param kind    贴图种类
 * @param period  期望的贴图平铺周期（米/次）
 */
// ═══════════════════ room：居家台球房（v1.3.96 按参考图复刻）═══════════════════
//
// 【参考图特征】
//   ① 墙面：米黄/奶油色涂料，无墙裙、无护墙板，只在墙根一条浅色踢脚线
//   ② 地面：浅色木地板（宽板、直纹、低饱和平铺）
//   ③ 家具：米色布艺简约沙发 + 方腿边几 + 米色灯罩落地灯（左右对称两组）
// ═══════════════════ room：居家台球房（v1.3.97 按用户参考图精确复刻）═══════════════════
//
// 【参考图特征（2026-09-22 定稿图）】
//   ① 墙面：统一纯色浅米色涂料，无踢脚线、无墙裙、无任何装饰与纹理
//   ② 地面：浅暖木地板，保留**柔和**板缝线条，无强烈色差
//   ③ 家具：**只有** 2 米色布艺沙发（贴 ±X 墙）+ 2 小木边几 + 2 锥罩落地灯
//      —— 左右镜像完全对称，全部落在地板上（v1.3.96 曾整体悬空 0.8m，见
//      buildRoom 内的 FLOOR 说明），不摆球杆架/盆栽/格架/扶手椅等任何杂物
//   ④ 光影：柔和漫射环境光，无刺眼光池；阴影边缘柔和（实时 PCF radius）
//
// 【可见性预算不变】瞄准相机高 0.295m / pitch −16.33° → 只有「地面 + 墙根
//   + 家具下半截」入画。所以细节全部压在 0.5m 以下，高处的家具只做剪影。
//
// 【配色基调】用户 2026-09-22 指定：**米黄**；墙面统一纯色，地板浅暖木。

export const RM_FLOOR_A = new Color(0xe8c49e) // 浅暖木主色（v1.3.98 像素校色：奶油粉调）

export const RM_FLOOR_B = new Color(0xe0b994) // 色差板（仅轻微明度差）

export const RM_FLOOR_C = new Color(0xf2d0b0) // 偶发浅板

export const RM_SEAM = new Color(0xca9775) // 板缝（柔和暗线，低对比）

export const RM_SHADOW = new Color(0x8a623e) // 烘焙软阴影色调（参考图桌影核心 ≈#a1755a）

/**
 * 浅色木地板（v1.3.98 按参考图重做）。
 *
 * 【为什么 v1.3.97 的地板看起来「粗糙/波浪」】两个根因：
 *   ① 板宽 0.34m 与地板顶点网格 0.08m（12m/150 段、8m/100 段）**不对齐** ——
 *      板缝边界落在两个顶点之间，哪个顶点都采不到「正好在缝上」的位置，
 *      插值出来的暗线随行号左右游走，远看就是歪歪扭扭的波浪线；
 *   ② `sin` 高频木纹（波长 0.70m）叠加每板随机相位，在透视压缩下变成
 *      一团斑驳的明暗云。
 * 修复：
 *   · 板宽改 **0.40m = 5×0.08**、板长 1.60m = 20×0.08 —— 板缝**严格落在
 *     顶点行/列上**，插值出的暗线是绝对笔直的软线；
 *   · 删掉 sin 木纹与随机相位，板间只用 hash 低频明度差（参考图的板条
 *     几乎同色，只是极轻的深浅交替）；
 *   · 板缝半宽 0.012→0.06m：与顶点间距同量级，缝线柔和可见且不混叠。
 */
export function roomFloor(out: Color, x: number, y: number, r: number): void {
  const PW = 0.4 // 板宽（沿 Y 累进）= 5 × 顶点间距 0.08m
  const PL = 1.6 // 板长（沿 X 累进）= 20 × 0.08m
  const row = Math.floor(y / PW)
  const sx = x + row * PL * 0.5 // 隔行错缝半板长（0.8m 也是 0.08 的整倍数）
  const col = Math.floor(sx / PL)
  const fy = y / PW - row
  const fx = sx / PL - col
  const h = hash2(col, row)

  // 主色 ↔ 色差板（弱差），偶发浅板 —— 参考图的板条几乎均匀，只留极轻差异
  out.copy(RM_FLOOR_A).lerp(RM_FLOOR_B, h * 0.5)
  if (h > 0.86) out.lerp(RM_FLOOR_C, ((h - 0.86) / 0.14) * 0.5)

  // 板缝（横向长缝 + 端头错缝）：靠近边界柔和压暗。
  // 半宽 0.06m ≈ 顶点间距 —— 边界顶点全暗、相邻顶点全亮，插值出一条
  // 笔直的软暗线；再窄就会重新混叠出波浪（v1.3.97 实测）。
  const seam = Math.min(Math.min(fx, 1 - fx) * PL, Math.min(fy, 1 - fy) * PW)
  out.lerp(RM_SEAM, (1 - smoothstep(0, 0.06, seam)) * 0.32)

  // 球桌下方一圈自然压暗（实时阴影之外的补底，让球桌有接地感）
  const e = Math.sqrt((x / 3.3) * (x / 3.3) + (y / 2.35) * (y / 2.35))
  if (e < 1) out.lerp(RM_SEAM, (1 - e) * 0.1)

  // ── v1.3.98：烘焙软阴影（替代地板上的实时阴影接收）──
  // 【为什么】实时方向光仰角低（参考图的长影），地板自阴影 acne 沿阴影贴图
  // 纹素网格出波浪状明暗带，normalBias/radius 怎么调都有残留。参考图的
  // 「大软阴影」本来就是无边界的弥散渐变 —— 直接烘进地板顶点色：
  // 无 acne、绝对稳定、边缘任意软。方向与实时灯一致（光从 -Y 上方来 →
  // 影子朝 +Y/镜头方向倒）。
  const blob = (
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    a: number
  ): void => {
    const dx = (x - cx) / rx
    const dy = (y - cy) / ry
    const d = Math.sqrt(dx * dx + dy * dy)
    if (d < 1) out.lerp(RM_SHADOW, a * (1 - smoothstep(0.35, 1.0, d)))
  }
  blob(0, 0.9, 4.3, 3.5, 0.46) // 球桌主影（朝镜头倒，参考图阴影铺得很开）
  blob(-5.5, -0.7, 1.5, 1.0, 0.22) // 左沙发影
  blob(5.5, -0.7, 1.5, 1.0, 0.22) // 右沙发影
  blob(-4.4, -2.7, 0.7, 0.6, 0.18) // 左边几影
  blob(4.4, -2.7, 0.7, 0.6, 0.18) // 右边几影
  blob(-5.38, -3.0, 0.5, 0.45, 0.15) // 左落地灯影
  blob(5.38, -3.0, 0.5, 0.45, 0.15) // 右落地灯影

  // 掠射抗摩尔：远处拼花淡出成一片中间色
  out.lerp(RM_FLOOR_B, smoothstep(4.5, 9.0, r) * 0.6)
}

/**
 * 统一纯色浅米色墙（v1.3.97）。
 *
 * 【为什么是完全平涂】参考图的墙没有任何装饰：无踢脚线、无斑驳、无墙根
 * 渐变 —— v1.3.96 的「低频斑驳 + 墙根压暗 + 踢脚线」全部按用户要求移除。
 * 墙的照明 = 纯 AMB（法线水平 → 灯项/反弹项全为 0），所以最终显示色
 * = RM_WALL × AMB，两面墙、四个方位完全一致，「整体亮度均匀」。
 */
export const RM_WALL = new Color(0xf5d8a4) // 统一浅米色（v1.3.98 加暖，显示 ≈#eed1a0 对齐参考图）

/**
 * 统一纯色浅米色墙（v1.3.97 平涂版）。
 *
 * `s` = 归一化高度（0 在脚、1 在顶），`u` = 沿墙归一化横向坐标。
 * 两参数都被刻意忽略 —— 「无装饰」就是不随位置变化。
 */
export function roomWall(out: Color, _s: number, _u: number): void {
  out.copy(RM_WALL)
}

export const ROOM_PAL: IndoorPalette = {
  name: "Room",
  /**
   * v1.3.97：按参考图做「柔和漫射、亮度均匀」标定。
   *
   * 【墙面】法线水平 → N·L=0、−nz=0 → 灯/反弹贡献全为 0，墙色 = 纯 AMB ×
   * 反照率。取 AMB≈1.0，让显示色 ≈ albedo 本身（#f2dfba 浅米色）。
   *
   * 【地板】朝上的面额外吃灯项：中心光近桌处 ≈ +0.12 → 显示 ≈0.97（参考图
   * 桌旁地板的亮度），远处回落到 AMB 基线，整体均匀无强光池。
   *
   * 【SUN 压低】0.34→0.20：「没有刺眼强光、没有高光溢色」，光池只做
   * 轻微的暖色起伏，不做戏剧化明暗。
   */
  AMB: [1.0, 0.982, 0.948],
  SUN: [0.2, 0.19, 0.168],
  GAMMA: 1.1,
  /**
   * 三处烘焙光源（均与场景里的家具体):
   *   · 中央顶光（原吊灯位置的柔光，无实体灯具）—— 把房间照均匀；
   *   · 两盏落地灯灯罩内（±5.38,−3.42,高 1.24）—— 罩下地面一圈暖色微光池。
   * `floor` 是灯项保底权重：三盏都给 0.30+，保证远角也有贡献（均匀）。
   */
  lamps: [
    { pos: [0, 0, 2.3], near: 1.6, far: 4.4, floor: 0.14 },
    { pos: [-5.38, -3.42, 1.24], near: 0.7, far: 3.4, floor: 0.26 },
    { pos: [5.38, -3.42, 1.24], near: 0.7, far: 3.4, floor: 0.26 },
  ],
  /** 地面反弹：米黄地板把暖光轻微弹回家具下沿 */
  bounce: [0.105, 0.095, 0.075],
  /** 大气透视收到极轻（参考图远墙依然明亮），只做一点点暖色统一 */
  haze: { color: [0.94, 0.84, 0.66], start: 4.5, end: 11.0, max: 0.1 },
  floor: roomFloor,
  wall: roomWall,
  ceil: (out) => out.setHex(0xf0e4c6),
}

/**
 * 墙 / 顶棚专用的「无灯」调色板（v1.3.97）。
 *
 * 【为什么墙不能共用 ROOM_PAL】烘焙灯项 = SUN × max(0,N·L)^γ × 距离衰减。
 * 中央灯到墙面各点的 N·L 与衰减随位置变化 → 墙面出现「中心暖亮、两角冷暗」
 * 的径向色温差（实测中心 #f4e3b7、墙角 #e2e2c7）—— 与「统一纯色、亮度
 * 均匀」直接冲突。墙/顶棚改用 lamps:[] 的派生调色板烘焙后，墙色 =
 * 纯 albedo × AMB，**每一面墙、每一个顶点严格同色**；地板仍用 ROOM_PAL
 * 保留落地灯的柔和光池。AMB 略提到 1.05 补回灯项被移除的亮度差。
 */
export const ROOM_PAL_FLAT: IndoorPalette = {
  ...ROOM_PAL,
  // 按 Basic 直出反解 + v1.3.98 像素校色：目标显示 #f7d6a7（参考图墙采样）
  AMB: [1.0, 0.96, 0.99],
  lamps: [],
}

/**
 * 布艺沙发（v1.3.98 按参考图重做：**带木腿的抬升式扶手椅**）。
 *
 * v1.3.97 版是「无腿落地座箱 + 一摞盒子」，实机看起来粗糙。参考图的沙发
 * 结构清晰可读：
 *   ① 4 条深棕色方木腿（沙发抬离地面 ~0.13m，腿下有接触阴影）；
 *   ② 落在腿上的座箱（布艺深色包边）；
 *   ③ 通长厚坐垫（奶白，顶面略高于扶手之间的座面）；
 *   ④ 整片靠背（与坐垫同色，顶缘 ~0.73m）；
 *   ⑤ 两侧方扶手（深一档，顶面高于坐垫）。
 *
 * 【v1.3.97 修复旋转偏移】旧版把「沿长度 / 沿深度」的偏移直接加在世界
 * 坐标上（`y - 0.04`、`y + 0.25`），rot=0 时碰巧正确；一旦 rot=±π/2
 * （本版沙发贴 ±X 墙必须横转），偏移方向就错了。现在先在**局部坐标系**
 * （du 沿长度、dv 沿深度）取偏移，再旋转到世界 —— 任意朝向都正确。
 *
 * @param rot 绕 Z 旋转；0 = 长边沿 X、靠背朝 +Y
 */
export const RM_SOFA_LEG = 0x6f4f30 // 深棕木腿（参考图沙发脚）

export function addSofa(
  p: Props,
  x: number,
  y: number,
  rot: number,
  len: number,
  clothHex: number,
  clothDk: number
): void {
  const F = ROOM_FLOOR_Z
  const HL = len / 2
  // 局部（du 沿长度、dv 沿深度，− = 朝前）→ 世界坐标
  const at = (du: number, dv: number): [number, number] => [
    x + Math.cos(rot) * du - Math.sin(rot) * dv,
    y + Math.sin(rot) * du + Math.cos(rot) * dv,
  ]
  let ax: number, ay: number
  // ① 四条圆木腿（略外撇，真实沙发的"削角腿"观感来自圆角）
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      ;[ax, ay] = at(sx * (HL - 0.16), sy * 0.26)
      p.add(cylGeo(0.028, 0.034, 0.15, 10), ax, ay, F, rot, RM_SOFA_LEG)
    }
  }
  // ② 座箱（圆角软包基座，F+0.15 → 0.37）
  ;[ax, ay] = at(0, 0)
  p.add(roundedBoxGeo(len, 0.8, 0.22, 0.05), ax, ay, F + 0.15, rot, clothDk)
  // ③ 两段独立坐垫（中间留 3cm 分缝 —— 这是"布艺沙发"最直观的识别特征）
  for (const sx of [-1, 1]) {
    ;[ax, ay] = at(sx * (len / 4), -0.07)
    p.add(
      roundedBoxGeo(len / 2 - 0.035, 0.64, 0.175, 0.055, 4),
      ax,
      ay,
      F + 0.37,
      rot,
      clothHex
    )
  }
  // ④ 靠背（圆角软包，F+0.15 → 0.78）+ 顶部卷边圆柱
  ;[ax, ay] = at(0, 0.3)
  p.add(
    roundedBoxGeo(len, 0.24, 0.63, 0.06, 4),
    ax,
    ay,
    F + 0.15,
    rot,
    clothHex
  )
  ;[ax, ay] = at(0, 0.31)
  p.add(cylGeoX(0.118, len, 16), ax, ay, F + 0.78 - 0.115, rot, clothHex)
  // ⑤ 两侧扶手：圆角体 + 顶部圆卷（真实沙发扶手的圆柱收口）
  for (const sx of [-1, 1]) {
    ;[ax, ay] = at(sx * (HL - 0.115), 0)
    p.add(
      roundedBoxGeo(0.23, 0.86, 0.56, 0.055, 4),
      ax,
      ay,
      F + 0.15,
      rot,
      clothDk
    )
    p.add(cylGeoX(0.115, 0.86, 16), ax, ay, F + 0.71 - 0.05, rot, clothDk)
  }
  // ⑥ 两只斜靠的抱枕（生活感；用大圆角薄盒 + 侧倾）
  const PILLOW = 0xf3e6c8
  for (const sx of [-1, 1]) {
    ;[ax, ay] = at(sx * (len / 4 + 0.02), 0.16)
    p.add(
      roundedBoxGeo(0.36, 0.34, 0.13, 0.062, 4),
      ax,
      ay,
      F + 0.53,
      rot + sx * 0.22,
      PILLOW
    )
  }
}

/**
 * 落地灯（参考图定稿：奶白锥形灯罩 + 细浅色灯杆 + 圆盘底座）。
 *
 * 全部 z 以 ROOM_FLOOR_Z 为基线 —— 底盘贴地（v1.3.97 落地修复）。
 * 灯罩 1.10~1.38m，瞄准视角只见灯杆下段，俯视/平视见灯罩。
 */
export function addFloorLamp(
  p: Props,
  x: number,
  y: number,
  shadeHex: number,
  metalHex: number
): void {
  const F = ROOM_FLOOR_Z
  const GLOW = 0xfff8e8
  // 底盘：两级圆盘（大底盘 + 上收的过渡环），比单圆盘更像真灯座
  p.add(cylGeo(0.2, 0.215, 0.022, 20), x, y, F + 0.006, 0, metalHex)
  p.add(cylGeo(0.12, 0.16, 0.03, 20), x, y, F + 0.027, 0, metalHex)
  // 灯杆：下粗上细的锥形杆 + 中部装饰环
  p.add(cylGeo(0.013, 0.019, 1.06, 10), x, y, F + 0.056, 0, metalHex)
  p.add(cylGeo(0.026, 0.026, 0.025, 12), x, y, F + 0.52, 0, metalHex)
  // 灯罩：外锥（下阔）+ 上端收口环 —— 真实灯罩是"上窄下阔的锥台"
  p.add(cylGeo(0.115, 0.19, 0.3, 22), x, y, F + 1.116, 0, shadeHex)
  p.add(cylGeo(0.115, 0.115, 0.014, 22), x, y, F + 1.416, 0, shadeHex)
  // 罩口内胆发光面（朝下的圆盘）—— 灯光出处，与室内吊灯同语言
  p.add(cylGeo(0.182, 0.182, 0.008, 22), x, y, F + 1.112, 0, (out: Color) =>
    out.setHex(GLOW)
  )
}

/** 方腿小木边几（参考图定稿：四条方腿 + 一块薄木台面），z 以地坪为基线 */
export function addSideTable(
  p: Props,
  x: number,
  y: number,
  topHex: number,
  legHex: number,
  s = 1
): void {
  const F = ROOM_FLOOR_Z
  const HW = 0.3 * s
  // 四条锥形圆木腿（上粗下细）
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      p.add(
        cylGeo(0.019, 0.026, 0.42, 10),
        x + sx * (HW - 0.035),
        y + sy * (HW - 0.035),
        F,
        0,
        legHex
      )
    }
  }
  // 台面：圆角木板 + 一圈收边（下沿比台面略窄 → 有厚度感）
  p.add(
    roundedBoxGeo(HW * 2, HW * 2, 0.045, 0.018, 3),
    x,
    y,
    F + 0.435,
    0,
    topHex
  )
  p.add(
    roundedBoxGeo(HW * 1.86, HW * 1.86, 0.03, 0.012, 3),
    x,
    y,
    F + 0.408,
    0,
    topHex
  )
}

export function buildRoom(): Group {
  const g = new Group()
  g.name = "Room"
  // 浅色木地板：贴图周期 0.60m（比板宽 0.34m 大，细木纹落在板面内部）
  // 地板 AO 无效（法线朝上被豁免），但仍传 ao 以便将来若改用遮挡体列表；
  // 墙**不传 AO** —— 墙是房间外壳，每个墙顶点都在 dWall=0（最贴墙处），
  // 传 AO 会把整面墙按最大遮蔽压暗，与「亮度均匀的纯色米黄墙」相悖。
  g.add(buildIndoorFloor(ROOM_PAL, null, INDOOR_AO))
  g.add(buildIndoorWalls(ROOM_PAL_FLAT))
  const ceiling = buildIndoorCeiling(ROOM_PAL_FLAT)
  // v1.6.0：三头台球吊灯挂进顶棚组 —— 俯视时随顶棚一起隐藏，不挡视线
  ceiling.add(buildBilliardLamp(ROOM_PAL))
  g.add(ceiling)
  const p = new Props(ROOM_PAL, INDOOR_AO)

  /**
   * 【v1.3.97 关键修复：家具落地】
   *
   * v1.3.95 把地坪从 z=−0.203 下沉到 GROUND_Z=−0.80（真实桌高 0.80m），
   * 但道具构件的 z 仍按**旧地坪（z≈0）**摆放 —— 全部家具悬空 0.80m，
   * 连 AO 上下文的 floorZ 都停在旧值。这就是用户指出「家具、灯具浮空」
   * 的根因。本版所有道具统一以 ROOM_FLOOR_Z 为基线摆放（add* 函数内部
   * 已改为 `ROOM_FLOOR_Z + 高度`），并同步修正 INDOOR_AO.floorZ。
   */

  /**
   * 【布局：左右完全镜像对称（参考图定稿）】
   *
   *   ±X 墙：米色沙发（背靠墙、面向球桌），中心 y=−1.30、长 2.30m
   *   −Y 墙两角：落地灯（±5.38, −3.42）；边几在其内侧（±4.40, −3.18）
   *
   * 只有这 6 件家具 —— 不摆球杆架、盆栽、格架、扶手椅、抱枕、几上小物
   * 等任何杂物。坐标写死（无随机），「房间物体相对位置固定不变」。
   * 全部在道具禁区（|x|<2.2 且 |y|<1.75）之外，永远不会挡瞄准相机。
   */
  const SOFA_CLOTH = 0xe9d6b0 // 米色布艺（v1.3.98 校色：压绿对齐参考图奶油色）
  const SOFA_DK = 0xd6c098 // 同色系暗部（座箱/扶手）
  addSofa(p, -5.5, -1.3, Math.PI / 2, 2.3, SOFA_CLOTH, SOFA_DK)
  addSofa(p, 5.5, -1.3, -Math.PI / 2, 2.3, SOFA_CLOTH, SOFA_DK)

  const TABLE_TOP = 0x9c6f47 // 边几台面（暖棕木）
  const TABLE_LEG = 0x7a5535 // 边几腿（深棕）
  addSideTable(p, -4.4, -3.18, TABLE_TOP, TABLE_LEG, 0.9)
  addSideTable(p, 4.4, -3.18, TABLE_TOP, TABLE_LEG, 0.9)

  const LAMP_SHADE = 0xfaf4e2 // 奶白灯罩（v1.3.98 提亮，参考图灯罩很亮）
  const LAMP_POLE = 0xe6e0d2 // 浅色灯杆（参考图灯杆是浅色而非黑）
  addFloorLamp(p, -5.38, -3.42, LAMP_SHADE, LAMP_POLE)
  addFloorLamp(p, 5.38, -3.42, LAMP_SHADE, LAMP_POLE)

  /**
   * v1.6.0（P3）：踢脚线 + 墙面挂画。
   *
   * 此前墙面是一整片素色，除家具外没有任何建筑细节 —— 这是"空盒子"感
   * 的另一半来源。踢脚线（沿墙脚一圈 9cm 木条）与两幅挂画把墙从
   * 「一块色板」变回「一面墙」。
   */
  const SKIRT = 0xcdb68f // 踢脚线（比墙略深，与地板同色系）
  const FRAME = 0x6b4a2a // 画框（深木）
  const CANVAS = [0xaccbe0, 0xc3d2a8] // 两幅画芯（雾蓝 / 浅苔绿，明快不抢戏）
  const inset = 0.055
  const skirtH = 0.09
  // 四面墙各一条踢脚线（贴墙、只比墙厚一点点）
  p.add(
    boxGeo(ROOM_HX * 2 - inset * 2, 0.02, skirtH),
    0,
    ROOM_HY - inset,
    ROOM_FLOOR_Z + 0.001,
    0,
    SKIRT
  )
  p.add(
    boxGeo(ROOM_HX * 2 - inset * 2, 0.02, skirtH),
    0,
    -ROOM_HY + inset,
    ROOM_FLOOR_Z + 0.001,
    0,
    SKIRT
  )
  p.add(
    boxGeo(0.02, ROOM_HY * 2 - inset * 2, skirtH),
    ROOM_HX - inset,
    0,
    ROOM_FLOOR_Z + 0.001,
    0,
    SKIRT
  )
  p.add(
    boxGeo(0.02, ROOM_HY * 2 - inset * 2, skirtH),
    -ROOM_HX + inset,
    0,
    ROOM_FLOOR_Z + 0.001,
    0,
    SKIRT
  )
  // 两幅挂画（±X 墙上、沙发上方）
  for (let i = 0; i < 2; i++) {
    const sx = i === 0 ? 1 : -1
    const wx = sx * (ROOM_HX - 0.06)
    // 画框 0.07 厚，内表面在 wx − sx·0.035；画芯必须再往前 0.005 才不会
    // 被画框盒吞掉（首次实机就踩了：画芯整体埋在框里，墙上只有一块深色板）
    p.add(boxGeo(0.07, 1.05, 0.72), wx, -1.3, ROOM_FLOOR_Z + 1.62, 0, FRAME)
    p.add(
      boxGeo(0.02, 0.92, 0.6),
      wx - sx * 0.042,
      -1.3,
      ROOM_FLOOR_Z + 1.68,
      0,
      CANVAS[i]
    )
  }

  g.add(p.mesh("RoomProps"))

  return g
}
