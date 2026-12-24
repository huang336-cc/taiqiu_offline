import { R } from "../../model/physics/constants"

/**
 * 各玩法的相机默认参数表（v2.6.3 从 camera.ts 的 configureForRule 拆出）。
 * Camera.configureForRule 只负责把这里的值写入 Camera / CameraTop 静态字段。
 */
export interface RuleCameraPreset {
  defaultHeight: number
  defaultDistance: number
  defaultFovOffset: number
  topZoomFactor: number
  topLookAtLiftY: number
  maxHorizontalFovDeg: number
}

export function getRuleCameraPreset(ruleType: string): RuleCameraPreset {
  if (ruleType === "snooker") {
    /**
     * v1.22.0 · 真实 12 尺台（玩区 3.569×1.778m）比八球台长约 27%，
     * 机位按台面比例拉远（R 在斯诺克页已随模块加载变为小球半径），
     * 并放宽 FOV 上限，保证整桌长短边都收进画面（预览器实测 fov 67）。
     */
    return {
      defaultHeight: R * 18,
      defaultDistance: R * 49,
      defaultFovOffset: 6,
      topZoomFactor: 0.9,
      // v2.0.25：俯视注视点上移只对八球/九球开启，其余规则显式清零避免残留
      topLookAtLiftY: 0,
      maxHorizontalFovDeg: 70,
    }
  }
  if (ruleType === "threecushion" || ruleType === "sagu") {
    return {
      defaultHeight: R * 23,
      defaultDistance: R * 22,
      defaultFovOffset: 6,
      topZoomFactor: 0.92,
      topLookAtLiftY: 0,
      maxHorizontalFovDeg: 60,
    }
  }
  // v2.0.20：八球/九球瞄准机位温和拉远（与上方静态默认值一致）。
  // v2.0.25：俯视机位（开球/摆球态）再拉远一档 zoomFactor 0.92→1.06，
  // 并把注视点沿 +y 抬升 0.12m，使球桌整体下移，落进顶部比分栏与底部
  // 操作栏之间的空位——这才是用户截图里遮挡发生的真正机位。
  return {
    defaultHeight: R * 13,
    defaultDistance: R * 37,
    defaultFovOffset: 0,
    topZoomFactor: 1.06,
    topLookAtLiftY: 0.12,
    maxHorizontalFovDeg: 60,
  }
}
