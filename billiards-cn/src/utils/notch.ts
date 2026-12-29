/**
 * v2.7.2：刘海/挖孔摄像头位置自动识别（仅用于回放列表右挪）。
 *
 * 游戏画面（主菜单 / 对局 HUD）已改为直接全屏绘制，不再为左右刘海留白；
 * 只有回放模式的左侧片段列表需要避开摄像头：
 *   · 摄像头在左 → 列表右挪摄像头宽度（--notch-shift）；
 *   · 摄像头在右 / 无刘海 → 列表已在左侧，右挪 0。
 *
 * 识别来源（取更可靠者）：
 *   ① 原生壳注入的 window.__CUTOUT__（Android DisplayCutout 真实 boundingRects）；
 *   ② CSS env(safe-area-inset-left/right) 探针（iOS / 浏览器 / 未注入时兜底）。
 */
export interface NotchMetrics {
  left: number
  right: number
  top: number
  side: "left" | "right" | "center" | "none"
  shift: number
}

export function updateNotchShift(): NotchMetrics {
  let cssLeft = 0
  let cssRight = 0
  try {
    const probe = document.createElement("div")
    probe.style.cssText =
      "position:fixed;left:0;top:-9999px;visibility:hidden;pointer-events:none;" +
      "width:env(safe-area-inset-left,0px);height:env(safe-area-inset-right,0px)"
    document.body.appendChild(probe)
    const rect = probe.getBoundingClientRect()
    cssLeft = rect.width || 0
    cssRight = rect.height || 0
    probe.remove()
  } catch {
    /* 忽略探针异常 */
  }
  const native: any = (window as any).__CUTOUT__ || {}
  const left = Math.max(cssLeft, Number(native.left) || 0)
  const right = Math.max(cssRight, Number(native.right) || 0)
  const top = Number(native.top) || 0
  const side: NotchMetrics["side"] =
    left > right + 2
      ? "left"
      : right > left + 2
        ? "right"
        : top > 0
          ? "center"
          : "none"
  // 摄像头在左时列表右挪其宽度；居中 / 右侧 / 无刘海时列表在左侧本就不被挡。
  // v2.11.3：部分机型 DisplayCutout / safe-area 报出的左侧挖孔宽度偏大（2400 宽
  // 上报到 ~360px），会把列表整个推到屏幕 15% 处、盖掉台面视野。实际挖孔约
  // 占 6% 屏宽，所以右移量封顶 6vw：列表左缘落在红线处（≈6% 屏宽）既避开
  // 摄像头又不挡球桌。
  // v2.11.4：用户要求列表继续左移（让出左侧台面视野），封顶收紧到 3vw。
  const maxShift = Math.round((window.innerWidth || 0) * 0.03)
  const shift =
    side === "left" ? Math.min(Math.ceil(left), Math.max(0, maxShift)) : 0
  const root = document.documentElement
  root.style.setProperty("--notch-shift", `${shift}px`)
  root.style.setProperty("--notch-left", `${Math.ceil(left)}px`)
  root.style.setProperty("--notch-right", `${Math.ceil(right)}px`)
  return { left, right, top, side, shift }
}

// 供原生壳注入 window.__CUTOUT__ 后主动刷新
;(window as any).updateNotchShift = updateNotchShift
