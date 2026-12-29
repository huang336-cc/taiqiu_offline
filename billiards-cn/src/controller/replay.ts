/**
 * v1.10.0 回放系统（完全重写）：薄控制器。
 *
 * 架构：进入回放时用 TimelineBuilder 无渲染预计算整局帧数据，FramePlayer
 * 按时间光标查表渲染（零物理重跑）。本控制器只负责生命周期、DOM 绑定、
 * 相机/设置/HUD 接线与清理，不含任何物理/seek 重建逻辑。
 *
 * 保留对外接口（三个调用点 init.ts / end.ts / aim.ts 不改）：
 *   new Replay(container, init, shots, retry?, delay?, diagram?)
 *   onFirst / handleBreak / handleAbort / handleHit / handleInput / retry
 */
import { ControllerBase } from "./controllerbase"
import { AimEvent } from "../events/aimevent"
import { AbortEvent, Controller, Input } from "./controller"
import { BreakEvent } from "../events/breakevent"
import { HitEvent } from "../events/hitevent"
import { GameEvent } from "../events/gameevent"
import { StationaryEvent } from "../events/stationaryevent"
import { ChatEvent } from "../events/chatevent"
import { End } from "./end"
import { Aim } from "./aim"
import { share, shorten } from "../utils/shorten"
import { LOBBY_URL } from "../network/client/constants"
import { buildTimeline } from "../replay/TimelineBuilder"
import { FramePlayer } from "../replay/FramePlayer"
import { ReplayTraceLayer } from "../replay/ReplayTraceLayer"
import { ReplaySettingsRestore } from "../replay/replaySettings"
import { ReplayTimeline, PotMarker } from "../replay/ReplayTimeline"
import { buildReplayExport, collectBallMeta } from "../replay/replay-export"
import { TableConfig } from "../view/tableconfig"
import { saveTextFile } from "../utils/download"
import { Session } from "../network/client/session"
import { isSceneEnvironmentReady } from "../view/sceneenvironment"
import { Settings } from "../utils/settings"
import { Container } from "../container/container"
import { updateNotchShift } from "../utils/notch"

const CUE_THICK = 1.4

export class Replay extends ControllerBase {
  /** v2.1.2：回放片段标记本地存储键（按时间线签名分桶） */
  private static readonly MARK_STORE_KEY = "billiards_cn_replay_marks_v1"

  override get name() {
    return "Replay"
  }

  delay: number
  shots: GameEvent[]
  firstShot: GameEvent
  init
  diagram?
  private timeline: ReplayTimeline | null = null
  private player: FramePlayer | null = null
  private traceLayer: ReplayTraceLayer | null = null
  private settingsRestore: ReplaySettingsRestore | null = null
  private timer: ReturnType<typeof setTimeout> | undefined
  /**
   * 进入回放后的延迟启动定时器（v2.0.11 改为动态等待场景就绪）。
   * 根因：室内等大场景 GLB 异步加载，实测线上最慢约 1.5s；旧的固定 delay
   * （1000~1500ms，end.ts 甚至只有 1000ms）不够，开球动画与场景挂载挤在一起
   * → 真机视觉卡顿。现在先定格首帧，轮询等录制场景布景真正挂载完成再 resume；
   * 缓存命中（场景已就绪）时只留极短缓冲，冷启动慢场景自动多等，并有兜底超时。
   */
  private delayTimer: ReturnType<typeof setTimeout> | undefined
  /** 场景就绪轮询间隔句柄（与 delayTimer 一并清理）。 */
  private sceneReadyPoll: ReturnType<typeof setInterval> | undefined
  /** v2.3.10：点击片段后的起播延时（先定位到该杆首帧停顿一下，再开始播放）。 */
  private static readonly CLIP_START_DELAY_MS = 320
  private clipStartTimer: ReturnType<typeof setTimeout> | undefined
  private cancelClipStart() {
    if (this.clipStartTimer !== undefined) {
      clearTimeout(this.clipStartTimer)
      this.clipStartTimer = undefined
    }
  }
  /** 取消延迟启动（用户一旦主动操作就把播放权交还给用户）。 */
  private cancelDelay() {
    if (this.delayTimer !== undefined) {
      clearTimeout(this.delayTimer)
      this.delayTimer = undefined
    }
    if (this.sceneReadyPoll !== undefined) {
      clearInterval(this.sceneReadyPoll)
      this.sceneReadyPoll = undefined
    }
    this.cancelClipStart()
  }
  /** v1.12.0：本局是否为真实录像回放；false = 老格式（物理重演，球路不准）。 */
  private usedRecording = true
  private legacyNoticeEl: HTMLElement | null = null

  // ---- DOM 引用 ----
  private seekEl: HTMLInputElement | null = null
  private snapsEl: HTMLElement | null = null
  private pauseBtn: HTMLButtonElement | null = null
  private speedBtn: HTMLButtonElement | null = null
  private topBtn: HTMLButtonElement | null = null
  private exitBtn: HTMLButtonElement | null = null

  // ---- v2.0.35 左侧击球片段播放列表 ----
  private playlistEl: HTMLElement | null = null
  private clipListEl: HTMLElement | null = null
  private clipTabsEl: HTMLElement | null = null
  private selectBarEl: HTMLElement | null = null
  private selectCountEl: HTMLElement | null = null
  private clipExportBtn: HTMLButtonElement | null = null
  private clipCancelBtn: HTMLButtonElement | null = null
  private clipClearMarksBtn: HTMLButtonElement | null = null
  /** v2.1.2：片段标记（全局持久化，key 为时间线签名，value 为杆下标集合）。 */
  private clipMarked = new Set<number>()
  private clipMarkStoreKey: string | null = null
  private playlistToggleBtn: HTMLButtonElement | null = null
  /** 当前页签：玩家 / 对手。 */
  private clipOwner: "player" | "ai" = "player"
  /** 是否处于多选导出模式（长按片段进入）。 */
  private clipSelecting = false
  /** 已选片段（全局杆下标，可跨玩家/对手页签）。 */
  private clipSelected = new Set<number>()
  /** 当前播放/定位到的片段下标（与进度条联动）。 */
  private clipActiveIndex = -1
  private clipToastEl: HTMLElement | null = null
  private clipToastTimer: ReturnType<typeof setTimeout> | undefined
  private clipLpTimer: ReturnType<typeof setTimeout> | undefined
  private clipLpIdx = -1
  private clipLpStartX = 0
  private clipLpStartY = 0
  private clipLpFired = false
  // v2.1.0：左侧列表迷你滑杆（默认细条；长按/拖动放大后快速滚动定位）
  private railEl: HTMLElement | null = null
  private railThumbEl: HTMLElement | null = null
  private railTagEl: HTMLElement | null = null
  private railActive = false
  private railDown = false
  private railFrac = 0
  private railThumbY = 0
  /** v2.1.12：当前滑块长度（px），随列表条目数变化 */
  private railThumbLen = 22
  private railStartY = 0
  private railStartFrac = 0
  private railPressTimer: ReturnType<typeof setTimeout> | undefined
  private railHideTimer: ReturnType<typeof setTimeout> | undefined
  private playlistOnResize = () => {
    this.positionPlaylist()
    this.positionPlaylistRail()
    this.syncPlaylistRail()
  }
  /** v2.1.3：监听比分栏尺寸变化（进球水串/文字换行会让卡片变高），实时下移列表避免重叠 */
  private scoreCardEl: HTMLElement | null = null
  private scoreCardRO: ResizeObserver | null = null

  private exitHandler = () => this.leaveReplay()
  private onPauseClick = () => {
    if (!this.player) return
    this.cancelDelay() // 用户主动操作，取消延迟自动播放
    const paused = this.player.togglePause()
    if (this.pauseBtn) {
      this.pauseBtn.textContent = paused ? "继续" : "暂停"
      this.pauseBtn.classList.toggle("paused", paused)
    }
  }
  private onSpeedClick = () => {
    if (this.player && this.speedBtn) {
      this.speedBtn.textContent = this.player.cycleSpeed()
    }
  }
  private onTopBtnClick = () => {
    const cam = this.container.view.camera
    const toTop = cam.mode !== cam.topView
    // 俯视用 topView；自由视角用 forceFreeView（不是 farView，避免 farView 吞手势）。
    if (toTop) cam.snapTopView()
    else cam.forceFreeView()
    if (this.topBtn) this.topBtn.textContent = toTop ? "全桌" : "俯视"
  }

  // ---- 进度条 seek ----
  private seeking = false
  /** v2.0.36：拖动进度条时吸附到的进球标记（用于高亮） */
  private snapHitFrame: number | null = null
  /**
   * v1.14.1：拖动前是否处于「用户主动暂停」。
   *
   * 用户反馈「拖动后需要继续播放，不要停止」：旧版 seekFraction 一律置
   * paused=true 且松手不停留逻辑不复位，于是一拖就定格，必须再点「继续」。
   * 现在的语义：
   *   - 拖动前在播 → 松手自动续播（边拖边看，符合直觉）；
   *   - 拖动前是用户按过「暂停」→ 松手保持定格（尊重用户意图）；
   *   - 拖到最末尾 → 停在结尾（不自动从头重播）。
   */
  private wasPausedBeforeSeek = false
  /** v1.15.4：正在拖动的指针 id（−1 = 没在拖）。 */
  private scrubPointerId = -1
  /**
   * v1.15.4：统一入口记录「拖动前是否在播」。
   *
   * 用户诉求：拖动前在播 → 松手必须继续播。原实现只在 `!seeking` 时采样，
   * 一旦上一次拖动的 pointerup 在 WebView 里丢失（seeking 卡在 true），
   * 后续拖动就再也不重新采样，会一直沿用很旧的 paused 值 —— 实机表现为
   * 「有时拖完莫名停住、有时按了暂停反而自己播起来」。
   * 现在每次真正开始一次新拖动都重新采样；只有「上一次的残留状态」才沿用旧值。
   */
  private beginSeek(pointerId: number) {
    if (!this.player) return
    this.cancelDelay() // 拖动优先级最高，取消延迟自动播放
    const stale = this.seeking && this.scrubPointerId !== pointerId
    if (!stale) this.wasPausedBeforeSeek = this.player.paused
    this.scrubPointerId = pointerId
    this.seeking = true
  }
  private onSeekStart = () => {
    if (!this.player) return
    if (!this.seeking) this.wasPausedBeforeSeek = this.player.paused
    this.seeking = true
  }

