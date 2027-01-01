import type { Camera } from "./camera"

/**
 * 观察机位手势 —— 单指旋转 + 捏合/滚轮缩放（farView 全桌机位与 lookView 释放视角共用）。
 *
 * 设计要点（都是被既有输入链逼出来的）：
 *
 * 1. **绑 `view.element` 而不是 `view.canvas`，用捕获阶段**。
 *    `renderer.domElement` 会在折叠屏尺寸恢复时惰性重建（utils/webgl.ts
 *    `ensureWebRenderer`），绑 canvas 会随重建失效；绑容器则一劳永逸。
 *    捕获阶段先于 `Drawing.onPointerDown`（点球对准）与
 *    `PointerDragInput.interact(...).draggable`（拖屏改瞄准）执行，可以整段吞掉事件。
 *    `pointermove` / `pointerup` 另绑在 window 捕获阶段，手指拖出容器也不丢手势。
 *
 * 2. **只对 canvas 上的指针生效**。HUD 按钮（相机/摆球/回放/力度条）也在
 *    `view.element` 内，若一律拦截，用户的全桌/观察机位下就点不动按钮、切不走模式。
 *
 * 3. **门控 `cam.mode === cam.farView || cam.mode === cam.lookView`**，其它机位一行不改、一个事件不拦。
 *
 * 4. **刷新 `lastEventTime`**：容器在无事件且画面静止约 4s 后会停
 *    `view.render()`（rAF 仍跑，见 Container.IDLE_RENDER_MS），不刷新的话手势
 *    停手片刻就会「冻住」。
 *
 * 5. `setPointerCapture` 对合成/已释放指针会抛 NotFoundError，吞掉即可
 *    （沿用 controller/replay.ts 的做法）。
 *
 * v2.16.0：`lookView`（释放视角）额外支持平移目标点 ——
 *   · 双指拖动：捏合缩放 + 两指中点平移（同时生效，和地图类应用一致）；
 *   · 单指 Shift 拖动 / 右键拖动：平移（桌面端）。
 *   farView 保持原样（只旋转 + 缩放，注视点仍锁 FAR_TARGET）。
 */
