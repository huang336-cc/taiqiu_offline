import { WebGLRenderer, SRGBColorSpace, NoToneMapping, PCFShadowMap } from "three"
import { Session } from "../network/client/session"

/**
 * 惰性创建/重建 WebGLRenderer。
 *
 * v1.1.10 关键改动：不再因为容器尺寸为 0 直接 return undefined。
 * 折叠屏在折叠/展开瞬间，容器 offsetWidth/Height 会短暂为 0，旧逻辑一旦在这一帧
 * 调用 renderer() 就会永久放弃创建（View.renderer 是 readonly 时尤甚），导致黑屏。
 * 现在返回 undefined 但记录待重试的 element，由 View 在下一帧/resize 时主动重试。
 *
 * v1.1.28：移除 v1.1.21 引入的诊断浮层（ensureDiagOverlay / diagState / setDiagStage /
 *          reportWebGLEError）。游戏已在真机稳定运行（1142+ 帧连续渲染、零异常），
 *          不再需要常驻状态显示；真正的 WebGL 创建/上下文错误改为 console.error/warn。
 */
let pendingElement: HTMLElement | null = null
let retryCount = 0
const MAX_RETRY = 60 // 约 1 秒（60fps）

export function renderer(element: HTMLElement) {
  if (typeof process !== "undefined") {
    return undefined
  }

  const width = element.offsetWidth
  const height = element.offsetHeight
  if (width === 0 || height === 0) {
    // 不再直接报错放弃。记录待重试元素，调度下一帧重试。
    pendingElement = element
    if (retryCount === 0) {
      scheduleRetry()
    }
    return undefined
  }

  // 尺寸恢复，重置重试计数
  retryCount = 0
  pendingElement = null

  return createRenderer(element, width, height)
}

/** 惰性重建入口：View 在 ResizeObserver/resize 检测到尺寸从 0 恢复时调用。 */
export function ensureWebRenderer(element: HTMLElement): WebGLRenderer | undefined {
  const width = element.offsetWidth
  const height = element.offsetHeight
  if (width === 0 || height === 0) {
    return undefined
  }
  // 尺寸有效，尝试创建
  retryCount = 0
  pendingElement = null
  return createRenderer(element, width, height)
}

function scheduleRetry() {
  if (retryCount >= MAX_RETRY) {
    console.error(
      "[WebGL] 渲染容器持续为 0 超过 " + MAX_RETRY + " 帧，已放弃。可能是 WebView 异常。"
    )
    pendingElement = null
    retryCount = 0
    return
  }
  retryCount++
  requestAnimationFrame(() => {
    if (!pendingElement) return
    const el = pendingElement
    const w = el.offsetWidth
    const h = el.offsetHeight
    if (w > 0 && h > 0) {
      // 尺寸恢复，触发一次重建（通过 globalThis 钩子让 View 主动拉）
      const hook = (globalThis as any).__rendererReady
      if (typeof hook === "function") {
        hook(el)
      }
      pendingElement = null
      retryCount = 0
    } else {
      scheduleRetry()
    }
  })
}