  private onSeekInput = () => {
    if (!this.player || !this.seekEl) return
    this.seeking = true
    const frac = Number(this.seekEl.value) / 1000
    this.player.seekFraction(frac)
    this.syncPauseBtn()
  }
  private onSeekEnd = () => {
    if (!this.seeking) return
    this.seeking = false
    this.setSnapHighlight(null)
    this.scrubPointerId = -1
    if (this.scrubMoved) this.lastScrubEndAt = Date.now()
    const player = this.player
    if (!player) return
    if (!this.wasPausedBeforeSeek && !player.finished) {
      player.resume()
    }
    this.syncPauseBtn()
  }
  /**
   * v1.14.1：进度条改用「外层容器接管指针」的拖拽实现。
   *
   * 病灶：用户反馈「进度条无法拖动」。原生 `<input type=range>` 的拖动在
   * 部分安卓 WebView / 内置浏览器里会被页面手势层截走（pointercancel），
   * 且轨道只有 4px、可点高度 18px，手指很难稳稳按到。真机表现就是
   * 「按下去不动 / 拖一半跳回去」。
   *
   * 现在：#replaySeek 只负责显示（CSS 里 pointer-events: none），
   * 由它外面那层 .replay-seek-wrap 接收 pointerdown/move/up，
   * 按 clientX 直接换算比例 seek —— 整条横栏、上下各扩 10px 都算热区，
   * 不依赖原生控件的内部实现。setPointerCapture 保证拖出边界也不丢事件。
   */
  private scrubWrap: HTMLElement | null = null
  /** v2.0.36：把拖动位置吸附到最近的进球标记（像素阈值内）。 */
  private snapToMarker(raw: number, width: number): number | null {
    const timeline = this.timeline
    if (!timeline || width <= 0) return null
    const total = timeline.totalFrames || 1
    const markers = timeline.allPotMarkers()
    if (!markers.length) return null
    let best: PotMarker | null = null
    let bestPx = Infinity
    for (const m of markers) {
      const px = Math.abs((m.globalFrame / total - raw) * width)
      if (px < bestPx) {
        bestPx = px
        best = m
      }
    }
    // 8px 以内吸附：标记缩到 7px 后，这个阈值既有磁吸感又不会黏住整条轨道
    return best && bestPx <= 8 ? best.globalFrame : null
  }

  private setSnapHighlight(frame: number | null) {
    if (this.snapHitFrame === frame) return
    this.snapHitFrame = frame
    if (!this.snapsEl) return
    this.snapsEl.querySelectorAll(".replay-snap").forEach((el) => {
      const on = frame != null && el.getAttribute("data-frame") === String(frame)
      el.classList.toggle("is-snap", on)
    })
  }

  private applyScrub(clientX: number) {
    if (!this.player || !this.scrubWrap) return
    const r = this.scrubWrap.getBoundingClientRect()
    if (r.width <= 0) return
    const raw = (clientX - r.left) / r.width
    // v1.15.4：贴边吸附。手指拖到最右时 clientX 往往差 1~2px 到边，算出来
    // 0.998 而不是 1 —— 回放会「差一点点没结束」，松手还继续播一段。
    // 视觉上已经贴到端点，语义就该是「到末尾」。
    let frac = raw > 0.995 ? 1 : raw < 0.005 ? 0 : Math.max(0, Math.min(1, raw))
    let snapped: number | null = null
    if (frac > 0 && frac < 1) {
      snapped = this.snapToMarker(frac, r.width)
      if (snapped != null) {
        frac = snapped / (this.timeline?.totalFrames || 1)
        frac = Math.max(0, Math.min(1, frac))
      }
    }
    this.setSnapHighlight(snapped)
    this.seekEl!.value = String(Math.round(frac * 1000))
    this.player.seekFraction(frac)
    this.syncPauseBtn()
  }
  /**
   * v1.18.9：本次按下是否发生了「明显拖动」（超过阈值）。
   * 修复真机「进度条无法拖动」：旧版 onScrubDown 遇到 .replay-snap 直接 return，
   * 而吸附点的 ::after 热区有 40×40px，多进球点时几乎铺满整条 40px 轨道 ——
   * 手指随便按在轨道上都命中吸附点，拖动就永远启动不了。
   * 现在吸附点不阻断拖动；吸附点跳转只在「纯点击（无位移）」时由 click 处理。
   */
  private scrubMoved = false
  private scrubStartX = 0
  private onScrubDown = (e: PointerEvent) => {
    if (!this.player) return
    this.scrubMoved = false
    this.scrubStartX = e.clientX
    this.beginSeek(e.pointerId)
    try {
      this.scrubWrap?.setPointerCapture?.(e.pointerId)
    } catch {
      /* 合成指针忽略 */
    }
    this.applyScrub(e.clientX)
    e.preventDefault()
  }
  private onScrubMove = (e: PointerEvent) => {
    if (!this.seeking) return
    // 多点触控：只跟发起拖动的那个指针，避免另一根手指把进度条拽走
    if (this.scrubPointerId !== -1 && e.pointerId !== this.scrubPointerId) return
    // 超过 8px 视为拖动；吸附点 click 据此判断是否该让位给拖动
    if (Math.abs(e.clientX - this.scrubStartX) > 8) this.scrubMoved = true
    this.applyScrub(e.clientX)
  }
  private onScrubUp = (e: PointerEvent) => {
    if (!this.seeking) return
    // 同上：只认发起拖动的指针，别被其它手指的抬起提前结束
    if (this.scrubPointerId !== -1 && e.pointerId !== this.scrubPointerId) return
    this.scrubPointerId = -1
    try {
      this.scrubWrap?.releasePointerCapture?.(e.pointerId)
    } catch {
      /* 已释放 */
    }
    this.onSeekEnd()
  }

  /** v1.18.9：最近一次拖动结束的时间戳，用于抑制拖动后吸附点的误点击跳转。 */
  private lastScrubEndAt = 0
  private seekSnapClick = (e: Event) => {
    // 拖动刚结束（300ms 内）时，浏览器常会补发一个 click；这不是用户要点吸附点
    if (Date.now() - this.lastScrubEndAt < 300) return
    const target = e.target as HTMLElement
    const frameAttr = target?.getAttribute?.("data-frame")
    if (frameAttr == null) return
    const frame = Number(frameAttr)
    if (Number.isFinite(frame) && this.player) {
      this.cancelDelay() // 用户主动跳转，取消延迟自动播放
      // v1.15.4：与进度条拖动统一语义 —— 点进球点前在播，跳过去后继续播；
      // 之前按过暂停则保持定格（尊重用户意图）。
      const wasPaused = this.player.paused
      this.player.seekFrame(frame)
      if (!wasPaused) this.player.resume()
      this.syncPauseBtn()
    }
  }

  // ---- 自由相机手势（复用旧实现，注视点锁球桌中心）----
  private freeCamBound = false
  private freeCamPointers = new Map<number, { x: number; y: number }>()
  private freeCamPinchDist = 0
  private onFreePointerDown = (e: PointerEvent) => {
    const cam = this.container.view.camera
    if (cam.mode !== cam.replayFreeView) cam.forceFreeView()
    this.freeCamPointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (this.freeCamPointers.size === 2) {
      const [a, b] = [...this.freeCamPointers.values()]
      this.freeCamPinchDist = Math.hypot(a.x - b.x, a.y - b.y)
    }
    try {
      ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
    } catch {
      /* 合成指针忽略 */
    }
  }
  private onFreePointerMove = (e: PointerEvent) => {
    const prev = this.freeCamPointers.get(e.pointerId)
    if (!prev) return
    const cam = this.container.view.camera
    const dx = e.clientX - prev.x
    const dy = e.clientY - prev.y
    this.freeCamPointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (this.freeCamPointers.size >= 2) {
      const [a, b] = [...this.freeCamPointers.values()]
      const d = Math.hypot(a.x - b.x, a.y - b.y)
      if (this.freeCamPinchDist > 0 && d > 0) cam.zoomFreeBy(this.freeCamPinchDist / d)
      this.freeCamPinchDist = d
      return
    }
    cam.orbitFreeBy(dx, dy)
  }
  private onFreePointerUp = (e: PointerEvent) => {
    this.freeCamPointers.delete(e.pointerId)
    if (this.freeCamPointers.size < 2) this.freeCamPinchDist = 0
  }
  private onFreeWheel = (e: WheelEvent) => {
    const cam = this.container.view.camera
    if (cam.mode !== cam.replayFreeView) cam.forceFreeView()
    e.preventDefault()
    cam.zoomFreeBy(e.deltaY > 0 ? 1.08 : 1 / 1.08)
  }