export function setupFarGestures(
  element: HTMLElement,
  camera: Camera,
  getCanvas: () => HTMLCanvasElement | undefined,
  onActivity: () => void,
  /**
   * v2.19.1：释放视角下的点球对准。
   * 观察机位本来会整段吞掉指针事件（点球对准失效），这里在吞掉的同时识别
   * 「单指轻点」（位移 < 8px、时长 < 450ms、未发生双指/平移）并回调屏幕坐标，
   * 由容器把球杆对准被点的球 —— 只对准、不退回瞄准机位。
   */
  onTap?: (x: number, y: number) => void
) {
  const pointers = new Map<number, { x: number; y: number; pan: boolean }>()
  let pinchDist = 0
  let midX = 0
  let midY = 0
  /** 单指按下起点/时刻，用于 tap 识别（仅释放视角） */
  const tapStarts = new Map<number, { x: number; y: number; t: number }>()
  let multiTouch = false

  const isFar = () => camera.mode === camera.farView
  const isLook = () => camera.mode === camera.lookView
  const active = () => isFar() || isLook()
  const onCanvas = (e: Event) => {
    const canvas = getCanvas()
    return !!canvas && e.target === canvas
  }
  const twoFingerMid = () => {
    const [a, b] = [...pointers.values()]
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  }

  const onPointerDown = (e: PointerEvent) => {
    if (!active() || !onCanvas(e)) return
    // 捕获阶段整段吞掉：点球对准 / 拖屏改瞄准 / 击球都不该在观察机位触发
    e.stopPropagation()
    e.preventDefault()
    // 鼠标右键 / Shift 拖动 = 平移（仅释放视角）
    const pan = isLook() && (e.button === 2 || e.shiftKey)
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, pan })
    if (isLook() && e.button === 0 && !e.shiftKey && pointers.size === 1) {
      tapStarts.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now() })
    }
    if (pointers.size > 1) multiTouch = true
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()]
      pinchDist = Math.hypot(a.x - b.x, a.y - b.y)
      const m = twoFingerMid()
      midX = m.x
      midY = m.y
    }
    // 这里刻意**不调用 setPointerCapture**：实测在 element 捕获阶段调用会
    // 立刻派发 pointerout / pointerleave（target 从 canvas 变成 element），
    // 若绑了 pointerleave 就会把刚登记的指针删掉，后续 move 全部失效。
    // 改由 window 捕获阶段持续收 move/up，见下方绑定。
    onActivity()
  }

  const onPointerMove = (e: PointerEvent) => {
    const prev = pointers.get(e.pointerId)
    if (!prev || !active()) return
    e.stopPropagation()
    const dx = e.clientX - prev.x
    const dy = e.clientY - prev.y
    pointers.set(e.pointerId, { ...prev, x: e.clientX, y: e.clientY })
    if (pointers.size >= 2) {
      const [a, b] = [...pointers.values()]
      const d = Math.hypot(a.x - b.x, a.y - b.y)
      if (pinchDist > 0 && d > 0) {
        if (isLook()) camera.zoomLookBy(pinchDist / d)
        else camera.zoomFarBy(pinchDist / d)
      }
      pinchDist = d
      if (isLook()) {
        // 两指整体移动 → 平移观察目标（与捏合同时生效）
        const mx = (a.x + b.x) / 2
        const my = (a.y + b.y) / 2
        camera.panLookBy(mx - midX, my - midY)
        midX = mx
        midY = my
      }
    } else if (prev.pan && isLook()) {
      camera.panLookBy(dx, dy)
    } else if (isLook()) {
      camera.orbitLookBy(dx, dy)
    } else {
      camera.orbitFarBy(dx, dy)
    }
    onActivity()
  }

  const onPointerUp = (e: PointerEvent) => {
    if (!pointers.has(e.pointerId)) return
    pointers.delete(e.pointerId)
    if (pointers.size < 2) pinchDist = 0
    if (pointers.size < 1) {
      midX = 0
      midY = 0
      multiTouch = false
    }
    // v2.19.1：释放视角「单指轻点」→ 点球对准（只对准，不退回瞄准机位）
    const start = tapStarts.get(e.pointerId)
    tapStarts.delete(e.pointerId)
    if (start && onTap && isLook() && !multiTouch && pointers.size === 0) {
      const dx = e.clientX - start.x
      const dy = e.clientY - start.y
      const dt = performance.now() - start.t
      if (Math.hypot(dx, dy) < 8 && dt < 450) {
        onTap(e.clientX, e.clientY)
      }
    }
  }

  const onWheel = (e: WheelEvent) => {
    if (!active() || !onCanvas(e)) return
    // 文档级 wheel（view/dom/aiminputs.ts:140）会改击球力度，必须挡在冒泡前
    e.preventDefault()
    e.stopPropagation()
    if (isLook()) camera.zoomLookBy(e.deltaY > 0 ? 1.08 : 1 / 1.08)
    else camera.zoomFarBy(e.deltaY > 0 ? 1.08 : 1 / 1.08)
    onActivity()
  }

  // 释放视角下长按/右键不应弹浏览器菜单（尤其是右键平移时）
  const onContextMenu = (e: Event) => {
    if (!isLook() || !onCanvas(e)) return
    e.preventDefault()
    e.stopPropagation()
  }

  const opts: AddEventListenerOptions = { capture: true }
  element.addEventListener("pointerdown", onPointerDown, opts)
  // window 捕获阶段：拖出容器也不丢 move/up；非观察机位或无活跃指针时直接 return
  globalThis.addEventListener("pointermove", onPointerMove, opts)
  globalThis.addEventListener("pointerup", onPointerUp, opts)
  globalThis.addEventListener("pointercancel", onPointerUp, opts)
  element.addEventListener("wheel", onWheel, { ...opts, passive: false })
  element.addEventListener("contextmenu", onContextMenu, opts)
}
