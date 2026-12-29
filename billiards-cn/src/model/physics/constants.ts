// 台呢摩擦模型（物理标定版）
//
// 滚动阻力：法向力作用点前移 D（m），滚动阻力矩 Mxy = m·g·D，
// 等效滚动阻力系数 μr = (5/7)·D/R（Alciatore TP B-2），纯滚动减速度
//   a_roll = μr·g = (5/7)·g·D/R（rollingDecel，物理/AI/辅助线同源）。
// D=0.55mm 为池球标准台呢（μr≈0.012，减速度≈0.118 m/s²）；
// 斯诺克/开伦由 TableGeometry 按玩法设置各自的 D。
export let rollOffsetD = 0.00055

/**
 * 滑动摩擦系数渐近值（高速滑移）：实测 0.178~0.245（AJP 2009），取 0.20。
 * 实际摩擦系数随接触点滑移速度平滑衰减：
 *   μ(u) = μr + (μs − μr)·(1 − e^(−u/u0))（Cross 2023）
 */
export let muS = 0.2

/** 滑动摩擦随接触点滑移速度变化的特征速度 u0（m/s） */
export let slipFrictionScale = 0.05

/** 竖轴自旋（侧旋/加塞）角减速度（rad/s²），独立于滚动阻力；实测≈10（TP B-2） */
export let spinDecel = 10

/**
 * 纯滚动减速度（m/s²）。`rollingFull` 的阻力矩与 AI 的力度反解
 * 必须用**同一个**函数取值，否则辅助线/机器人算出的力度与实际球路分叉。
 */
export function rollingDecel() {
  return ((5 / 7) * g * rollOffsetD) / R
}

/** 滑动段摩擦系数：高速→muS，滑移趋零→μr（消除滑动/滚动的突变） */
export function slidingFriction(slipSpeed: number): number {
  const muR = (5 / 7) * (rollOffsetD / R)
  if (slipSpeed <= 0) return muR
  return muR + (muS - muR) * (1 - Math.exp(-slipSpeed / slipFrictionScale))
}

/**
 * 台呢绒毛方向性（nap）强度：0=各向同性（袋口台/开伦默认）；斯诺克设为 0.08。
 * 沿绒毛方向阻力 −8%，逆毛 +8%，垂直不变；仅慢球显著。
 */
export let napStrength = 0

/** 方向性随速度衰减的特征速度 v_n（m/s）：球越快越接近各向同性 */
export let napSpeedScale = 0.5

/** 绒毛方向单位向量：斯诺克台从开球区(−X)指向黑球点(+X)（WPBSA 规则 1(c)） */
export const napDirection = { x: 1, y: 0 }

/**
 * 方向感知的纯滚动减速度（m/s²）：
 *   a_eff = a_roll · (1 − napStrength · cosθ · w(v))，
 *   cosθ = 行进方向与绒毛方向的夹角余弦，w(v)=1/(1+v/v_n)。
 * cosθ=+1（顺毛）更快、−1（逆毛）更慢，垂直方向与各向同性一致。
 */
export function rollingDecelFor(vx: number, vy: number): number {
  const base = rollingDecel()
  if (napStrength === 0) return base
  const speed = Math.hypot(vx, vy)
  if (speed < 1e-9) return base
  const cos =
    (vx * napDirection.x + vy * napDirection.y) / speed
  const weight = 1 / (1 + speed / napSpeedScale)
  return base * (1 - napStrength * cos * weight)
}

export let m = 0.23
/**
 * v1.22.0 · 真实 12 尺斯诺克接入：
 * 球半径默认 0.03275（中式八球 Ø65.5mm）。斯诺克用真实 Ø52.5mm 球，
 * 半径 0.02625。由于大量物理/AI/相机常量在模块加载时按 R 固化，
 * 这里在模块初始化时读 URL 的 ruletype：仅斯诺克页面用小球半径，
 * 其余玩法完全不变。页面按 ruletype 整页跳转加载，互不污染。
 */
function initialRadius(): number {
  try {
    if (
      typeof location !== "undefined" &&
      new URLSearchParams(location.search).get("ruletype") === "snooker"
    ) {
      return 0.02625
    }
  } catch {
    /* SSR / jest 无 location 时忽略 */
  }
  return 0.03275
}
export let R = initialRadius()
export const g = 9.8

// Mathavan cushion coefficient of restitution
export let ee = 0.85

// Mathavan coefficient (table)
export let μs = 0.2

// Mathavan coefficient (cushion)
export let μw = 0.2

// Stronge slip stick ratio (cushion)
export let stronge_omega_ratio = 1.76

// Stronge restitution (cushion)
export let stronge_e_n = 0.77

// Stronge friction (cushion)
export let stronge_μ = 0.25

export let Mxy: number
export let I: number

export let e = 0.86 // Han cushion coefficient of restitution - unused
export let muC = 0.85 // Han cushion friction- unused

/**
 * 库边鼻高比 = 库边鼻高 / 球直径。
 *   池球 0.635（WPA 规范 62.5%~64.5%）
 *   斯诺克 37mm / 52.5mm ≈ 0.705
 *   开伦 37mm / 61.5mm ≈ 0.602（UMB 规范 37±1mm）
 * 接触点相对球心的正弦：sinθ = 2·ratio − 1（鼻高 = R·(1+sinθ)）。
 */
export let cushionNoseRatio = 0.635
// 接触点高度角：sinθ 为接触点高出球心的距离与 R 之比
export let sinθ = 2 * cushionNoseRatio - 1
export let cosθ = Math.sqrt(1 - sinθ * sinθ)

export const offCenterLimit = 0.45
export const maxPower = 160 * R

refresh()

function refresh() {
  Mxy = m * g * rollOffsetD
  I = (2 / 5) * m * R * R
}

export function setR(val: number) {
  R = val
  refresh()
}
export function setm(val: number) {
  m = val
  refresh()
}
export function setrollOffsetD(val: number) {
  rollOffsetD = val
  refresh()
}
export function setspinDecel(val: number) {
  spinDecel = val
}
export function setslipFrictionScale(val: number) {
  slipFrictionScale = val
}
export function setnapStrength(val: number) {
  napStrength = val
}
export function setnapSpeedScale(val: number) {
  napSpeedScale = val
}
export function setmuS(val: number) {
  muS = val
}
export function sete(val: number) {
  e = val
}
export function setmuC(val: number) {
  muC = val
}
export function setμs(val: number) {
  μs = val
}
export function setμw(val: number) {
  μw = val
}
export function setee(val: number) {
  ee = val
}
export function setcushionNoseRatio(val: number) {
  cushionNoseRatio = val
  sinθ = Math.max(0, Math.min(0.95, 2 * val - 1))
  cosθ = Math.sqrt(1 - sinθ * sinθ)
}

export function setstronge_omega_ratio(val: number) {
  stronge_omega_ratio = val
}
export function setstronge_e_n(val: number) {
  stronge_e_n = val
}
export function setstronge_μ(val: number) {
  stronge_μ = val
}