  constructor(container: Container, init: number[], shots: any[], _retry = false, delay = 1500, diagram?: any) {
    super(container)
    this.init = init
    this.diagram = diagram
    this.shots = Array.isArray(shots) ? [...shots] : []
    this.firstShot = this.shots[0]
    this.delay = diagram ? 0 : delay

    // 1) 进入回放态：相机、底部栏、时间轴
    container.view.camera.setReplayMode(true)
    document.body.classList.add("replay-mode")
    container.timeScale = 1
    container.table.time = 0
    container.table.showTraces(true)
    // v1.18.19：清掉上一局残留在集球盘里的代理球（回放查表渲染，球位与上一局无关）
    container.ballReturn.resetReplay()

    // 2) 构建整局帧数据：优先用 v1.11.0 真实录像，零物理重演。
    //    startReplay 已把 state.recordedShots 放入 container 中转字段。
    const recorded = container.pendingRecordedShots
    container.pendingRecordedShots = undefined
    try {
      const built = buildTimeline(
        this.init,
        this.shots,
        () => container.rules.table(),
        container.step,
        undefined, // 录制设置由 BreakEvent 侧注入，见 applyRecordedSettings
        recorded
      )
      this.timeline = built.timeline
      this.usedRecording = built.usedRecording
      if (built.warnings.length) {
        console.warn("[replay-2.0] precompute warnings:", built.warnings.slice(0, 5))
      }
    } catch (e) {
      console.error("[replay-2.0] buildTimeline failed:", e)
      this.timeline = null
    }

    // 3) 轨迹层 + 播放器
    this.traceLayer = new ReplayTraceLayer(container.table, container.view.scene)
    if (this.timeline) {
      // v2.0.17：先进入回放时钟态（停掉 wall-clock）。必须在构造 FramePlayer
      // 之前 —— 构造内部会渲染首帧并回调时钟，此时 timerFrozen 已为真才生效。
      // 时钟值由每帧回调按播放进度写入，不再定格在总时长。
      container.hud.freezeTimerAt(0)
      this.player = new FramePlayer(this.timeline, {
        table: container.table,
        view: container.view,
        updateScoreHud: (p1, p2, b, active) =>
          container.updateScoreHud(p1, p2, b, active),
        updateReplayPocketedBalls: (p1Balls, p2Balls) =>
          container.hud.renderReplayPocketedBalls(p1Balls, p2Balls),
        // v2.0.17：回放时钟随进度条变化（当前帧对应的对局时间）。
        updateReplayClock: (seconds) => container.hud.setReplayClock(seconds),
        // v1.18.19：回放里的落袋回球动画（金色通道 → 集球盘）
        ballReturn: container.ballReturn,
        // v2.0.11：回放逐帧音效（击球/碰撞/撞库/落袋），与实时对局同源。
        playSfx: (t, s, x, y) => container.sound.playSfxEvent(t, s, x, y),
      }, this.traceLayer)

      // 4) 查表驱动旁路：每帧推进光标并查表渲染，跳过物理。
      container.replayFrameDriver = (dtSec: number) => this.player?.tick(dtSec)
    }

    // 5) 还原录制时的场景/球杆/球桌外观（需求5）
    const saved = container.pendingReplaySettings
    container.pendingReplaySettings = undefined
    this.settingsRestore = new ReplaySettingsRestore({
      applyScene: (id) => container.view.applyScene(id),
      applySkin: (id) => container.view.applySkin(id),
      applyCueTheme: (id) => container.view.applyCueTheme(id),
      applyTableSkin: (id) => container.view.applyTableSkin(id),
    })
    this.settingsRestore.apply(saved)

    // 6) 默认自由视角（图解/开伦仍俯视）
    const keepTop = this.diagram || container.rules.rulename === "threecushion"
    if (keepTop) container.view.camera.forceMode(container.view.camera.topView)
    else {
      // v1.20.3：每次进回放都复位机位，避免上一局的拉近/角度残留
      container.view.camera.resetReplayFreeCam()
      container.view.camera.forceFreeView()
    }
  }

  override onFirst() {
    this.container.table.cue.aimInputs.setDisabled(true)
    try {
      this.container.table.cue.setVisualBoost(0.006, CUE_THICK)
    } catch {
      /* 纯视觉 */
    }
    const shareButton = this.container.menu.share
    if (shareButton) {
      shareButton.onclick = () => {
        shorten(globalThis.location.href, (url: any) => {
          const response = share(url)
          this.container.eventQueue.push(new ChatEvent(null, response))
        })
      }
    }
    this.setupReplaySeek()
    this.setupReplayPlaylist()
    this.setupReplayFreeCam()
    document.body.classList.add("replay-mode")

    // v2.0.11：先定格首帧，动态等待录制场景布景挂载完成后再开球。
    // 旧版固定 delay 不感知 GLB 加载，室内等大场景实测约 1.5s 才就绪，
    // 开球动画与场景挂载挤在同一帧 → 真机卡顿。现在：
    //   - 场景已就绪（缓存命中 / 老录像无 settings）→ 极短缓冲即开球；
    //   - 冷启动慢场景 → 轮询等到 ready 再开球；
    //   - 兜底超时 → 最多等 maxWait，避免异常时永不播放。
    if (this.player && !this.usedRecordingLegacy()) {
      this.player.paused = true
      if (this.pauseBtn) {
        this.pauseBtn.textContent = "继续"
        this.pauseBtn.classList.add("paused")
      }
      const sceneId = Settings.get().scene
      const started = Date.now()
      // 最小缓冲：给「进入回放」的入场 UI（面板隐藏、相机复位）留出稳定时间。
      // v2.0.13：用户反馈开球仍偏早，250→650ms，让入场动画/相机复位彻底稳定后再开球。
      const minLead = Math.min(this.delay, 650)
      // 兜底：网络极慢或 GLB 加载异常时，最多等 delay + 5s 强制开球。
      const maxWait = Math.max(this.delay, 6000)

      const startPlayback = () => {
        this.cancelDelay()
        // 若期间被用户暂停/拖动接管，则不再强行自动播放
        if (this.player && this.player.paused && !this.seeking) {
          this.player.resume()
          this.syncPauseBtn()
        }
      }

      const check = () => {
        const elapsed = Date.now() - started
        const ready = isSceneEnvironmentReady(sceneId)
        if ((ready && elapsed >= minLead) || elapsed >= maxWait) {
          startPlayback()
        }
      }

      // 场景就绪可能是同步发生（缓存命中），先查一次；否则轮询。
      check()
      if (this.sceneReadyPoll === undefined && this.delayTimer === undefined && this.player?.paused) {
        this.sceneReadyPoll = setInterval(check, 60)
      }
    }
  }

  /** 老格式回放（物理重演）首帧本就要等物理，无需再延迟启动。 */
  private usedRecordingLegacy(): boolean {
    return !this.usedRecording
  }

  private syncPauseBtn() {
    if (this.pauseBtn && this.player) {
      const paused = this.player.paused
      this.pauseBtn.textContent = paused ? "继续" : "暂停"
      this.pauseBtn.classList.toggle("paused", paused)
    }
  }

  /** 渲染进球标记到进度条（分色 + 可点击跳转）。 */
  private renderSnaps() {
    if (!this.snapsEl || !this.timeline) return
    const markers: PotMarker[] = this.timeline.allPotMarkers()
    const total = this.timeline.totalFrames || 1
    const sig = markers.map((m) => `${m.globalFrame}:${m.owner}`).join("|")
    if (sig === this.lastSnapSig) return
    this.lastSnapSig = sig
    this.snapsEl.replaceChildren()
    for (const m of markers) {
      const span = document.createElement("span")
      span.className = `replay-snap ${m.owner === "ai" ? "snap-ai" : "snap-player"}`
      span.style.left = `${(m.globalFrame / total) * 100}%`
      span.setAttribute("data-frame", String(m.globalFrame))
      this.snapsEl.appendChild(span)
    }
  }
  private lastSnapSig = ""

  /** 每帧刷新进度条 UI（由 container.replayFrameHook 回调）。 */
  private tickSeekUI() {
    if (!this.player) return
    if (this.seekEl && !this.seeking) {
      this.seekEl.value = String(Math.round(this.player.fraction * 1000))
    }
    // 播放结束时禁用暂停按钮（无内容可续播）
    if (this.pauseBtn) {
      if (this.player.finished) {
        this.pauseBtn.disabled = true
      } else if (this.pauseBtn.disabled) {
        this.pauseBtn.disabled = false
      }
      // v2.0.35：片段播完自动暂停时同步按钮文案/态（此前只在手动点击时刷新）
      if (!this.pauseBtn.disabled) {
        const paused = this.player.paused
        const label = paused ? "继续" : "暂停"
        if (this.pauseBtn.textContent !== label) this.pauseBtn.textContent = label
        this.pauseBtn.classList.toggle("paused", paused)
      }
    }
    // v2.0.35：进度条当前位置 → 左侧片段列表高亮联动
    this.syncActiveClip()
  }

