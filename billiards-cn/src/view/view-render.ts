import { Vector3, WebGLRenderer } from "three"
import { Camera } from "./camera"
import { ensureWebRenderer, refreshPixelRatio } from "../utils/webgl"
import { Settings } from "../utils/settings"
import { TableGeometry } from "./tablegeometry"
import { ViewQualityBase } from "./view-quality"
import { scheduleCuePortrait } from "./cueportrait"

/** 渲染循环与构图（render / renderCamera / filmOffset，v2.6.3 从 view.ts 拆出）。 */
export abstract class ViewRenderBase extends ViewQualityBase {
  protected abstract applyScene(sceneId: string): void
  abstract isInMotionNotVisible(): boolean
  abstract isMovingSlowly(): boolean

  sizeChanged() {
    // Avoid reading offsetWidth/offsetHeight in high-frequency loops when ResizeObserver is supported.
    // This prevents layout thrashing.
    if (typeof ResizeObserver === "undefined") {
      return (
        this.windowWidth != this.element?.offsetWidth ||
        this.windowHeight != this.element?.offsetHeight
      )
    }
    return (
      this.windowWidth !== this.cachedWidth ||
      this.windowHeight !== this.cachedHeight
    )
  }

  /**
   * v1.18.20：供 Container 的自适应分辨率控制器读写像素比。
   * renderer 本身仍是私有字段，避免外部乱改渲染状态。
   */
  getRenderer(): WebGLRenderer | undefined {
    return this.renderer
  }

  updateSize() {
    const hasChanged = this.sizeChanged()
    if (hasChanged) {
      if (typeof ResizeObserver === "undefined") {
        this.windowWidth = this.element?.offsetWidth
        this.windowHeight = this.element?.offsetHeight
      } else {
        this.windowWidth = this.cachedWidth
        this.windowHeight = this.cachedHeight
      }
    }
    return hasChanged
  }

  render() {
    // v1.2.26：回放模式下禁止自动切俯视。
    // 原逻辑：任意球缓慢移动（isMovingSlowly）或出框（isInMotionNotVisible）时，
    // 每帧 suggestMode(topView) 把相机切到俯视——这是「回放中每次击球后被切成俯视」
    // 的真正根因。回放由自身 forceMode/suggestMode 选定视角（固定=spectatorView /
    // 俯视=topView），不应被这里的实时逻辑覆盖；故回放模式直接跳过。
    if (
      (this.isInMotionNotVisible() || this.isMovingSlowly()) &&
      !this.camera.isZoomedOut &&
      !document.body.classList.contains("replay-mode")
    ) {
      this.camera.suggestMode(this.camera.topView)
    }
    this.renderCamera(this.camera)
  }

  /** v2.10.7：缓存底栏预留高度，变化时刷新相机视口偏移 */
  private lastBarHeight = -1

  /** 读取底部透明操作栏的预留高度（回放模式隐藏时为 0） */
  private bottomBarHeight(): number {
    if (typeof document === "undefined") return 0
    const panel = document.getElementById("panel")
    if (!panel) return 0
    const cs = getComputedStyle(panel)
    if (cs.display === "none" || cs.visibility === "hidden") return 0
    const h = panel.offsetHeight
    return Number.isFinite(h) && h > 0 ? h : 0
  }