function createRenderer(
  element: HTMLElement,
  width: number,
  height: number
): WebGLRenderer | undefined {
  const lod = Session.getLod()

  let glRenderer: WebGLRenderer | undefined
  try {
    glRenderer = new WebGLRenderer({
      // v1.3.93：MSAA 改为**始终开启**，不再随画质档开关。
      //
      // 原先是 `antialias: lod >= 1`，即画质档 0 完全关闭多重采样。用户反馈
      // 「锯齿太多，整体的画质差」，而 MSAA 恰恰是治边缘走样最直接、最便宜
      // 的手段：它由 GPU 的 MSAA 硬件路径完成，对 4x 采样而言显存与带宽开销
      // 在现代移动 GPU 上完全可接受（相比关掉后满屏爬行的边缘锯齿，
      // 这点开销换来的观感提升是压倒性的）。
      //
      // 真正的低端护栏应该是**分辨率**（见 computeCappedDPR，档 0 的 cap 仍是
      // 1x）和**几何细分度**（见 BallMesh.ballGeometryDetail），而不是砍掉抗锯齿。
      antialias: true,
      depth: true,
      powerPreference: lod <= 1 ? "low-power" : "high-performance",
      stencil: false,
      alpha: false,
    })
  } catch (e) {
    console.error(
      "[WebGL] 创建 WebGLRenderer 失败：" +
        (e instanceof Error ? e.message : String(e))
    )
    return undefined
  }

  // 兜底：如果上下文拿不到，three.js 在某些 WebView 上不会抛异常，而是留下一个无上下文的 canvas
  const gl = glRenderer.getContext()
  if (!gl) {
    console.error(
      "[WebGL] getContext() 返回空。请确认系统 WebView 已更新，并尝试开启硬件加速。"
    )
    glRenderer.dispose()
    return undefined
  }

  // 监听上下文丢失/恢复
  glRenderer.domElement.addEventListener("webglcontextlost", (e) => {
    e.preventDefault()
    console.warn("[WebGL] 上下文丢失 (context lost)，正在尝试恢复…")
  })
  glRenderer.domElement.addEventListener("webglcontextrestored", () => {
    // 上下文已恢复，无需 UI 操作
  })

  glRenderer.shadowMap.enabled = true
  glRenderer.shadowMap.type = PCFShadowMap
  glRenderer.autoClear = true
  glRenderer.setClearColor(0x142a1f, 1)
  glRenderer.outputColorSpace = SRGBColorSpace
  glRenderer.toneMapping = NoToneMapping
  glRenderer.sortObjects = false
  // v1.5.2：关闭 three.js 的着色器错误检查（官方对生产环境的建议，默认 true）。
  //
  // checkShaderErrors=true 时，每个 WebGLProgram 首次使用都会同步调用
  // getProgramInfoLog / getShaderInfoLog —— 这两个是强制 GPU 同步的查询，
  // 会一直等到着色器编译完成才返回。实测（CPU 6x 降速）本项目启动要编译
  // 11 个 program（单个源码约 79KB），仅此项就多花约 336ms（4010→3674ms，-8.4%）；
  // 真机上这类同步查询同样阻塞主线程。开发期排查着色器问题可临时改回 true。
  glRenderer.debug.checkShaderErrors = false
  glRenderer.setSize(width, height)
  // v1.18.20：先按像素预算算出初始缩放，避免首帧就在 4K 缓冲区上渲染
  // （首发第一秒是最容易掉帧、最容易让用户判定「这游戏卡」的时刻）。
  updateBudgetScale(width, height)
  renderScale = budgetScale
  glRenderer.setPixelRatio(computeCappedDPR() * renderScale)
  glRenderer.domElement.draggable = false
  glRenderer.domElement.style.userSelect = "none"
  glRenderer.domElement.addEventListener("dragstart", (e) => e.preventDefault())
  element.appendChild(glRenderer.domElement)

  return glRenderer
}

/**
 * 计算渲染像素比。
 *
 * v1.1.12：把 lod 0~4 的 cap 各上调一档，lod=1 默认档从 0.75x → 1.25x，
 *          解决「球移动时锯齿严重」的反馈——之前 DPR cap 太低，DPR=3
 *          的设备实际只渲染到 0.75 倍逻辑像素（画布分辨率砍到 1/4），
 *          再叠加 antialias 仅在 lod≥4 才开，欠采样 + 无 MSAA 直接出锯齿。
 *
 *          v1.1.10 引入 LOD 是为了避免折叠屏中低端 GPU 触发 WebGL
 *          上下文丢失（黑屏）。本版同步把 antialias 阈值从 lod≥4
 *          放宽到 lod≥1，cap 上调后仍保留原有的性能护栏（最高 2.5x）。
 */
