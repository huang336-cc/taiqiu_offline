import { BrowserContainer } from "./container/browsercontainer"
import { AngleInput } from "./view/dom/angleinput"
import { getCanvas } from "./utils/dom"
import { VERSION } from "./utils/version"
import { Settings } from "./utils/settings"
import { applyControlSchemeAttr } from "./view/control-scheme"
import { updateNotchShift } from "./utils/notch"
import { PocketGeometry } from "./view/pocketgeometry"
import { restartGame as restartMatch } from "./view/notification"
import { primeReplayCache, readReplayFromStorage } from "./utils/replay-nav"
import { readReplayHandoff } from "./utils/replay-store"

customElements.define("angle-input", AngleInput)

/** 启动时的画质档位：浮层下发不同档位时才触发即时套用（见 setupOverlayControls）。 */
// 必须声明在 initialise() 调用之前，否则进入 async 函数即访问会触发 TDZ ReferenceError。
let bootLod = 3

initialise().catch((err) => {
  console.error("[boot] 初始化失败", err)
})

async function initialise() {
  console.log("奥特曼的台球 离线版", VERSION)

  // 预读设置，确保渲染器创建前画质档位已就绪
  const settings = Settings.get()
  bootLod = settings.lod
  applyQualityClass(settings.lod)
  // v2.14.0：把操作方式写到 <html data-control-scheme>，整套沉浸 HUD 由 CSS 驱动
  applyControlSchemeAttr()

  const canvas3d = getCanvas("viewP1")!
  const params = new URLSearchParams(location.search)
  // v2.1.5：大回放走 IndexedDB 交接（sessionStorage 写不下），启动前异步预载
  const replayId = params.get("replayId")
  if (replayId && !readReplayFromStorage(replayId)) {
    try {
      const handoff = await readReplayHandoff(replayId)
      if (handoff) primeReplayCache(replayId, handoff)
    } catch (err) {
      console.error("[replay] IndexedDB 交接数据读取失败", err)
    }
  }
  const browserContainer = new BrowserContainer(canvas3d, params)
  browserContainer.start()
  // v1.4.6：暴露「卸载游戏、释放 WebGL/Audio 资源」钩子。
  // 返回主菜单走整页导航，但部分 WebView 不触发 pagehide/beforeunload，故在
  // 跳转前由 back-confirm-cn.js 主动调用，绕开 WebView 不可靠的资源回收——
  // 反复进出累积到 WebGL context 上限会卡死（用户反馈的「几次就卡住」）。
  ;(globalThis as any).__onExitToMenu = () => {
    try { browserContainer.teardown() } catch {}
  }
  // 调试句柄：仅在显式打开 ?debug=1 时挂载，发布版不带，
  // 既能给自动化测试用，也不污染正式包
  if (params.get("debug") === "1") {
    ;(globalThis as any).__bc = browserContainer
    ;(globalThis as any).__bc.PocketGeometry = PocketGeometry
  }

  setupMobileBehaviour()
  setupOverlayControls(browserContainer)
  setupResizeListeners(browserContainer)
  setupViewportFit()
}

/**
 * v1.1.10：折叠屏折叠/展开 + 旋转感知。
 *
 * 鸿蒙折叠机在折叠/展开瞬间，WebView 容器尺寸会经历 0 → 目标尺寸的跳变。
 * 不加监听时，View 只能靠 ResizeObserver 被动缓存尺寸，不会主动触发重建渲染，
 * 导致折叠后黑屏几百毫秒甚至永久黑屏（若 renderer 在 0 尺寸帧被放弃创建）。
 *
 * 这里在 resize/orientationchange 时去抖 50ms 后主动调一次 ensureRendererAndRender，
 * 确保尺寸恢复后立刻重建渲染器并渲染一帧。
 */
