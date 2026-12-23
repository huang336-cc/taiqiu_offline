// v1.3.65：台呢手感校准。
//
// 原来 mu=0.0055（无袋）/0.0066（有袋，见 tablegeometry.ts）对应的**等效滚动
// 阻力系数**只有 μr = mu/√2 ≈ 0.0047，而真实台呢的滚动阻力系数约 0.01 ——
// 只有真实值的一半，于是球的慢滚距离约为真实台呢的两倍：实测 1.5 m/s 的轻推
// 会滚 13 米（约 4.5 个台长）、耗时 24 秒，尾段蠕动明显不符合台呢物理。
//
// 滚动减速度 a = (1/√2)·mu·g（见 physics.ts rollingFull），故 mu 与滚动距离
// 成反比。目标 μr ≈ 0.0100 → mu = 0.0100 × √2 ≈ 0.0141（有袋）；无袋玩法
// 沿用原来的比例关系（0.0055 : 0.0066），取 0.0118。
export let mu = 0.0118 // Han rolling friction
export let muS = 0.126 // Han sliding friction

/**
 * v1.20.14（滚动标定）：滚动阻力相对 `mu` 的倍率。
 *
 * ## 问题
 * 此前 `Mxy`（滚动阻力矩）直接用 `mu`，等效滚动减速度只有
 * `mu·g/√2 ≈ 0.098 m/s²`。实测纯滚动 1 m/s 要滚 **5.1 米**、耗时 10 秒，
 * 而真实台呢上 1 m/s 只滚 1.5~2 米（减速度 0.25~0.33 m/s²）。差 3 倍，
 * 手感就是「球在冰面上滚」：轻推一发能绕台好几圈，跳球落地后还能冲
 * 二十多米，力度滑块的有效区间被压到前 1/4 段。
 *
 * ## 为什么要独立倍率、而不是直接调大 mu
 * `mu` 同时进入两个物理量：
 *   · `Mxy` 滚动阻力矩 —— 需要 ×3；
 *   · `Mz`  竖直轴自旋（侧旋/加塞）的衰减率 —— 当前 9.66 rad/s²，
 *     30 rad/s 的侧旋约 3 秒衰减完，与真实观感吻合。若 mu ×3 会变成
 *     29 rad/s²、1 秒就衰减殆尽，加塞完全废掉。
 * 所以把「滚动阻力」单独拆出来：`Mxy` 用 `mu·muRollFactor`，侧旋仍用 `mu`。
 * 这在物理上也更正确 —— 滚动阻力系数（压痕损耗，~0.03）本来就远大于
 * 接触面滑移摩擦在纯滚动时的影响，两者不是同一个系数。
 *
 * 取值 2.9：0.0141 × 2.9 = 0.0409 → 减速度 0.283 m/s² → 1 m/s 滚 1.77 m。
 */
export const muRollFactor = 2.9

/**
 * v1.20.14：纯滚动减速度（m/s²）。`rollingFull` 的阻力矩与 AI 的力度反解
 * 必须用**同一个**函数取值，否则辅助线/机器人算出的力度与实际球路分叉。
 */
export function rollingDecel() {
  return (mu * muRollFactor * g) / Math.SQRT2
}
// 保持 0.045 不变：Mz ∝ mu·rho，mu 已翻倍，竖轴自旋衰减率随之由 4.52 提到
// 9.66 rad/s²（30 rad/s 的侧旋约 3.1 秒衰减完）—— 与「台呢阻力翻倍」物理自洽。
// 球停住后还要干等侧旋衰减完的问题，改由 ball.ts 的显式停球阈值解决。
export let rho = 0.045 // Han spindown rate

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

export let Mz: number
export let Mxy: number
export let I: number

export let e = 0.86 // Han cushion coefficient of restitution - unused
export let muC = 0.85 // Han cushion friction- unused

// Fixed angle of cushion contact point above ball center
export const sinθ = 2 / 5
// Fixed angle of cushion contact point above ball center
export const cosθ = Math.sqrt(21) / 5

export const offCenterLimit = 0.45
export const maxPower = 160 * R

refresh()

function refresh() {
  Mz = ((mu * m * g * 2) / 3) * rho
  // v1.20.14：滚动阻力单独用 mu·muRollFactor，见上方 muRollFactor 注释
  Mxy = (7 / (5 * Math.sqrt(2))) * R * mu * muRollFactor * m * g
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
export function setmu(val: number) {
  if (val !== mu) {
    console.log(`[physics] mu changed: ${mu} -> ${val}`)
  }
  mu = val
  refresh()
}
export function setrho(val: number) {
  rho = val
  refresh()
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

export function setstronge_omega_ratio(val: number) {
  stronge_omega_ratio = val
}
export function setstronge_e_n(val: number) {
  stronge_e_n = val
}
export function setstronge_μ(val: number) {
  stronge_μ = val
}