/**
 * v1.18.20：渲染像素预算（设备无关的自适应分辨率）。
 *
 * 背景：大屏平板（如 Xiaomi Pad 5 Pro，2560×1600 / DPR 2）在 lod=3 下
 * 按 base DPR 2 渲染，绘制缓冲高达 2560×1460 ≈ 374 万像素，再叠加 4x MSAA
 * 每帧约 1500 万次采样；同时这类面板多为 120Hz，rAF 每秒索要 120 帧，
 * 于是真机稳定掉到 30fps 甚至更低。实测几何侧只有 29 个 draw call /
 * 10 万三角形，瓶颈完全在填充率，降低渲染像素是唯一有效杠杆。
 *
 * 预算定在 220 万像素：1080p 级别的手机（1080×2400 ≈ 259 万，配 lod 档位
 * 的 DPR cap 后更低）基本不受影响，而 4K 级平板会被压到 ~1.5 倍 DPR，
 * 11 寸屏上肉眼几乎无损。之后由 self-adaptive 控制器按实测帧时间微调。
 */
const PIXEL_BUDGET_TOUCH = 2_200_000
/**
 * 桌面 / 鼠标环境的预算是触屏的两倍。桌面独显或核显都能轻松吃满 4K，
 * 不该为了省电把 27 寸 4K 显示器降采样到 1080p 的等效清晰度。
 */
const PIXEL_BUDGET_DESKTOP = 4_200_000

/** 当前环境适用的像素预算（触屏 = 移动端，其余按桌面放宽）。 */
function pixelBudget(): number {
  try {
    if (typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches) {
      return PIXEL_BUDGET_TOUCH
    }
  } catch {
    /* matchMedia 不可用时走下面的兜底 */
  }
  const touch =
    typeof navigator !== "undefined" && (navigator.maxTouchPoints ?? 0) > 0
  return touch ? PIXEL_BUDGET_TOUCH : PIXEL_BUDGET_DESKTOP
}
/** 动态分辨率下限：再低画面就糊得不能看了 */
const MIN_RENDER_SCALE = 0.55

/** 由像素预算推导的缩放上限（1 = 不缩） */
let budgetScale = 1
/** 当前生效的自适应缩放（相对 base DPR），范围 [MIN_RENDER_SCALE, budgetScale] */
let renderScale = 1

export function getRenderScale(): number {
  return renderScale
}

/** 按容器 CSS 尺寸重算预算缩放，并把当前缩放夹进新的区间。 */
export function updateBudgetScale(cssWidth: number, cssHeight: number): void {
  const base = computeCappedDPR()
  const pixels = Math.max(1, cssWidth) * Math.max(1, cssHeight) * base * base
  const budget = pixelBudget()
  budgetScale = pixels <= budget ? 1 : Math.max(MIN_RENDER_SCALE, Math.sqrt(budget / pixels))
  if (renderScale > budgetScale) renderScale = budgetScale
}

/**
 * 应用自适应缩放。返回是否真的改动了 DPR（改动后画质档需要重算投影）。
 * 变化幅度小于 1.5% 直接忽略，避免像素比每帧抖动导致画面呼吸。
 */
export function applyRenderScale(glRenderer: WebGLRenderer, scale: number): boolean {
  const next = Math.min(budgetScale, Math.max(MIN_RENDER_SCALE, scale))
  if (Math.abs(next - renderScale) < 0.015) return false
  renderScale = next
  glRenderer.setPixelRatio(computeCappedDPR() * next)
  return true
}

