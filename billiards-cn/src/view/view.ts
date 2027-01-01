import { Vector3, Quaternion } from "three"
import { Camera } from "./camera"
import { Drawing } from "./drawing"
import { LineData } from "../events/chatevent"
import { AimEvent } from "../events/aimevent"
import { Table } from "../model/table"
import { renderer } from "../utils/webgl"
import { Assets } from "./assets"
import { INDOOR_CEIL_Z, isSceneEnvironmentReady } from "./sceneenvironment"
import { ViewSceneBase } from "./view-scene"
import { R } from "../model/physics/constants"
import { TableGeometry } from "./tablegeometry"
import { scheduleCuePortrait, setCuePortraitSource } from "./cueportrait"

export class View extends ViewSceneBase {
  constructor(element: HTMLElement, table: Table, assets: Assets) {
    super()
    this.element = element
    this.table = table
    this.assets = assets
    this.renderer = renderer(element)

    if (element) {
      this.cachedWidth = element.offsetWidth
      this.cachedHeight = element.offsetHeight
      this.windowWidth = element.offsetWidth
      this.windowHeight = element.offsetHeight

      if (typeof ResizeObserver !== "undefined") {
        const observer = new ResizeObserver(() => {
          this.cachedWidth = element.offsetWidth
          this.cachedHeight = element.offsetHeight
        })
        observer.observe(element)
      }

      // v1.1.10：折叠屏尺寸从 0 恢复时，webgl.ts 的重试调度会回调此钩子，
      // 主动拉起一次渲染器重建 + 渲染。
      ;(globalThis as any).__rendererReady = (el: HTMLElement) => {
        if (el === this.element) {
          this.ensureRendererAndRender()
        }
      }
    }

    this.camera = new Camera(
      element ? element.offsetWidth / element.offsetHeight : 1
    )
    this.drawing = new Drawing(
      this.scene,
      this.element as HTMLCanvasElement,
      () => this.camera.camera,
      () => this.table.balls
    )
    this.initialiseScene()

    // v2.18.3：把局内真实球杆（经典原木）离屏渲染成力度条的滑窗底图
    setCuePortraitSource(() => ({
      renderer: this.renderer,
      cueBody: this.table?.cue?.cueBody,
      environment: this.scene?.environment ?? null,
    }))
    scheduleCuePortrait(600)
  }

  // v1.4.9：**刻意没有 dispose() 方法**。
  //
  // v1.4.6~v1.4.8 曾在这里提供 dispose()（v1.4.7 起在退出路径调用），用于
  // 「绕开 Android WebView 不可靠的 context 回收」——该版本对真机卡顿的
  // 诊断（context 累积到 16 上限）后来被证伪。真机录屏逐帧分析显示：
  // 点「返回主菜单」后画面精确冻结 3.5s，卡点正是这里的 dispose ——
  // **真机 GPU 驱动同步删除几十张 1024² 运行时纹理需要约 3.5 秒**，且阻塞
  // 主线程（headless swiftshader 下同样的代码只要 1~6ms，纯软件实现删除
  // 是空操作，所以当时测不出来）。
  //
  // 结论：
  //   - 退出走 location.replace() 整页导航，浏览器随后回收整个文档，
  //     WebGL context 与全部 GPU 资源都在其中 —— 手动 dispose 做的是同一
  //     件事，只会把成本从「导航后台」提前到「点击响应路径」上；
  //   - 累积问题由 replace 防住（旧文档可被回收，headless 实测 Documents/
  //     Nodes 封顶不涨），不需要手动释放；
  //   - 退出路径只保留零成本清理（停 rAF 循环 + 关 AudioContext，
  //     见 GameContainer.teardown）。
  // 若未来确需释放（如同页重开场景），必须避开点击响应路径，且优先只释放
  // geometry/material —— **绝不能在退出时递归 dispose 纹理**（另见
  // cue-preview-3d.js：「dispose map 会导致再次使用时变纯黑」的教训）。

  addLine(data: LineData) {
    this.drawing.addLine(data)
  }