  renderCamera(cam: Camera) {
    const sizeChanged = this.updateSize()
    const width = this.windowWidth
    const height = this.windowHeight
    // v2.10.7：底栏悬浮在铺满全屏的画布之上，用相机视口偏移把原有构图
    // 锁定在上方 contentH 像素，底部 barH 像素显示场景向下延伸的地板/墙面。
    const barH = this.bottomBarHeight()
    const contentH = Math.max(1, height - barH)
    const barChanged = barH !== this.lastBarHeight

    // v1.1.10：渲染器惰性重建。
    // 折叠屏折叠瞬间容器为 0，构造时 renderer() 返回 undefined；
    // 尺寸恢复后在这里主动重建，避免永久黑屏。
    if (!this.renderer && width > 0 && height > 0 && this.element) {
      this.renderer = ensureWebRenderer(this.element)
      if (this.renderer) {
        // 新建的 renderer 需要完整初始化一次尺寸/视口/裁剪
        this.renderer.setSize(width, height)
        this.renderer.setViewport(0, 0, width, height)
        this.renderer.setScissor(0, 0, width, height)
        this.renderer.setScissorTest(true)
        cam.camera.aspect = width / contentH
        cam.camera.setViewOffset(width, contentH, 0, 0, width, height)
        cam.camera.updateProjectionMatrix()
        this.lastFov = cam.camera.fov
        // 重建后需要重新应用场景的 clearColor / toneMapping
        this.applyScene(Settings.get().scene)
        // v2.18.3：渲染器就绪后补渲染一次力度条球杆底图
        scheduleCuePortrait(200)
      }
    }

    if (sizeChanged) {
      // v1.3.93：resize 时一并刷新像素比。
      // 旋转屏幕 / 折叠屏变换后 devicePixelRatio 可能改变，而像素比此前只在
      // 创建渲染器时设定过一次，导致渲染分辨率与当前屏幕不匹配（画质偏糊）。
      if (this.renderer) {
        refreshPixelRatio(this.renderer, width, height)
        this.renderer.setSize(width, height)
        this.renderer.setViewport(0, 0, width, height)
        this.renderer.setScissor(0, 0, width, height)
        this.renderer.setScissorTest(true)
      }

      cam.camera.aspect = width / contentH
    }

    // v2.10.7：尺寸或底栏高度变化时同步视口偏移与投影矩阵。
    // 放在 computeFilmOffset 之前，保证 filmOffset 基于最终投影矩阵计算。
    if (sizeChanged || barChanged) {
      if (barH > 0 && height > contentH) {
        cam.camera.setViewOffset(width, contentH, 0, 0, width, height)
      } else {
        cam.camera.clearViewOffset()
      }
      this.lastBarHeight = barH
      cam.camera.updateProjectionMatrix()
      this.lastFov = cam.camera.fov
    }

    /**
     * v2.3.4：横屏对局时把球台水平偏移到「左上比分栏」与「右上设置/全桌按钮」
     * 之间的安全区。用相机 filmOffset 做投影层平移 —— 不改相机位置/朝向、不动
     * 物理坐标，raycaster 点击映射自动与画面一致。
     *
     * 为什么不再写死 -3.5：filmOffset 是毫米单位，它造成的屏幕位移与 aspect、
     * fov 成反比。固定值在普通 16:9 尚可，但在超宽屏（如 2048×920，aspect≈2.23）
     * 位移过大，把台面右缘推到 96%+，被右上两个圆按钮压住 —— 用户实测反馈。
     *
     * 新算法：把当前相机（清零 filmOffset 后）下台面左右缘投影到 NDC，
     *   主约束：左缘越过比分栏右缘（屏幕约 25%）；
     *   上限保护：右缘不超过 91%（右上按钮左缘约 94%，留余量）+ 不裁切；
     *   再按 three 的 filmOffset→NDC 关系反算所需毫米偏移。
     * 结果：普通屏 offset≈0 居中；超宽屏自适应小幅右移，两边 HUD 都不压。
     * 仅横屏（aspect>1）生效。
     */
    const targetFilmOffset = this.computeFilmOffset(cam)

    if (
      sizeChanged ||
      cam.camera.fov !== this.lastFov ||
      cam.camera.filmOffset !== targetFilmOffset
    ) {
      cam.camera.filmOffset = targetFilmOffset
      cam.camera.updateProjectionMatrix()
      this.lastFov = cam.camera.fov
    }

    // v1.18.20：配合 shadowMap.autoUpdate=false —— 只在台面有球在动（或球杆
    // 正在进行击球动画）时刷新一次阴影图，静止时完全跳过 shadow pass。
    this.updateShadowMap()

    this.renderer?.render(this.scene, cam.camera)
  }

  /**
   * v2.3.4：按台面在屏幕上的实际投影，自适应计算 filmOffset（毫米）。
   * 详见 renderCamera 里的说明。纯几何计算，不改变相机位置/朝向/物理坐标。
   */
  protected readonly _foLeft = new Vector3()
  protected readonly _foRight = new Vector3()
  protected computeFilmOffset(cam: { camera: any }): number {
    const camera = cam.camera
    const aspect = camera.aspect
    if (!(aspect > 1)) return 0 // 竖屏不偏移：画面窄，右移会把台面裁出屏幕

    // 1) 清零 filmOffset，得到「自然构图」下台面左右缘（含木框外沿余量）的 NDC x。
    //    project() 依赖当前 projectionMatrix 与 matrixWorldInverse。
    const savedOffset = camera.filmOffset
    const hadOffset = savedOffset !== 0
    if (hadOffset) {
      camera.filmOffset = 0
      camera.updateProjectionMatrix()
    }
    camera.updateMatrixWorld()
    const X = TableGeometry.X + 0.06
    const leftNdc = this._foLeft.set(-X, 0, 0).project(camera).x
    const rightNdc = this._foRight.set(X, 0, 0).project(camera).x
    const centerNdc = (leftNdc + rightNdc) / 2
    const tableW = rightNdc - leftNdc
    // 恢复 offset 与投影矩阵：调用方只有在 target 变化时才会重设，
    // 稳定态下这里必须自己把矩阵还原，否则画面会停在清零后的构图。
    if (hadOffset) {
      camera.filmOffset = savedOffset
      camera.updateProjectionMatrix()
    }

    // 2) 安全约束（NDC）：左缘越过比分栏，右缘避开右上按钮 + 不裁切。
    const leftSafe = -0.5 // 屏幕 25%
    const rightSafe = 0.82 // 屏幕 91%
    const screenSafeR = 0.96 // 不裁切硬上限
    let targetCenter = leftSafe + tableW / 2
    targetCenter = Math.min(targetCenter, rightSafe - tableW / 2)
    targetCenter = Math.min(targetCenter, screenSafeR - tableW / 2)
    targetCenter = Math.max(targetCenter, centerNdc) // 本就够左就不左移

    // 3) NDC 位移 → filmOffset。three 横屏 getFilmWidth()=filmGauge(35)，
    //    投影矩阵[8] 的位移量 = -filmOffset / (35 * aspect * tan(fov/2))。
    const deltaNdc = targetCenter - centerNdc
    const fovRad = (camera.fov * Math.PI) / 180
    let offset = -deltaNdc * 35 * aspect * Math.tan(fovRad / 2)
    offset = Math.max(-6, Math.min(0, offset))
    return offset
  }
  /**
   * v1.1.10：供 index.ts 的 resize/orientationchange 监听器调用。
   * 折叠/旋转后主动触发一次尺寸更新 + 渲染。
   */
  ensureRendererAndRender() {
    if (!this.element) return
    // 强制刷新缓存尺寸（折叠后 ResizeObserver 可能尚未回调）
    this.cachedWidth = this.element.offsetWidth
    this.cachedHeight = this.element.offsetHeight
    this.renderCamera(this.camera)
  }
}
