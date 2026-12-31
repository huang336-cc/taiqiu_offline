import { Settings } from "../utils/settings"

/** v2.14.0：操作方式。classic=经典（底部操作栏）；immersive=沉浸（拉杆蓄力 + 常驻白球盘）。 */
export type ControlScheme = "classic" | "immersive"

/** 当前生效的操作方式（读 Settings，非法值按经典处理）。 */
export function getControlScheme(): ControlScheme {
  return Settings.get().controlScheme === "immersive" ? "immersive" : "classic"
}

export function isImmersiveScheme(): boolean {
  return getControlScheme() === "immersive"
}

/**
 * 把操作方式同步到 <html data-control-scheme>。
 * 整套沉浸 HUD 的显隐与布局都由该属性驱动的 CSS 控制，JS 只负责切换状态。
 */
export function applyControlSchemeAttr(): ControlScheme {
  const scheme = getControlScheme()
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.setAttribute("data-control-scheme", scheme)
  }
  return scheme
}

/**
 * 击球过程隐藏操作层（body.shot-cinema）。
 * 只在沉浸模式下生效；经典模式即使被调用也会移除该类，不留残留。
 */
export function setShotCinema(on: boolean): void {
  if (typeof document === "undefined" || !document.body) return
  document.body.classList.toggle("shot-cinema", on && isImmersiveScheme())
}

/**
 * 玩家操作控件被锁（非玩家回合 / 摆球切换 / 教程锁定等）时隐藏沉浸控件。
 * 由 AimInputs.setDisabled 维护；经典模式的样式不依赖该类。
 */
export function setHudLocked(locked: boolean): void {
  if (typeof document === "undefined" || !document.body) return
  document.body.classList.toggle("hud-locked", locked)
}