function setupResizeListeners(browserContainer: BrowserContainer) {
  let debounceTimer: number | undefined
  const debouncedRender = () => {
    if (debounceTimer !== undefined) {
      clearTimeout(debounceTimer)
    }
    debounceTimer = window.setTimeout(() => {
      try {
        browserContainer.container?.view?.ensureRendererAndRender()
      } catch {
        /* 尚未初始化时忽略 */
      }
    }, 50)
  }

  window.addEventListener("resize", debouncedRender)
  window.addEventListener("orientationchange", debouncedRender)

  // v1.2.30：iOS Safari 的地址栏展开/收起不会触发 window.resize，
  // 但会触发 visualViewport.resize。监听它才能及时更新 canvas/body 尺寸，
  // 避免黑边或球桌比例畸变。
  const visualViewport = (window as any).visualViewport
  if (visualViewport && typeof visualViewport.addEventListener === "function") {
    visualViewport.addEventListener("resize", debouncedRender)
  }

  // screen.orientation change（容错：部分 WebView 不支持）
  const orientation = (screen as any)?.orientation
  if (orientation && typeof orientation.addEventListener === "function") {
    orientation.addEventListener("change", debouncedRender)
  }
}

/**
 * v1.2.32：iOS Safari / 微信等 WebView 的底部工具栏/操作栏会以 overlay 形式
 * 盖在页面内容之上，导致游戏底部操作栏被压住。通过 visualViewport 计算
 * layout viewport 与 visual viewport 的高度差，得到底部被遮挡的高度，写入
 * --vv-bottom CSS 变量；CSS 再用它把 .panel / 回放进度条整体上移，确保
 * 击球/力度/视角等控件始终位于工具栏上方。
 */
function setupViewportFit() {
  const update = () => {
    const vv = (window as any).visualViewport
    let bottom = 0
    if (vv) {
      bottom = Math.max(0, Math.round(window.innerHeight - vv.height))
    }
    document.documentElement.style.setProperty("--vv-bottom", `${bottom}px`)
    updateNotchShift()
  }
  update()

  const vv = (window as any).visualViewport
  if (vv && typeof vv.addEventListener === "function") {
    vv.addEventListener("resize", update)
    vv.addEventListener("scroll", update)
  }
  window.addEventListener("resize", update)
  window.addEventListener("orientationchange", update)
}

/** 低画质档位下给 body 加类，关闭一些昂贵的 CSS 效果 */
function applyQualityClass(lod: number) {
  document.body?.classList.toggle("lod-low", lod <= 1)
}

/**
 * 帮助/设置浮层与主菜单之间的联动。
 * 设置面板保存后会 postMessage 过来，这里即时生效，无需重开游戏。
 */
