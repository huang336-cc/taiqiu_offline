import { Vector3 } from "three"
import { TableGeometry } from "./tablegeometry"
import { R } from "../model/physics/constants"

export class CameraTop {
  static readonly aspectLimit = 1.78
  static readonly portrait = 0.95
  static readonly fov = 20
  /**
   * v2.0.25：默认（八球/九球）俯视拉远一档 1→1.06。
   * 注意八球/九球是默认规则，从不调用 Camera.configureForRule()，
   * 所以八球/九球的俯视参数必须以静态默认值在这里给出；斯诺克/三颗星
   * 才在 configureForRule 里覆盖（那里保持各自的 zoomFactor 不变）。
   */
  static zoomFactor = 1.06

  /**
   * v2.0.25：俯视机位的「注视点上移」量（世界坐标 y 方向，单位 m）。
   *
   * 病根：用户实机截图（1080×492 横屏开球俯视）里球桌顶边木框压在顶部比分栏
   * 下沿，而 v2.0.20 的「拉远」改的是 aimView（瞄准机位）的 defaultDistance /
   * defaultHeight，对开球用的 topView 完全无效 —— 所以用户反馈「还是有遮挡」。
   *
   * 俯视机位相机在 +z 垂直下看、up=+z，画面「上」对应世界 −y。把 lookAt 目标
   * 沿 +y 抬升，视线中心跟着上移，球桌在画面里就整体下移，正好落进顶部比分栏
   * 与底部操作栏之间的空位。默认 0.12（八球/九球），斯诺克/三颗星在
   * configureForRule 里显式清零，不影响其它玩法与回放构图。
   */
  static lookAtLiftY = 0.12

  private static lastFov: number
  private static lastZoom: number
  private static cachedDist: number

  static viewPoint(aspectRatio: number, fov: number, target = new Vector3()) {
    if (
      fov !== CameraTop.lastFov ||
      CameraTop.zoomFactor !== CameraTop.lastZoom
    ) {
      CameraTop.cachedDist =
        CameraTop.zoomFactor / (2 * Math.tan((fov * Math.PI) / 360))
      CameraTop.lastFov = fov
      CameraTop.lastZoom = CameraTop.zoomFactor
    }
    const dist = CameraTop.cachedDist

    if (aspectRatio > this.portrait) {
      const factor =
        aspectRatio > CameraTop.aspectLimit
          ? 2.75 * TableGeometry.tableY
          : (2.4 * TableGeometry.tableX) / aspectRatio
      return target.set(0, -0.01 * R + CameraTop.lookAtLiftY, dist * factor)
    }
    const factor =
      aspectRatio > 1 / CameraTop.aspectLimit
        ? 4.9 * TableGeometry.tableY
        : (1.35 * TableGeometry.tableX) / aspectRatio
    return target.set(-0.01 * R, CameraTop.lookAtLiftY, dist * factor)
  }
}
