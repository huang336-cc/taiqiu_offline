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
import { isSceneEnvironmentReady } from "../view/sceneenvironment"
import { Settings } from "../utils/settings"

const CUE_THICK = 1.4

export class Replay extends ControllerBase {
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
  private applyScrub(clientX: number) {
    if (!this.player || !this.scrubWrap) return
    const r = this.scrubWrap.getBoundingClientRect()
    if (r.width <= 0) return
    const raw = (clientX - r.left) / r.width
    // v1.15.4：贴边吸附。手指拖到最右时 clientX 往往差 1~2px 到边，算出来
    // 0.998 而不是 1 —— 回放会「差一点点没结束」，松手还继续播一段。
    // 视觉上已经贴到端点，语义就该是「到末尾」。
    const frac = raw > 0.995 ? 1 : raw < 0.005 ? 0 : Math.max(0, Math.min(1, raw))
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

  constructor(container, init, shots, _retry = false, delay = 1500, diagram?) {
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
      container.replayFrameDriver = (dtSec) => this.player?.tick(dtSec)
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
        shorten(globalThis.location.href, (url) => {
          const response = share(url)
          this.container.eventQueue.push(new ChatEvent(null, response))
        })
      }
    }
    this.setupReplaySeek()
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
    }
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