  /**
   * v1.12.0：老格式回放的诚实提示。
   *
   * 老版本（v1.11.0 之前）保存的回放没有逐帧真实球位，只能用独立 Table 重演物理，
   * 而重演与真实对局不一致（实测同局真实进 9 球、重演只落袋 4 球）——表现为
   * "乱打"、球位/轨迹错、比分栏没有彩球。这是老回放数据缺字段所致，不是回放
   * 系统本身的 bug，且技术上都无法从旧数据还原真实轨迹。这里明确告知用户，
   * 并给出唯一可行的解决办法：用当前版本重新对局并保存回放。
   */
  private showLegacyReplayNotice() {
    if (this.usedRecording) return
    // 幂等：已存在则只显示
    if (this.legacyNoticeEl) {
      this.legacyNoticeEl.hidden = false
      return
    }
    const el = document.createElement("div")
    el.id = "replayLegacyNotice"
    el.className = "replay-legacy-notice"
    el.setAttribute("role", "status")
    el.innerHTML =
      '<div class="rln-title">⚠ 旧版本回放 · 球路仅供大致参考</div>' +
      '<div class="rln-body">这条回放由旧版本保存，<b>不含逐帧真实球位</b>，' +
      '只能用物理模拟重建，因此球位、轨迹、比分彩球可能与真实对局不符（看起来像"乱打"）。' +
      '这是旧回放数据缺少录像信息导致的，并非回放功能故障，旧数据也无法还原真实轨迹。' +
      '<b>用当前版本重新打一局并保存回放</b>，即可获得逐帧准确、可随意拖动的回放。</div>'
    document.body.appendChild(el)
    this.legacyNoticeEl = el
  }

  private setupReplaySeek() {
    const bar = document.getElementById("replaySeekBar")
    this.seekEl = document.getElementById("replaySeek") as HTMLInputElement | null
    this.snapsEl = document.getElementById("replaySeekSnaps")
    if (bar) bar.removeAttribute("hidden")
    const panel = document.getElementById("panel")
    if (panel) panel.style.setProperty("display", "none", "important")
    const menu = document.getElementById("menu")
    if (menu) menu.style.setProperty("display", "none", "important")

    // v1.12.0：老格式回放（物理重演）给出诚实提示。
    this.showLegacyReplayNotice()
    // 进球点标记
    this.renderSnaps()
    // 标记点击跳转（事件委托）
    if (this.snapsEl) this.snapsEl.addEventListener("click", this.seekSnapClick)

    const pause = document.getElementById("replayPauseBtn") as HTMLButtonElement | null
    this.pauseBtn = pause
    if (pause) {
      pause.disabled = false
      pause.textContent = "暂停"
      pause.classList.remove("paused")
      pause.addEventListener("click", this.onPauseClick)
    }
    const speed = document.getElementById("replaySpeedBtn") as HTMLButtonElement | null
    this.speedBtn = speed
    if (speed) {
      speed.textContent = this.player?.speedLabel ?? "1x"
      speed.addEventListener("click", this.onSpeedClick)
    }
    const topBtn = document.getElementById("replayTopBtn") as HTMLButtonElement | null
    this.topBtn = topBtn
    if (topBtn) {
      topBtn.textContent =
        this.container.view.camera.mode === this.container.view.camera.topView
          ? "全桌"
          : "俯视"
      topBtn.addEventListener("click", this.onTopBtnClick)
    }
    const exit = document.getElementById("replayExitBtn") as HTMLButtonElement | null
    this.exitBtn = exit
    if (exit) {
      exit.removeAttribute("hidden")
      exit.addEventListener("click", this.exitHandler)
    }

    if (this.seekEl) {
      this.seekEl.addEventListener("pointerdown", this.onSeekStart)
      this.seekEl.addEventListener("pointerup", this.onSeekEnd)
      this.seekEl.addEventListener("input", this.onSeekInput)
      this.seekEl.addEventListener("change", this.onSeekEnd)
      this.seekEl.addEventListener("pointercancel", this.onSeekEnd)
      this.seekEl.addEventListener("lostpointercapture", this.onSeekEnd)
      this.seekEl.addEventListener("touchstart", this.onSeekStart, { passive: true })
      this.seekEl.addEventListener("touchend", this.onSeekEnd)
      this.seekEl.addEventListener("touchcancel", this.onSeekEnd)
      // v1.14.1：外层容器接管拖拽（原生 input 已置 pointer-events:none）
      const wrap = this.seekEl.closest(".replay-seek-wrap") as HTMLElement | null
      this.scrubWrap = wrap
      if (wrap) {
        wrap.addEventListener("pointerdown", this.onScrubDown)
        wrap.addEventListener("pointermove", this.onScrubMove)
        wrap.addEventListener("pointerup", this.onScrubUp)
        wrap.addEventListener("pointercancel", this.onScrubUp)
        wrap.addEventListener("lostpointercapture", this.onScrubUp)
      }
    }

    // 每帧 UI 回调
    this.container.replayFrameHook = () => this.tickSeekUI()
  }

  /* ======================================================================
     v2.0.35：左侧击球片段播放列表
     - 每杆独立成片段；顶部页签切换玩家/对手；
     - 点击片段：从击球播到所有球停止（FramePlayer.playClip，播完自动停）；
     - 进度条拖动/播放位置 → 当前片段高亮联动；
     - 长按片段进入多选，可跨页签勾选后导出 JSON（面向 AI 行为分析）。
     ====================================================================== */
  private currentPlayers(): { player1: string; player2: string } {
    try {
      const s = Session.getInstance()
      return {
        player1: s.playername || "玩家",
        player2: s.opponentName || "对手",
      }
    } catch {
      return { player1: "玩家", player2: "对手" }
    }
  }

  private syncClipTabs() {
    if (!this.clipTabsEl) return
    this.clipTabsEl.querySelectorAll(".rp-tab").forEach((el) => {
      const owner = el.getAttribute("data-owner") === "ai" ? "ai" : "player"
      const on = owner === this.clipOwner
      el.classList.toggle("is-active", on)
      el.setAttribute("aria-selected", on ? "true" : "false")
    })
  }