function setupOverlayControls(browserContainer: BrowserContainer) {
  const backToMenu = document.getElementById("backToMenu")
  if (backToMenu) {
    backToMenu.onclick = () => {
      // v1.3.75：与系统返回键走同一套金棕木纹确认弹窗，并提示会清零系列赛比分。
      // 此前这里直接 location.href 跳走，玩家一个手滑就把「系列赛 你 3 : 1」全丢了。
      const confirmExit = (
        globalThis as unknown as { __showExitConfirm?: () => void }
      ).__showExitConfirm
      if (typeof confirmExit === "function") {
        confirmExit()
        return
      }
      globalThis.location.href = "menu.html"
    }
  }

  // 设置浮层「再来一局」：先关闭浮层，再弹二次确认，确认后才原地重开本局
  const restartGame = document.getElementById("restartGame")
  if (restartGame) {
    restartGame.onclick = () => {
      document.getElementById("helpOverlay")?.setAttribute("hidden", "true")
      const c = browserContainer.container
      if (c?.notification) {
        c.notification.show(
          {
            type: "Info",
            title: "确认重新开始本局？",
            subtext: "将重新摆球并开始新一局",
            extra:
              '<button class="notification-btn" data-notification-action="confirm-restart">重新开始</button>' +
              '<button class="notification-btn" data-notification-action="cancel-restart">取消</button>',
            duration: 0,
          },
          0,
          {
            // v1.3.76：与结算面板「继续对战」共用同一套确定性重开
            "confirm-restart": () => restartMatch(),
            "cancel-restart": () => c.notification.clear(),
          }
        )
      } else {
        restartMatch()
      }
    }
  }

  globalThis.addEventListener("message", (e: MessageEvent) => {
    if (!e.data) return
    // 对局内实时换肤（item 1）：立即刷新球杆与球台外观，无需重开
    if (e.data.type === "billiards-apply-skin") {
      try {
        // 先按浮层刚写入的 localStorage 刷新缓存，再落定皮肤，
        // 避免用本页的旧快照覆盖掉浮层同时改动的其它设置
        Settings.reload()
        Settings.set("skin", e.data.skin)
        browserContainer.container?.view?.applySkin(e.data.skin)
      } catch {
        /* 尚未初始化时忽略 */
      }
      return
    }
    if (e.data.type === "billiards-apply-cuetheme") {
      try {
        Settings.reload()
        Settings.set("cueTheme", e.data.cueTheme)
        browserContainer.container?.view?.applyCueTheme(e.data.cueTheme)
      } catch {
        /* 尚未初始化时忽略 */
      }
      return
    }
    // v1.8.6：球桌外观已下线（只剩经典原木），"billiards-apply-tableskin"
    // 这条外来消息通道一并移除 —— 界面上再无发送方。
    // 对局内实时切换环境场景（item 4）：刷新背景贴图与氛围光
    if (e.data.type === "billiards-apply-scene") {
      try {
        Settings.reload()
        Settings.set("scene", e.data.scene)
        browserContainer.container?.view?.applyScene(e.data.scene)
      } catch {
        /* 尚未初始化时忽略 */
      }
      return
    }
    if (e.data.type !== "billiards-settings") return
    // 让本页缓存失效后重新读取
    Settings.reload()
    const settings = Settings.get()
    applyQualityClass(settings.lod)
    // 浮层改了画质档位：当场套用（阴影/球体/各向异性/DPR 即时生效，抗锯齿需重开）
    if (typeof e.data.lod === "number" && e.data.lod !== bootLod) {
      try {
        browserContainer.container?.applyRuntimeSettings({ lod: e.data.lod })
      } catch {
        /* 尚未初始化时忽略 */
      }
    }
    try {
      browserContainer.container?.table?.cue?.showHelper(settings.aimAssist)
      // 进球辅助线开关：关掉时立刻收线，开启则下一帧自然重绘
      if (!settings.aimLine) {
        browserContainer.container?.table?.cue?.hideTargetLine()
      }
      // 横向瞄准滑动条开关
      browserContainer.container?.table?.cue?.aimInputs?.applyAimSliderVisibility()
      // 浮层可能改了球杆主题，重新套用
      browserContainer.container?.table?.cue?.applyCueTheme(
        settings.cueTheme
      )
      // 浮层可能改了环境场景，重新套用
      browserContainer.container?.view?.applyScene(settings.scene)
      // 浮层可能改了台球桌皮肤，重新套用
      browserContainer.container?.view?.applyTableSkin(settings.tableSkin)
    } catch {
      /* 尚未初始化时忽略 */
    }
  })
}

/**
 * 手机端体验优化：
 * - 阻止双指缩放与双击放大，避免误触打断瞄准
 * - 阻止长按弹出系统菜单
 *
 * v1.4.5 修复「偶发点击无反应」：原实现对 300ms 内的连续 touchend 一律
 * preventDefault()，而被 preventDefault 的那次触摸**不会再合成 click** ——
 * 用户快速连点任意按钮（如：点齿轮 → 点「返回主菜单」→ 点弹窗「退出主菜单」，
 * 任意两步间隔 <300ms）时，第二次点击会被静默吞掉，表现为「点了没反应」，
 * 且越急越点不动。现改为：交互元素（按钮/链接/输入框等）不再被吞 click，
 * 仅在非交互区域保留防双击缩放；双击缩放本身由 CSS touch-action 兜底。
 */
const INTERACTIVE_SELECTOR =
  "button, a, input, select, textarea, label, [role='button'], [data-notification-action]"

function setupMobileBehaviour() {
  document.addEventListener(
    "gesturestart",
    (e) => {
      e.preventDefault()
    },
    { passive: false }
  )

  let lastTouch = 0
  document.addEventListener(
    "touchend",
    (e) => {
      const now = Date.now()
      const t = e.target
      const interactive =
        t instanceof Element &&
        typeof t.closest === "function" &&
        t.closest(INTERACTIVE_SELECTOR) !== null
      // 交互元素：绝不吃掉 click（这是「退出弹窗点了没反应」的根因）
      if (!interactive && now - lastTouch < 300) {
        e.preventDefault()
      }
      lastTouch = now
    },
    { passive: false }
  )

  document.addEventListener("contextmenu", (e) => e.preventDefault())
}