  clearLines() {
    this.drawing.clear()
  }

  undoLine() {
    this.drawing.undo()
  }

  set onLineDrawn(callback: (line: LineData) => void) {
    this.drawing.onLineDrawn = callback
  }

  set onBallTap(callback: (ball: import("../model/ball").Ball) => void) {
    this.drawing.onBallTap = callback
  }

  /** v2.19.1：释放视角下点球对准（far-gestures 检测到 tap 后回调屏幕坐标） */
  set onLookTap(callback: ((x: number, y: number) => void) | null) {
    this.onLookTapHandler = callback
  }

  private onLookTapHandler: ((x: number, y: number) => void) | null = null

  /** 释放视角点球入口：按屏幕坐标拾取球后交给容器对准 */
  dispatchLookTap(x: number, y: number): void {
    this.onLookTapHandler?.(x, y)
  }

  /** 按屏幕坐标拾取台面上的球（含 2.2R 容差） */
  tapBallAt(x: number, y: number): import("../model/ball").Ball | null {
    return this.drawing.findBallAt(x, y)
  }

  /** 实时更换皮肤（item 1）：串联球杆换肤 + 桌台重着色 */
  applySkin(skinId: string) {
    this.table.cue.applySkin(skinId)
    if (this.assets.table) {
      // 必须把 skinId 透传下去，桌台不能去读带缓存的 Settings
      this.assets.recolorTable(this.assets.table, skinId)
    }
  }

  /** 实时切换球杆主题（item 2） */
  applyCueTheme(themeId: string) {
    this.table.cue.applyCueTheme(themeId)
  }

  /** 实时更换台球桌皮肤（item 5）：重着色台呢/桌框/装饰边，不影响球杆与物理 */
  applyTableSkin(tableSkinId: string) {
    if (this.assets.table) {
      this.assets.recolorTable(this.assets.table, undefined, tableSkinId)
    }
  }

  /** v2.16.0：统计台面剩余球的包围盒中心与散布（0~1，按球台半长/半宽归一） */
  private feedShotFocus(): void {
    let n = 0
    let cx = 0
    let cy = 0
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity
    for (const b of this.table.balls) {
      if (!b) continue
      if (String(b.state) === "InPocket") continue
      if (b.pos.z < -R) continue
      n++
      cx += b.pos.x
      cy += b.pos.y
      if (b.pos.x < minX) minX = b.pos.x
      if (b.pos.x > maxX) maxX = b.pos.x
      if (b.pos.y < minY) minY = b.pos.y
      if (b.pos.y > maxY) maxY = b.pos.y
    }
    if (!n) return
    const cam = this.camera
    cam.shotFocus.set(cx / n, cy / n, 0)
    const tx = Math.max(1, TableGeometry.tableX)
    const ty = Math.max(1, TableGeometry.tableY)
    cam.shotSpread = Math.max(
      0,
      Math.min(1, Math.max((maxX - minX) / (2 * tx), (maxY - minY) / (2 * ty)))
    )
  }