function computeCappedDPR() {
  const lod = Session.getLod()
  const device = globalThis.devicePixelRatio ?? 1

  // v1.3.93：中高画质档的 cap 各上调一档。
  //
  // 背景：DPR cap 是「渲染分辨率」的直接闸门 —— cap=2 意味着 DPR=3 的手机
  // 只按 2x 渲染，相当于把渲染分辨率砍掉 (2/3)² ≈ 56%，画面上就是整体发糊 +
  // 边缘锯齿。用户反馈「整体的画质差」，cap 偏低是仅次于几何细分度的第二大
  // 因素（在 MSAA 已改为始终开启之后）。
  //
  // 调整：档 2 从 1.5 → 2，档 3 从 2 → 2.5，档 4 从 2.5 → 3。档 0/1 保持
  // 1 / 1.25 不动 —— 那是低端机护栏，动了会真掉帧。MSAA 现在始终开启，
  // 加上球几何在低档也提到 detail 2，低档的观感已经比改前明显好，
  // 不需要再靠抬 DPR 补偿。
  let cap: number
  switch (lod) {
    case 0:
      cap = 1
      break
    case 1:
      cap = 1.25
      break
    case 2:
      cap = 2
      break
    case 3:
      cap = 2.5
      break
    case 4:
      cap = 3
      break
    // 修复：原 switch 只到 case 4，QualityLevel 最高为 5（"最高画质"），
    // lod=5 会掉进 default=2，导致「调到最高档反而比 4 档更糊、锯齿更重」。
    // 现显式给出 3x 超采样，用更高渲染分辨率压制锯齿。
    case 5:
      cap = 3
      break
    default:
      cap = 2
      break
  }
  return Math.min(device, cap)
}

/**
 * v1.3.93：按当前画质档与设备像素比刷新渲染器的像素比。
 *
 * 修的问题：`setPixelRatio(computeCappedDPR())` 原先**只在创建渲染器时调一次**
 * （见 createRenderer 末尾），而 resize 路径（view.ts 的 updateSize 分支）只调
 * setSize / setViewport / setScissor，**从不刷新 DPR**。后果有两类：
 *
 *  1. 旋转屏幕 / 折叠屏展开后，`devicePixelRatio` 可能变化（横竖屏的 DPR 常不同），
 *     渲染分辨率却仍按旧 DPR 算，画质要么糊要么白白多渲染；
 *  2. 用户在设置里改了画质档，本函数是让它**当场生效**的钩子（否则要退出重进）。
 *
 * 返回是否真的发生了变化，便于调用方决定要不要顺带 updateProjectionMatrix。
 */
export function refreshPixelRatio(glRenderer: WebGLRenderer, cssWidth?: number, cssHeight?: number): boolean {
  // v1.18.20：尺寸变化时先重算像素预算（横竖屏 / 折叠屏会改变 CSS 尺寸），
  // 再按 base DPR × 当前自适应缩放应用，避免旋转后回到 4K 缓冲。
  if (cssWidth && cssHeight) updateBudgetScale(cssWidth, cssHeight)
  const next = computeCappedDPR() * renderScale
  if (Math.abs(glRenderer.getPixelRatio() - next) < 0.005) return false
  glRenderer.setPixelRatio(next)
  return true
}

/**
 * 全局未捕获异常兜底：仅打印到 console（v1.1.28 已移除诊断浮层）。
 *
 * 此前会汇聚到诊断浮层便于远程定位黑屏；现在没有浮层，错误只在 console
 * 可见。如真机再现"无声黑屏"，可通过 USB 调试 `adb logcat | grep Billiards`
 * 抓取本文件的 console 输出定位根因。
 */
if (
  typeof globalThis !== "undefined" &&
  typeof (globalThis as any).addEventListener === "function"
) {
  ;(globalThis as any).addEventListener("error", (e: any) => {
    const msg = e?.message ?? (e?.error ? String(e.error) : "未知错误")
    console.error("[Billiards] 运行时异常:", msg)
  })
  ;(globalThis as any).addEventListener("unhandledrejection", (e: any) => {
    const msg =
      e?.reason?.message ?? String(e?.reason ?? "未处理的 Promise 拒绝")
    console.error("[Billiards] 异步异常:", msg)
  })
}