  private updateClipSelectUI() {
    if (this.selectBarEl) this.selectBarEl.hidden = !this.clipSelecting
    if (this.selectCountEl) {
      this.selectCountEl.textContent = `已选 ${this.clipSelected.size}`
    }
    if (this.clipExportBtn) {
      this.clipExportBtn.disabled = this.clipSelected.size === 0
    }
    if (this.clipClearMarksBtn) {
      this.clipClearMarksBtn.disabled = this.clipMarked.size === 0
    }
    const hint = document.getElementById("rpHint")
    if (hint) hint.style.visibility = this.clipSelecting ? "hidden" : "visible"
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => {
        this.positionPlaylistRail()
        this.syncPlaylistRail()
      })
    }
  }

  private syncClipItemClasses() {
    const listEl = this.clipListEl
    if (!listEl) return
    listEl.querySelectorAll(".rp-clip").forEach((el) => {
      const idx = Number(el.getAttribute("data-idx"))
      // 多选状态下不再显示「正在播放」高亮，避免与已选中的卡片混淆
      el.classList.toggle(
        "is-active",
        idx === this.clipActiveIndex && !this.clipSelecting
      )
      el.classList.toggle("is-selected", this.clipSelected.has(idx))
      el.classList.toggle("is-marked", this.clipMarked.has(idx))
    })
    listEl.querySelectorAll(".rp-mark").forEach((el) => {
      const idx = Number(el.getAttribute("data-mark-idx"))
      const on = this.clipMarked.has(idx)
      el.classList.toggle("is-on", on)
      el.setAttribute("aria-pressed", on ? "true" : "false")
      el.setAttribute("aria-label", on ? "取消标记" : "标记片段")
    })
  }

  /* ---------------- v2.1.2：片段标记（全局可标记、轻量、不干扰多选） ---------------- */
  private computeClipMarkKey(): string {
    const tl = this.timeline
    if (!tl) return "empty"
    let rule = "game"
    try {
      rule = this.container.rules?.rulename || "game"
    } catch {
      /* 忽略 */
    }
    let sig = ""
    for (const shot of tl.shots) {
      sig += `${shot.owner === "ai" ? "a" : "p"}${shot.frameCount},`
    }
    let h = 5381
    for (let i = 0; i < sig.length; i++) {
      h = ((h << 5) + h + sig.charCodeAt(i)) >>> 0
    }
    return `${rule}:${tl.shots.length}:${tl.totalFrames}:${h.toString(36)}`
  }

  private loadClipMarks(key: string | null): number[] {
    if (!key) return []
    try {
      const raw = localStorage.getItem(Replay.MARK_STORE_KEY)
      if (!raw) return []
      const map = JSON.parse(raw) as Record<string, unknown>
      const arr = map?.[key]
      if (!Array.isArray(arr)) return []
      return arr.filter((n) => Number.isFinite(n)).map((n) => Number(n))
    } catch {
      return []
    }
  }

  private saveClipMarks() {
    const key = this.clipMarkStoreKey
    if (!key) return
    try {
      const raw = localStorage.getItem(Replay.MARK_STORE_KEY)
      const map: Record<string, number[]> = {}
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, unknown>
        if (parsed && typeof parsed === "object") {
          for (const k of Object.keys(parsed)) {
            const v = parsed[k]
            if (Array.isArray(v)) {
              map[k] = v.filter((n) => Number.isFinite(n)).map((n) => Number(n))
            }
          }
        }
      }
      if (this.clipMarked.size) {
        map[key] = [...this.clipMarked].sort((a, b) => a - b)
      } else {
        delete map[key]
      }
      localStorage.setItem(Replay.MARK_STORE_KEY, JSON.stringify(map))
    } catch {
      /* localStorage 不可用时仅本次会话生效 */
    }
  }

  private toggleClipMark(idx: number) {
    if (!Number.isFinite(idx)) return
    if (this.clipMarked.has(idx)) this.clipMarked.delete(idx)
    else this.clipMarked.add(idx)
    this.saveClipMarks()
    this.syncClipItemClasses()
    this.updateClipSelectUI()
  }

  private onClipClearMarksClick = () => {
    if (!this.clipMarked.size) return
    const n = this.clipMarked.size
    this.clipMarked.clear()
    this.saveClipMarks()
    this.syncClipItemClasses()
    this.updateClipSelectUI()
    this.showClipToast(`已清除 ${n} 个标记`, 1200)
  }

  private syncActiveClip() {
    if (!this.timeline || !this.player) return
    const frame = this.player.currentFrame
    const loc = this.timeline.locate(frame)
    const idx = loc ? this.timeline.shots.indexOf(loc.shot) : -1
    if (idx !== this.clipActiveIndex) {
      this.clipActiveIndex = idx
      this.syncClipItemClasses()
    }
  }

  private renderClipList() {
    const listEl = this.clipListEl
    if (!listEl) return
    listEl.replaceChildren()
    const timeline = this.timeline
    if (!timeline) return
    const pairs: Array<{ idx: number; shot: ReplayTimeline["shots"][number] }> = []
    timeline.shots.forEach((shot, idx) => {
      if (shot.owner === this.clipOwner) pairs.push({ idx, shot })
    })
    if (!pairs.length) {
      const empty = document.createElement("div")
      empty.className = "rp-empty"
      empty.textContent =
        this.clipOwner === "ai" ? "对手暂无击球片段" : "玩家暂无击球片段"
      listEl.appendChild(empty)
      this.refreshPlaylistRail()
      return
    }
    for (const { idx, shot } of pairs) {
      const item = document.createElement("div")
      item.className = "rp-item"

      const btn = document.createElement("button")
      btn.type = "button"
      btn.className = `rp-clip is-${shot.owner}`
      btn.setAttribute("data-idx", String(idx))
      if (idx === this.clipActiveIndex) btn.classList.add("is-active")
      if (this.clipSelected.has(idx)) btn.classList.add("is-selected")
      if (this.clipMarked.has(idx)) btn.classList.add("is-marked")

      const no = document.createElement("span")
      no.className = "rp-clip-no"
      no.textContent = `#${idx + 1}`

      const main = document.createElement("span")
      main.className = "rp-clip-main"
      const title = document.createElement("span")
      title.className = "rp-clip-title"
      title.textContent = `第 ${idx + 1} 杆`
      const meta = document.createElement("span")
      meta.className = "rp-clip-meta"
      const pots = shot.potFrames?.length ?? 0
      const dur = Math.max(0, (shot.durationMs || 0) / 1000)
      meta.textContent = `${pots > 0 ? `进${pots}球 · ` : ""}${dur.toFixed(1)}s`
      main.appendChild(title)
      main.appendChild(meta)

      btn.appendChild(no)
      btn.appendChild(main)

      const mark = document.createElement("button")
      mark.type = "button"
      mark.className = "rp-mark"
      if (this.clipMarked.has(idx)) {
        mark.classList.add("is-on")
        mark.setAttribute("aria-pressed", "true")
        mark.setAttribute("aria-label", "取消标记")
      } else {
        mark.setAttribute("aria-pressed", "false")
        mark.setAttribute("aria-label", "标记片段")
      }
      mark.setAttribute("data-mark-idx", String(idx))
      mark.innerHTML =
        '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4.2L5 21V4a1 1 0 0 1 1-1z"/></svg>'

      item.appendChild(btn)
      item.appendChild(mark)
      listEl.appendChild(item)
    }
    this.refreshPlaylistRail()
  }

  /* ---------------- v2.1.0：左侧列表迷你滑杆 ---------------- */
  private refreshPlaylistRail() {
    const run = () => {
      this.positionPlaylistRail()
      this.syncPlaylistRail()
    }
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(run)
    else setTimeout(run, 0)
  }

  private positionPlaylistRail() {
    const rail = this.railEl
    const pl = this.playlistEl
    const list = this.clipListEl
    if (!rail || !pl || !list) return
    const pr = pl.getBoundingClientRect()
    const lr = list.getBoundingClientRect()
    if (lr.height <= 0) {
      rail.style.display = "none"
      return
    }
    rail.style.display = ""
    const top = Math.max(0, lr.top - pr.top)
    rail.style.top = `${Math.round(top)}px`
    rail.style.height = `${Math.round(lr.height)}px`
  }

  private updateRailTag(frac: number) {
    const tag = this.railTagEl
    const list = this.clipListEl
    if (!tag || !list) return
    const clips = list.querySelectorAll(".rp-clip")
    const n = clips.length
    if (!n) {
      tag.hidden = true
      return
    }
    const idx = Math.min(n - 1, Math.max(0, Math.round(frac * (n - 1))))
    const el = clips[idx] as HTMLElement
    const raw = el.getAttribute("data-idx")
    tag.textContent =
      raw != null && Number.isFinite(Number(raw))
        ? `第 ${Number(raw) + 1} 杆`
        : `${idx + 1}/${n}`
    tag.hidden = !this.railActive
    const rail = this.railEl
    const thumb = this.railThumbEl
    if (rail && thumb) {
      const h = rail.clientHeight
      const maxTop = Math.max(0, h - this.railThumbLen)
      const y = Math.max(0, Math.min(maxTop, this.railThumbY))
      tag.style.top = `${Math.round(y + this.railThumbLen / 2)}px`
    }
  }

  private syncPlaylistRail() {
    const rail = this.railEl
    const thumb = this.railThumbEl
    const list = this.clipListEl
    if (!rail || !thumb || !list) return
    const max = list.scrollHeight - list.clientHeight
    if (max <= 0) {
      // 内容不足一屏：隐藏滑杆
      rail.style.opacity = "0"
      rail.style.pointerEvents = "none"
      this.railFrac = 0
      return
    }
    rail.style.opacity = ""
    rail.style.pointerEvents = ""
    const frac = this.railActive
      ? this.railFrac
      : Math.max(0, Math.min(1, list.scrollTop / max))
    this.railFrac = frac
    const h = rail.clientHeight
    // v2.1.12：滑块长度按「可见区域 / 全部内容」比例计算 —— 片段越多滑块越短。
    // 保留最小可抓长度，避免几十条时细到长按/拖动都点不中；放大态再额外加长。
    const ratio = Math.max(0.04, Math.min(1, list.clientHeight / Math.max(1, list.scrollHeight)))
    const minLen = this.railActive ? 28 : 12
    const len = Math.min(h, Math.max(minLen, Math.round(h * ratio)))
    const dragLen = Math.min(h, Math.max(28, len + 16))
    this.railThumbLen = this.railActive ? dragLen : len
    thumb.style.height = `${this.railThumbLen}px`
    const th = this.railThumbLen
    const maxTop = Math.max(0, h - th)
    this.railThumbY = Math.round(frac * maxTop)
    thumb.style.transform = `translateY(${this.railThumbY}px)`
    this.updateRailTag(frac)
  }

  private cancelRailPress() {
    if (this.railPressTimer !== undefined) {
      clearTimeout(this.railPressTimer)
      this.railPressTimer = undefined
    }
  }

  private beginRailDrag() {
    this.railActive = true
    this.playlistEl?.classList.add("is-rail-drag")
    if (this.railHideTimer !== undefined) {
      clearTimeout(this.railHideTimer)
      this.railHideTimer = undefined
    }
    if (this.railTagEl) this.railTagEl.hidden = false
    this.syncPlaylistRail()
    this.updateRailTag(this.railFrac)
  }

  private onRailPointerDown = (e: PointerEvent) => {
    const list = this.clipListEl
    const rail = this.railEl
    if (!list || !rail) return
    if (list.scrollHeight - list.clientHeight <= 0) return
    this.railDown = true
    this.railStartY = e.clientY
    this.railStartFrac = this.railFrac
    try {
      if (rail.setPointerCapture) rail.setPointerCapture(e.pointerId)
    } catch {
      /* 忽略 */
    }
    this.cancelRailPress()
    this.railPressTimer = setTimeout(() => {
      this.railPressTimer = undefined
      if (!this.railActive) this.beginRailDrag()
    }, 220)
    if (e.cancelable) e.preventDefault()
    e.stopPropagation()
  }

  private onRailPointerMove = (e: PointerEvent) => {
    const rail = this.railEl
    const list = this.clipListEl
    if (!rail || !list || !this.railDown) return
    if (!this.railActive) {
      if (Math.abs(e.clientY - this.railStartY) > 5) {
        this.cancelRailPress()
        this.beginRailDrag()
      } else {
        return
      }
    }
    if (e.cancelable) e.preventDefault()
    const h = rail.clientHeight || 1
    const max = list.scrollHeight - list.clientHeight
    // v2.1.12：按可滚动的轨道长度（减去滑块自身长度）换算，和可变滑块匹配
    const track = Math.max(1, h - this.railThumbLen)
    const frac = Math.max(
      0,
      Math.min(1, this.railStartFrac + (e.clientY - this.railStartY) / track)
    )
    this.railFrac = frac
    list.scrollTop = frac * max
    this.syncPlaylistRail()
  }

  private onRailPointerUp = (e: PointerEvent) => {
    this.railDown = false
    this.cancelRailPress()
    const rail = this.railEl
    if (rail && rail.releasePointerCapture) {
      try {
        rail.releasePointerCapture(e.pointerId)
      } catch {
        /* 忽略 */
      }
    }
    if (!this.railActive) return
    this.railActive = false
    this.playlistEl?.classList.remove("is-rail-drag")
    if (this.railTagEl) this.railTagEl.hidden = true
    this.syncPlaylistRail()
  }

  private onClipListScroll = () => {
    this.cancelClipLongPress()
    this.syncPlaylistRail()
  }

  private playClipAt(idx: number) {
    const timeline = this.timeline
    const shot = timeline?.shots[idx]
    if (!shot || !this.player) return
    this.cancelDelay()
    // v2.5.3：seekFrame 会把 paused 置 true，所以必须在 seek 之前记下原始暂停状态。
    // 原本就处于暂停时，点击片段只定位到该杆首帧并定格，不自动起播；
    // 原本正在播放时才沿用 v2.3.10 的「定格 320ms 后播放该片段」。
    const wasPaused = this.player.paused
    // v2.3.10：点击片段后不要立刻起播（原实现同一事件里直接 playClip，画面
    // 瞬间跳走并开始运动，太快看不清）。先定位定格在该杆首帧，停顿片刻后
    // 再开始播放；期间再次点击其它片段会取消上一次定时器并重新计时。
    this.clipActiveIndex = idx
    this.syncClipItemClasses()
    this.player.seekFrame(shot.startFrame)
    this.syncPauseBtn()
    if (wasPaused) return
    this.clipStartTimer = setTimeout(() => {
      this.clipStartTimer = undefined
      const tl = this.timeline
      const target = tl?.shots[idx]
      if (!target || !this.player) return
      this.player.playClip(
        target.startFrame,
        target.startFrame + target.frameCount
      )
      this.syncPauseBtn()
      this.clipActiveIndex = idx
      this.syncClipItemClasses()
    }, Replay.CLIP_START_DELAY_MS)
  }

  private enterClipSelect(idx: number) {
    this.clipSelecting = true
    // v2.1.4：长按进入多选时，只选中本次长按的这一项；此前点选播放留下的
    // active 高亮（与多选同色）也一并从视觉上清掉，避免「第一项仍被选中」。
    this.clipSelected.clear()
    this.clipSelected.add(idx)
    // v2.1.2：仅同步样式，不重建列表（重建会让长按松手后的 click 落空，
    // clipLpFired 残留吞掉进入多选后的第一次点击，也会重置滚动位置）。
    this.syncClipItemClasses()
    this.updateClipSelectUI()
  }

  private toggleClipSelect(idx: number) {
    if (this.clipSelected.has(idx)) this.clipSelected.delete(idx)
    else this.clipSelected.add(idx)
    this.syncClipItemClasses()
    this.updateClipSelectUI()
  }

  private onClipTabClick = (e: Event) => {
    const btn = (e.target as HTMLElement)?.closest?.(".rp-tab") as HTMLElement | null
    if (!btn) return
    const owner = btn.getAttribute("data-owner") === "ai" ? "ai" : "player"
    if (owner === this.clipOwner) return
    this.clipOwner = owner
    this.syncClipTabs()
    this.renderClipList()
  }

  private onClipToggleClick = () => {
    const el = this.playlistEl
    if (!el) return
    const collapsed = el.classList.toggle("is-collapsed")
    if (this.playlistToggleBtn) {
      this.playlistToggleBtn.textContent = collapsed ? "›" : "‹"
      this.playlistToggleBtn.setAttribute(
        "aria-label",
        collapsed ? "展开片段列表" : "收起片段列表"
      )
    }
  }

  private cancelClipLongPress = () => {
    if (this.clipLpTimer !== undefined) {
      clearTimeout(this.clipLpTimer)
      this.clipLpTimer = undefined
    }
    this.clipLpIdx = -1
  }

  private onClipListPointerDown = (e: PointerEvent) => {
    if (this.clipSelecting) return
    if ((e.target as HTMLElement)?.closest?.(".rp-mark")) return
    const item = (e.target as HTMLElement)?.closest?.(".rp-clip") as HTMLElement | null
    if (!item) return
    const idx = Number(item.getAttribute("data-idx"))
    if (!Number.isFinite(idx)) return
    this.clipLpFired = false
    this.clipLpIdx = idx
    this.clipLpStartX = e.clientX
    this.clipLpStartY = e.clientY
    if (this.clipLpTimer !== undefined) clearTimeout(this.clipLpTimer)
    this.clipLpTimer = setTimeout(() => {
      this.clipLpTimer = undefined
      const target = this.clipLpIdx
      this.clipLpIdx = -1
      if (target < 0) return
      this.clipLpFired = true
      this.enterClipSelect(target)
    }, 480)
  }

  private onClipListPointerMove = (e: PointerEvent) => {
    if (this.clipLpTimer === undefined) return
    if (
      Math.hypot(e.clientX - this.clipLpStartX, e.clientY - this.clipLpStartY) > 10
    ) {
      this.cancelClipLongPress()
    }
  }

  private onClipListPointerUp = () => {
    if (this.clipLpTimer !== undefined) this.cancelClipLongPress()
    if (this.clipLpFired) {
      // 长按触发多选后，松手时的合成 click 由 clipLpFired 吞掉；再兜底清一次，
      // 避免极端情况下 click 未到达导致后续第一次点击失效。
      setTimeout(() => {
        this.clipLpFired = false
      }, 120)
    }
  }

  private onClipListClick = (e: Event) => {
    const mark = (e.target as HTMLElement)?.closest?.(".rp-mark") as HTMLElement | null
    if (mark) {
      const midx = Number(mark.getAttribute("data-mark-idx"))
      if (Number.isFinite(midx)) this.toggleClipMark(midx)
      return
    }
    const item = (e.target as HTMLElement)?.closest?.(".rp-clip") as HTMLElement | null
    if (!item) return
    if (this.clipLpFired) {
      this.clipLpFired = false
      return
    }
    const idx = Number(item.getAttribute("data-idx"))
    if (!Number.isFinite(idx)) return
    if (this.clipSelecting) this.toggleClipSelect(idx)
    else this.playClipAt(idx)
  }

  private onClipCancelClick = () => {
    this.clipSelecting = false
    this.clipSelected.clear()
    this.updateClipSelectUI()
    this.syncClipItemClasses()
  }

  private onClipExportClick = () => this.exportSelectedClips()

  private showClipToast(msg: string, duration = 2200) {
    if (this.clipToastTimer !== undefined) clearTimeout(this.clipToastTimer)
    if (!this.clipToastEl) {
      const el = document.createElement("div")
      el.className = "replay-toast"
      document.body.appendChild(el)
      this.clipToastEl = el
    }
    const el = this.clipToastEl
    el.textContent = msg
    el.style.opacity = "1"
    this.clipToastTimer = setTimeout(() => {
      if (!this.clipToastEl) return
      this.clipToastEl.style.opacity = "0"
      this.clipToastTimer = setTimeout(() => {
        this.clipToastEl?.remove()
        this.clipToastEl = null
        this.clipToastTimer = undefined
      }, 260)
    }, duration)
  }

  private exportSelectedClips() {
    if (!this.timeline) return
    const indices = [...this.clipSelected].sort((a, b) => a - b)
    if (!indices.length) return
    try {
      const rule = this.container.rules?.rulename || "game"
      const payload = buildReplayExport({
        timeline: this.timeline,
        init: this.init,
        rule,
        tableSize: TableConfig.tableSizeFromUrl(rule),
        players: this.currentPlayers(),
        ballMeta: collectBallMeta(this.container.table),
        shotIndices: indices,
        mode: "clips",
      })
      const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)
      const filename = `奥特曼的台球_回放片段_${rule}_${indices.length}杆_${ts}.json`
      const saved = saveTextFile(
        filename,
        JSON.stringify(payload, null, 2),
        "application/json"
      )
      const ok = saved.ok
      this.showClipToast(
        ok
          ? `已导出 ${indices.length} 个片段到 ${saved.where}：${filename}`
          : `导出失败${saved.error ? "：" + saved.error : ""}`,
        3400
      )
      if (ok) {
        this.clipSelecting = false
        this.clipSelected.clear()
        this.updateClipSelectUI()
        this.syncClipItemClasses()
        const hint = document.getElementById("rpHint")
        if (hint) hint.style.visibility = "visible"
      }
    } catch (e) {
      console.error("[replay] export clips failed:", e)
      this.showClipToast("导出失败")
    }
  }

  private positionPlaylist() {
    const el = this.playlistEl
    if (!el) return
    const layout =
      document.documentElement.getAttribute("data-sc-layout") || "classic"
    const card =
      this.scoreCardEl || (document.getElementById("scoreCard") as HTMLElement | null)
    let top = 64
    // v2.1.3：rail 侧挂牌的 #scoreCard 是铺满全屏的透明层（inset:0），
    // getBoundingClientRect 高度等于整屏，旧逻辑据此把列表顶到屏幕外
    // （用户反馈「侧挂牌下左侧列表完全不显示」）。改为按左侧挂牌实际位置
    // 把列表放到挂右边，既恢复显示又不遮住玩家/对手牌。
    if (layout === "rail") {
      // v2.1.4：侧挂牌改到左上角后，列表也跟着贴左上（牌右侧、与牌顶对齐），
      // 不再从屏幕中部开始压住球台视野。
      // v2.11.4：回放模式下「电脑/对手」牌由 CSS 挪到右上角（退出回放按钮左侧），
      // 列表只需避让留在左上角的玩家牌，于是能再往左移一大截、避免两牌夹击。
      let left = 8
      let plateTop = 8
      let plateBottom = 0
      this.syncReplayAiPlateOffset()
      const pl = card?.querySelector(
        '.sc-player[data-player="1"]'
      ) as HTMLElement | null
      const r = pl?.getBoundingClientRect()
      if (r && r.width > 0) {
        left = Math.max(left, Math.round(r.right + 8))
        plateTop = Math.max(8, Math.round(r.top))
        plateBottom = Math.max(plateBottom, Math.round(r.bottom))
      }
      const maxLeft = Math.max(
        8,
        Math.round(window.innerWidth - (el.offsetWidth || 178) - 8)
      )
      if (plateBottom > 0) {
        el.style.left = `${Math.max(8, Math.min(left, maxLeft))}px`
        top = plateTop
      } else {
        el.style.left = "8px"
        top = 8
      }
    } else {
      el.style.left = ""
      if (card) {
        const r = card.getBoundingClientRect()
        // 忽略异常满屏高度（防御未知版式），只接受正常的顶部卡片
        if (r.height > 0 && r.height < window.innerHeight * 0.5) {
          top = Math.max(8, r.bottom + 8)
        }
      }
    }
    el.style.top = `${Math.round(top)}px`
  }

  /**
   * v2.11.4：把右上角「电脑/对手」侧挂牌定位到退出回放按钮左侧。
   * 按钮宽度随语言（退出回放 / Exit Replay）和字号变化，不能写死 CSS 估算值；
   * 量出按钮左缘后把「牌右缘到视口右缘」的距离写入 --replay-ai-right 供
   * theme-scoreboard.css 的 rail 回放规则使用。
   */
  private syncReplayAiPlateOffset(): void {
    const btn = document.getElementById("replayExitBtn")
    const root = document.documentElement
    if (!btn) return
    const r = btn.getBoundingClientRect()
    if (!r.width) return
    const gap = 8
    const right = Math.max(gap, Math.round(window.innerWidth - r.left + gap))
    root.style.setProperty("--replay-ai-right", `${right}px`)
  }

  private setupReplayPlaylist() {
    const el = document.getElementById("replayPlaylist")
    if (!el) return
    this.playlistEl = el
    updateNotchShift() // 回放列表显示时按摄像头侧重算右挪
    el.removeAttribute("hidden")
    el.classList.remove("is-collapsed")
    this.clipListEl = document.getElementById("replayClipList")
    this.clipTabsEl = el.querySelector(".rp-tabs") as HTMLElement | null
    this.selectBarEl = document.getElementById("rpSelectBar")
    this.selectCountEl = document.getElementById("rpSelectCount")
    this.clipExportBtn = document.getElementById("rpExportBtn") as HTMLButtonElement | null
    this.clipCancelBtn = document.getElementById("rpCancelBtn") as HTMLButtonElement | null
    this.clipClearMarksBtn = document.getElementById(
      "rpClearMarksBtn"
    ) as HTMLButtonElement | null
    this.playlistToggleBtn = document.getElementById(
      "replayPlaylistToggle"
    ) as HTMLButtonElement | null
    this.railEl = document.getElementById("replayPlaylistRail")
    this.railThumbEl = document.getElementById("replayRailThumb")
    this.railTagEl = document.getElementById("replayRailTag")
    if (this.playlistToggleBtn) {
      this.playlistToggleBtn.textContent = "‹"
      this.playlistToggleBtn.setAttribute("aria-label", "收起片段列表")
    }

    if (this.clipTabsEl) this.clipTabsEl.addEventListener("click", this.onClipTabClick)
    if (this.playlistToggleBtn) {
      this.playlistToggleBtn.addEventListener("click", this.onClipToggleClick)
    }
    if (this.clipListEl) {
      this.clipListEl.addEventListener("pointerdown", this.onClipListPointerDown)
      this.clipListEl.addEventListener("pointermove", this.onClipListPointerMove)
      this.clipListEl.addEventListener("pointerup", this.onClipListPointerUp)
      this.clipListEl.addEventListener("pointercancel", this.onClipListPointerUp)
      this.clipListEl.addEventListener("click", this.onClipListClick)
      this.clipListEl.addEventListener("scroll", this.onClipListScroll, { passive: true })
    }
    if (this.railEl) {
      this.railEl.addEventListener("pointerdown", this.onRailPointerDown)
      this.railEl.addEventListener("pointermove", this.onRailPointerMove)
      this.railEl.addEventListener("pointerup", this.onRailPointerUp)
      this.railEl.addEventListener("pointercancel", this.onRailPointerUp)
    }
    if (this.clipExportBtn) this.clipExportBtn.addEventListener("click", this.onClipExportClick)
    if (this.clipCancelBtn) this.clipCancelBtn.addEventListener("click", this.onClipCancelClick)
    if (this.clipClearMarksBtn) {
      this.clipClearMarksBtn.addEventListener("click", this.onClipClearMarksClick)
    }
    window.addEventListener("resize", this.playlistOnResize)
    this.scoreCardEl = document.getElementById("scoreCard")
    if (this.scoreCardEl && typeof ResizeObserver !== "undefined") {
      this.scoreCardRO = new ResizeObserver(() => this.positionPlaylist())
      this.scoreCardRO.observe(this.scoreCardEl)
    }

    this.clipOwner = "player"
    this.clipSelecting = false
    this.clipSelected.clear()
    this.clipMarkStoreKey = this.computeClipMarkKey()
    this.clipMarked = new Set(this.loadClipMarks(this.clipMarkStoreKey))
    this.clipActiveIndex = -1
    this.positionPlaylist()
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => this.positionPlaylist())
    }
    this.syncClipTabs()
    this.updateClipSelectUI()
    this.renderClipList()
    this.syncActiveClip()
    this.refreshPlaylistRail()
  }

  private teardownReplayPlaylist(restoreView: boolean) {
    this.cancelClipStart()
    if (this.clipLpTimer !== undefined) {
      clearTimeout(this.clipLpTimer)
      this.clipLpTimer = undefined
    }
    this.clipLpIdx = -1
    if (this.clipToastTimer !== undefined) {
      clearTimeout(this.clipToastTimer)
      this.clipToastTimer = undefined
    }
    if (this.clipToastEl) {
      this.clipToastEl.remove()
      this.clipToastEl = null
    }
    window.removeEventListener("resize", this.playlistOnResize)
    if (this.scoreCardRO) {
      this.scoreCardRO.disconnect()
      this.scoreCardRO = null
    }
    this.scoreCardEl = null
    if (this.clipTabsEl) this.clipTabsEl.removeEventListener("click", this.onClipTabClick)
    if (this.playlistToggleBtn) {
      this.playlistToggleBtn.removeEventListener("click", this.onClipToggleClick)
      this.playlistToggleBtn = null
    }
    if (this.clipListEl) {
      this.clipListEl.removeEventListener("pointerdown", this.onClipListPointerDown)
      this.clipListEl.removeEventListener("pointermove", this.onClipListPointerMove)
      this.clipListEl.removeEventListener("pointerup", this.onClipListPointerUp)
      this.clipListEl.removeEventListener("pointercancel", this.onClipListPointerUp)
      this.clipListEl.removeEventListener("click", this.onClipListClick)
      this.clipListEl.removeEventListener("scroll", this.onClipListScroll)
      this.clipListEl = null
    }
    this.cancelRailPress()
    if (this.railHideTimer !== undefined) {
      clearTimeout(this.railHideTimer)
      this.railHideTimer = undefined
    }
    if (this.railEl) {
      this.railEl.removeEventListener("pointerdown", this.onRailPointerDown)
      this.railEl.removeEventListener("pointermove", this.onRailPointerMove)
      this.railEl.removeEventListener("pointerup", this.onRailPointerUp)
      this.railEl.removeEventListener("pointercancel", this.onRailPointerUp)
    }
    this.railEl = null
    this.railThumbEl = null
    this.railTagEl = null
    this.railActive = false
    this.railDown = false
    if (this.playlistEl) this.playlistEl.classList.remove("is-rail-drag")
    if (this.clipExportBtn) {
      this.clipExportBtn.removeEventListener("click", this.onClipExportClick)
      this.clipExportBtn = null
    }
    if (this.clipCancelBtn) {
      this.clipCancelBtn.removeEventListener("click", this.onClipCancelClick)
      this.clipCancelBtn = null
    }
    if (this.clipClearMarksBtn) {
      this.clipClearMarksBtn.removeEventListener("click", this.onClipClearMarksClick)
      this.clipClearMarksBtn = null
    }
    this.clipMarkStoreKey = null
    this.clipTabsEl = null
    this.selectBarEl = null
    this.selectCountEl = null
    if (this.playlistEl) {
      if (restoreView) this.playlistEl.setAttribute("hidden", "")
      this.playlistEl = null
    }
    this.clipSelecting = false
    this.clipSelected.clear()
    this.clipActiveIndex = -1
  }

  private setupReplayFreeCam() {
    if (this.freeCamBound) return
    const el = this.container.view.canvas
    const target: HTMLElement | undefined =
      el instanceof HTMLElement
        ? el
        : (document.querySelector("canvas") as HTMLElement | undefined)
    if (!target) return
    this.freeCamBound = true
    target.addEventListener("pointerdown", this.onFreePointerDown)
    target.addEventListener("pointermove", this.onFreePointerMove)
    target.addEventListener("pointerup", this.onFreePointerUp)
    target.addEventListener("pointercancel", this.onFreePointerUp)
    target.addEventListener("pointerleave", this.onFreePointerUp)
    target.addEventListener("wheel", this.onFreeWheel, { passive: false })
  }
  private teardownReplayFreeCam() {
    if (!this.freeCamBound) return
    const el = this.container.view.canvas
    const target: HTMLElement | undefined =
      el instanceof HTMLElement
        ? el
        : (document.querySelector("canvas") as HTMLElement | undefined)
    this.freeCamBound = false
    this.freeCamPointers.clear()
    if (!target) return
    target.removeEventListener("pointerdown", this.onFreePointerDown)
    target.removeEventListener("pointermove", this.onFreePointerMove)
    target.removeEventListener("pointerup", this.onFreePointerUp)
    target.removeEventListener("pointercancel", this.onFreePointerUp)
    target.removeEventListener("pointerleave", this.onFreePointerUp)
    target.removeEventListener("wheel", this.onFreeWheel)
  }

  /** 退出回放：清理所有接线、恢复设置与视图，回到主菜单。 */
  private leaveReplay() {
    // v1.17.8：退出即整页跳首页，跳过 3D 场景重设——否则跳转前的几帧里
    // 场景被从录像场景切回观看者场景，肉眼看到「闪一下」。
    // 观看者设置值仍照常写回内存/磁盘，首页加载时读取的是正确场景。
    this.cleanup(true)
    globalThis.location.href = LOBBY_URL
  }

  /**
   * 统一清理（退出回放 / 换局 / retry 共用）。
   * @param skipSceneApply 退出回放跳页时为 true：只恢复设置值、不把场景 apply
   *   到 3D（避免跳转前可见的场景切换闪烁）。其余同页路径保持默认 false。
   */
  private cleanup(skipSceneApply = false) {
    clearTimeout(this.timer)
    this.timer = undefined
    this.cancelDelay()
    // v2.0.18：退出回放走整页跳首页（见 leaveReplay）。跳转生效前浏览器仍会
    // 渲染若干帧；此时若照常清空回放旁路 / 切回观看者相机 / 恢复游戏底部栏 /
    // 重启 wall-clock 计时，画面会从「回放末帧」闪回「游戏对局态」（球位被真实
    // 物理重算、视角变远、65% 控制条浮现、时钟跳回 00:00）——即用户所见「画面乱」。
    // 跳页路径把这些可见状态全部原样保留，画面冻结在最后一帧直到导航生效。
    // 同页路径（换局 / retry，skipSceneApply=false）照常完整恢复，行为不变。
    const restoreView = !skipSceneApply
    if (restoreView) {
      // v1.18.19：退出回放时把回球代理球一起收走，否则它们会留在台边集球盘里
      this.container.ballReturn.resetReplay()
      this.container.replayFrameDriver = null
      this.container.replayFrameHook = null
      this.container.replayTimeScaleHook = null
      this.container.replayPaused = false
      this.container.timeScale = 1
    }

    const bar = document.getElementById("replaySeekBar")
    if (bar && restoreView) bar.setAttribute("hidden", "")
    this.teardownReplayPlaylist(restoreView)
    if (this.seekEl) {
      this.seekEl.removeEventListener("pointerdown", this.onSeekStart)
      this.seekEl.removeEventListener("pointerup", this.onSeekEnd)
      this.seekEl.removeEventListener("input", this.onSeekInput)
      this.seekEl.removeEventListener("change", this.onSeekEnd)
      this.seekEl.removeEventListener("pointercancel", this.onSeekEnd)
      this.seekEl.removeEventListener("lostpointercapture", this.onSeekEnd)
      this.seekEl.removeEventListener("touchstart", this.onSeekStart)
      this.seekEl.removeEventListener("touchend", this.onSeekEnd)
      this.seekEl.removeEventListener("touchcancel", this.onSeekEnd)
      this.seekEl = null
    }
    if (this.scrubWrap) {
      this.scrubWrap.removeEventListener("pointerdown", this.onScrubDown)
      this.scrubWrap.removeEventListener("pointermove", this.onScrubMove)
      this.scrubWrap.removeEventListener("pointerup", this.onScrubUp)
      this.scrubWrap.removeEventListener("pointercancel", this.onScrubUp)
      this.scrubWrap.removeEventListener("lostpointercapture", this.onScrubUp)
      this.scrubWrap = null
    }
    if (this.snapsEl) {
      this.snapsEl.removeEventListener("click", this.seekSnapClick)
      this.snapsEl = null
    }
    if (this.pauseBtn) {
      this.pauseBtn.removeEventListener("click", this.onPauseClick)
      this.pauseBtn = null
    }
    if (this.speedBtn) {
      this.speedBtn.removeEventListener("click", this.onSpeedClick)
      this.speedBtn = null
    }
    if (this.topBtn) {
      this.topBtn.removeEventListener("click", this.onTopBtnClick)
      this.topBtn = null
    }
    if (this.exitBtn) {
      this.exitBtn.removeEventListener("click", this.exitHandler)
      // v1.14.2：退出按钮已移出 #replaySeekBar（改挂 body 顶层、固定右上角），
      // 不再享受「父级 hidden 连带隐藏」—— 必须自己收起来，否则退出回放后
      // 它会一直挂在右上角。
      // v2.0.18：跳页路径连按钮也一起保留到导航生效，避免末帧 UI 逐项消失的跳变。
      if (restoreView) this.exitBtn.setAttribute("hidden", "")
      this.exitBtn = null
    }
    this.teardownReplayFreeCam()

    // v2.0.18：跳页路径下以下几项「恢复游戏可见态」全部跳过，画面冻结在回放
    // 最后一帧直到整页导航生效——否则会先闪回游戏对局态（轨迹/球杆复位、视角
    // 变远、底部栏浮现、时钟重启），被肉眼捕捉成「画面乱」。
    if (restoreView) {
      if (this.legacyNoticeEl) {
        this.legacyNoticeEl.remove()
        this.legacyNoticeEl = null
      }
      this.player?.dispose()
    }
    // player 置空使帧驱动 tick 变成 no-op，画面停在最后一帧（跳页不需要继续播）。
    this.player = null
    this.traceLayer = null
    // 设置值照常写回内存/磁盘（首页加载时读取），skipSceneApply=true 时内部不 apply 到 3D。
    this.settingsRestore?.restore(skipSceneApply)
    this.settingsRestore = null

    if (restoreView) {
      try {
        this.container.view.camera.setReplayMode(false)
      } catch {
        /* 忽略 */
      }
      const panel = document.getElementById("panel")
      if (panel) panel.style.removeProperty("display")
      const menu = document.getElementById("menu")
      if (menu) {
        menu.style.removeProperty("display")
        menu.style.opacity = "1"
      }
      document.body.classList.remove("replay-mode")

      // v2.0.13：退出回放恢复 wall-clock 计时（回放期间曾被定格）。
      this.container.hud.resumeTimer()
    }
  }

  /** 换局：重建时间轴与播放器。 */
  override handleBreak(event: BreakEvent): Controller {
    this.cleanup()
    this.init = event.init
    this.shots = [...event.shots]
    this.firstShot = this.shots[0]
    this.diagram = event.diagram
    this.container.table.updateFromShortSerialised(event.init)
    this.container.table.time = 0
    this.container.table.showTraces(true)
    document.body.classList.add("replay-mode")

    try {
      const recorded = this.container.pendingRecordedShots
      this.container.pendingRecordedShots = undefined
      const built = buildTimeline(
        event.init,
        this.shots,
        () => this.container.rules.table(),
        this.container.step,
        undefined,
        recorded
      )
      this.timeline = built.timeline
      this.usedRecording = built.usedRecording
      this.traceLayer = new ReplayTraceLayer(this.container.table, this.container.view.scene)
      this.player = new FramePlayer(this.timeline, {
        table: this.container.table,
        view: this.container.view,
        updateScoreHud: (p1, p2, b, active) =>
          this.container.updateScoreHud(p1, p2, b, active),
        updateReplayPocketedBalls: (p1Balls, p2Balls) =>
          this.container.hud.renderReplayPocketedBalls(p1Balls, p2Balls),
        // v1.18.19：回放里的落袋回球动画（金色通道 → 集球盘）
        ballReturn: this.container.ballReturn,
        // v2.0.11：回放逐帧音效（击球/碰撞/撞库/落袋），与实时对局同源。
        playSfx: (t, s, x, y) => this.container.sound.playSfxEvent(t, s, x, y),
      }, this.traceLayer)
      this.container.replayFrameDriver = (dtSec) => this.player?.tick(dtSec)
    } catch (e) {
      console.error("[replay-2.0] rebuild on break failed:", e)
    }

    if (this.diagram) this.container.view.camera.forceMode(this.container.view.camera.topView)
    else this.container.view.camera.forceFreeView()
    this.setupReplaySeek()
    this.setupReplayPlaylist()
    this.setupReplayFreeCam()
    return this
  }

  /** 回放里不再逐杆物理出杆：保留接口以兼容事件队列，直接忽略。 */
  override handleHit(_: HitEvent): Controller {
    return this
  }

  /** StationaryEvent 只由旧物理循环产生；查表模式下忽略。 */
  override handleStationary(_: StationaryEvent): Controller {
    return this
  }

  override handleInput(input: Input): Controller {
    this.commonKeyHandler(input)
    return this
  }

  override handleAbort(_: AbortEvent): Controller {
    this.cleanup()
    return new End(this.container)
  }

  /** 转实时重打：清理回放态，还原球局，交回对局。 */
  retry(): Controller {
    this.cleanup()
    this.container.table.updateFromShortSerialised(this.init)
    this.container.table.time = 0
    this.container.table.balls.forEach((b) => {
      b.offTable = false
      b.wasAirborne = false
    })
    const aim = AimEvent.fromJson(this.firstShot)
    this.container.table.cueball = this.container.table.balls[aim.i]
    this.container.rules.cueball = this.container.table.cueball
    this.container.table.cueball.pos.copy(aim.pos)
    this.container.table.cue.aim = aim
    this.container.view.camera.forceMode(this.container.view.camera.aimView)
    return new Aim(this.container)
  }
}