  update(elapsed: number, aim: AimEvent) {
    // v2.16.0 P1：沉浸模式击球运镜跟随球群 —— 把「球群包围盒中心 + 散布」喂给相机
    if (this.camera.isShotView() && this.table?.balls?.length) {
      this.feedShotFocus()
    }
    this.camera.update(elapsed, aim)
    // v2.9.1：压低视角或转到杆尾后方时，相机可能钻进球杆模型、杆尾撑满画面
    if (this.table?.cue) {
      this.camera.avoidCueOverlap(aim, this.table.cue.length, this.table.cue.visualTilt)
    }
    // 相机是否仍在插值移动 —— 容器据此决定空闲时能否停渲染（见 isAnimating）。
    const cam = this.camera.camera
    this.cameraMoving =
      this.lastCamPos.distanceToSquared(cam.position) > 1e-10 ||
      1 - Math.abs(this.lastCamQuat.dot(cam.quaternion)) > 1e-10
    this.lastCamPos.copy(cam.position)
    this.lastCamQuat.copy(cam.quaternion)
    // 相机升到层高之上（俯视档）就藏起顶棚，否则顶棚会挡在相机与球桌之间。
    // 相机在层高之下时顶棚在头顶，本来也不入画，所以这个开关没有任何副作用。
    // v1.7.0：新房间是异步加载的，applyScene 执行时 CeilingGroup 还不存在
    // （this.ceiling 为 null）→ 每帧兜底重找一次，找到后即为常引用。
    if (!this.ceiling && this.sceneEnv) {
      this.ceiling = this.sceneEnv.getObjectByName("CeilingGroup") ?? null
    }
    const cg = this.ceiling
    if (cg) cg.visible = this.camera.camera.position.z < INDOOR_CEIL_Z - 0.05
    // 布景异步挂载完成后撤掉遮罩（带超时兜底，绝不让遮罩永久盖住画面）。
    if (this.pendingSceneId) {
      const ready = isSceneEnvironmentReady(this.pendingSceneId)
      if (
        ready ||
        performance.now() - this.sceneMaskShownAt > View.SCENE_MASK_TIMEOUT_MS
      ) {
        this.hideSceneMask()
        this.requestRender()
      }
    }
    /**
     * v2.9.0：布景是异步挂载的，applyScene 时置的 shadowMap.needsUpdate 早已被
     * 首帧消费 —— 此时阴影图里只有球桌，家具/椅子没有投影（「家具飘在地面上」）。
     * 布景真正就绪后再标脏一次，把整套布景烘进阴影图。
     *
     * 用独立于遮罩超时的标记：布景慢于 3s 才到时，遮罩已按兜底撤掉，但仍要在
     * 到达后补刷阴影（否则房间亮着却没有任何家具影子）。
     */
    if (
      !this.envShadowSynced &&
      this.activeSceneId &&
      isSceneEnvironmentReady(this.activeSceneId)
    ) {
      this.envShadowSynced = true
      if (this.renderer) this.renderer.shadowMap.needsUpdate = true
      this.requestRender()
    }
  }

  /** 上一帧相机是否仍在移动（由 update 逐帧刷新）。 */
  protected cameraMoving = false
  protected readonly lastCamPos = new Vector3()
  protected readonly lastCamQuat = new Quaternion()

  /** 画面是否仍有持续变化：相机插值 / 球杆待机摆动 / 出杆动画。 */
  isAnimating(): boolean {
    if (this.cameraMoving) return true
    const cue = this.table?.cue
    if (!cue) return false
    if (cue.hittingAnimation) return true
    // 瞄准中的球杆每帧都在做待机摆动（见 Cue.moveTo），必须持续渲染
    return !!cue.mesh?.visible
  }

  /** 布景是否仍在异步加载（遮罩未撤）—— 自适应分辨率据此暂停采样。 */
  isSceneLoading(): boolean {
    return this.pendingSceneId !== null
  }

  ballToCheck = 0

  isInMotionNotVisible() {
    const frustum = this.viewFrustum()
    const b = this.table.balls[this.ballToCheck++ % this.table.balls.length]
    // 守卫：若某球尚未完成网格初始化（ballmesh 未就绪），直接返回 false，
    // 避免访问 undefined 抛出未捕获异常——否则在重场景（多球）下可能杀掉
    // 整个动画循环，表现为永久黑屏。
    const bm = (b as any).ballmesh
    if (!bm || !bm.mesh) return false
    return b.inMotion() && !frustum.intersectsObject(bm.mesh)
  }

  isMovingSlowly() {
    // 白球击球后，球缓慢移动时切换上帝视角
    const slowThreshold = 0.15
    return this.table.balls.some(
      (b) =>
        b.inMotion() && b.vel.length() > 0 && b.vel.length() < slowThreshold
    )
  }

  viewFrustum() {
    const c = this.camera.camera
    this.frustum.setFromProjectionMatrix(
      this.projScreenMatrix.multiplyMatrices(
        c.projectionMatrix,
        c.matrixWorldInverse
      )
    )
    return this.frustum
  }
}
