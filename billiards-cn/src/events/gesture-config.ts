/**
 * v2.6.0：手势灵敏度统一配置。
 * 原先散落在 pointerdrag / edgespin 中的系数集中于此，并允许玩家在设置页
 * 选择「低 / 标准 / 高」三档，实机可按屏幕与手指习惯调整瞄准手感。
 */

export const GESTURE_SENSITIVITY_LEVELS = [0.6, 1, 1.4] as const
export type GestureSensitivity = (typeof GESTURE_SENSITIVITY_LEVELS)[number]

export interface GestureConfig {
  /** 拖屏上半区 / Ctrl 按键的精细倍率（默认 0.5） */
  topHalfFactor: number
  /** 纵向位移倍率（默认 0.8） */
  verticalFactor: number
  /** 双指手势横向位移除数（默认 3） */
  gestureDivisor: number
  /** 贴边自转触发带最小宽度（px） */
  edgeMinPx: number
  /** 贴边自转触发带占屏宽比例 */
  edgeFraction: number
  /** 贴边自转基准等效位移（px/帧） */
  edgeSpinPx: number
  /** 用户选定的整体灵敏度倍率 */
  sensitivity: GestureSensitivity
}

export const GESTURE_DEFAULTS: Omit<GestureConfig, "sensitivity"> = {
  topHalfFactor: 0.5,
  verticalFactor: 0.8,
  gestureDivisor: 3,
  edgeMinPx: 36,
  edgeFraction: 0.12,
  edgeSpinPx: 2.4,
}

export function normalizeGestureSensitivity(v: unknown): GestureSensitivity {
  const n = typeof v === "number" ? v : Number(v)
  // 只吸附合理范围附近的数值；明显越界的脏存档（如 99）回落标准档，
  // 而不是被吸附成最高档导致手感突然变飘。
  if (!Number.isFinite(n) || n < 0.3 || n > 2) return 1
  let best: GestureSensitivity = 1
  let bestDiff = Infinity
  for (const level of GESTURE_SENSITIVITY_LEVELS) {
    const d = Math.abs(level - n)
    if (d < bestDiff) { bestDiff = d; best = level }
  }
  return best
}

export function gestureConfig(sensitivity: unknown = 1): GestureConfig {
  return { ...GESTURE_DEFAULTS, sensitivity: normalizeGestureSensitivity(sensitivity) }
}
