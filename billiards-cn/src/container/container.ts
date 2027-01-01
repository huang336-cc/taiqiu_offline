import { Input } from "../events/input"
import { GameEvent } from "../events/gameevent"
import { Session } from "../network/client/session"
import { StationaryEvent } from "../events/stationaryevent"
import { Table } from "../model/table"
import { View } from "../view/view"
import { Init } from "../controller/init"
import { AimInputs } from "../view/dom/aiminputs"
import { PointerDragInput } from "../events/pointerdrag"
import { Sound } from "../view/sound"
import { Chat } from "../view/chat"
import { ChatEvent } from "../events/chatevent"
import { Throttle } from "../events/throttle"
import { Sliders } from "../view/sliders"
import { Recorder } from "../events/recorder"
import { LinkFormatter } from "../view/link-formatter"
import { Rules } from "../controller/rules/rules"
import { RuleFactory } from "../controller/rules/rulefactory"
import { ThreeCushionConfig } from "../utils/threecushionconfig"
import { Menu } from "../view/menu"
import { Comment } from "../view/comment"
import { Hud } from "../view/hud"
import { NotificationEvent } from "../events/notificationevent"
import { LobbyIndicator } from "../view/lobbyindicator"
import { TableConfig } from "../view/tableconfig"
import { MessageRelay } from "../network/client/messagerelay"
import { ScoreReporter } from "../network/client/scorereporter"
import {
  Notification,
  NotificationData,
  NotificationActionHandlers,
} from "../view/notification"
import { ScoreEvent } from "../events/scoreevent"
import { ContainerConfig } from "./containerconfig"
import { Controller } from "../controller/controller"
import { ParticleSystem } from "../view/particle-system"
import { End } from "../controller/end"
import { Replay } from "../controller/replay"
import { Aim } from "../controller/aim"
import { PlaceBall } from "../controller/placeball"
import { PlayShot } from "../controller/playshot"
import { WatchAim } from "../controller/watchaim"
import { WatchShot } from "../controller/watchshot"
import {
  applyControlSchemeAttr,
  isImmersiveScheme,
  setShotCinema,
} from "../view/control-scheme"
import { BallTray } from "../view/ball-tray"
import { ExportUtils } from "../utils/export-utils"
import { LiveFrameRecorder } from "../replay/LiveFrameRecorder"
import { TurnTimer } from "../utils/turntimer"
import { ConcedeEvent } from "../events/concedeevent"
import { setupFarGestures } from "../view/far-gestures"
import { BallReturn } from "../view/ball-return"
import { Settings } from "../utils/settings"
import type { QualityLevel } from "../utils/settings"
import { applyRenderScale, getRenderScale } from "../utils/webgl"

type ActivePlayer = 0 | 1 | 2

/**
 * Model, View, Controller container.
 */
export class Container {
  table: Table
  particles!: ParticleSystem
  view: View
  controller!: Controller
  inputQueue: Input[] = []
  eventQueue: GameEvent[] = []
  keyboard?: PointerDragInput
  sound!: Sound
  chat!: Chat
  sliders!: Sliders
  recorder!: Recorder
  linkFormatter!: LinkFormatter
  ballTray!: BallTray
  id!: string
  isSinglePlayer: boolean = true
  rules: Rules
  menu!: Menu
  comment!: Comment
  hud!: Hud
  notification!: Notification
  lobbyIndicator!: LobbyIndicator
  replayMode: boolean = false
  examMode: boolean = false
  relay: MessageRelay | null = null
  scoreReporter: ScoreReporter | null = null
  frame!: (timestamp: number) => void
  ballReturn!: BallReturn
  turnTimer: TurnTimer = new TurnTimer()
  /** 标记上一次 updateController 时玩家是否在场上（用于启停计时器） */
  private wasPlayerTurn: boolean = false
  /** Multiplier applied to real elapsed time before it's converted to physics
   * steps in `advance()`. 1 everywhere except the shot-analysis view, which
   * sets this higher so shot playback feels snappier without changing the
   * fixed physics step (`this.step`) and therefore without affecting
   * simulation accuracy. */
  timeScale = 1

  /**
   * v1.2.9 #F3 / #F5：回放模式专用状态。
   * - replayPaused：用户正在拖动进度条（seek）时为 true，强制 timeScale=0
   *   冻结物理，避免与拖动冲突；松手后复位由 Replay 控制器恢复。
   * - replayTimeScaleHook：每帧由 Replay 控制器回调，返回本帧应使用的 timeScale
   *   （#F3 依据本杆「最后碰撞/进袋 + 提前量」动态决定 1 或 REPLAY_FAST）。
   * - replayFrameHook：每帧由 Replay 控制器回调，用于刷新进度条 UI（#F5）。
   * 三者均由 Replay 在 onFirst 内挂载、退出回放时清空。
   */
  replayPaused = false
  replayTimeScaleHook: (() => number) | null = null
  replayFrameHook: (() => void) | null = null
  /**
   * v1.10.0 回放重写：查表帧驱动旁路。
   * 存在时 advance() 跳过整段表格物理推进，改由 FramePlayer 每帧把预计算帧
   * 注入 mesh（零物理重跑，根除瞬移/错位）。退出回放由控制器置回 null。
   */
  replayFrameDriver: ((dtSec: number) => void) | null = null
  /**
   * v1.11.0 录像式回放：真实逐帧球位录制器。仅在对局推进真实物理时工作，
   * 回放模式走 replayFrameDriver 旁路，不会触发 begin/sample/end。
   */
  readonly frameRecorder = new LiveFrameRecorder()
  /**
   * v1.10.0：startReplay 解析出的「录制时视觉设置」，由 Replay 构造时消费并清空。
   * 用 container 中转是为了不改三个 new Replay 调用点的签名。
   */
  pendingReplaySettings?: {
    scene?: string
    skin?: string
    cueTheme?: string
    tableSkin?: string
  }
  /**
   * v1.11.0：startReplay 解析出的真实逐帧录像，由 Replay 构造时消费并清空。
   * 用 container 中转，避免改动三处 new Replay 调用点与 BreakEvent 签名。
   */
  pendingRecordedShots?: import("../replay/LiveFrameRecorder").RecordedShot[]

  private hudScores = {
    p1: 0,
    p2: 0,
  }
  private hudActivePlayer: ActivePlayer = 0
  private wasReplay: boolean = false

  lastShotInit?: string
  lastShotData?: string

  last = performance.now()
  readonly step = 0.001953125 * 1
  /** 物理子步累加器（见 advance）：余量跨帧保留，模拟速度与刷新率无关。 */
  private stepAccum = 0

  broadcast: (event: GameEvent) => void = () => {}
  log: (text: string) => void

  constructor(config: ContainerConfig) {
    const {
      element,
      log,
      assets,
      ruletype,
      keyboard,
      id,
      relay = null,
      scoreReporter = null,
      replayMode = false,
      isSinglePlayer = true,
    } = config
    this.log = log
    this.replayMode = replayMode
    this.examMode = config.examMode ?? false
    this.isSinglePlayer = isSinglePlayer
    this.rules = RuleFactory.create(ruletype, this)
    this.table = this.rules.table()
    this.view = new View(element, this.table, assets)
    // v1.1.25：View 已建（renderer 已 OK），后续 setup（Hud/Notification/Menu/
// LobbyIndicator 等 DOM 依赖 + 资源相关）任一行抛异常都会让 createContainer()
// throw、this.container 没赋值、animate() 永远跑不到。整块包 try/catch，
// 错误上报诊断浮层，构造器总能返回，至少能跑渲染循环看到画面。
try {
    this.table.cue.aimInputs = new AimInputs(this)
    if (keyboard) {
      this.keyboard = keyboard
      // item 1：画布拖动的按下/松手直接驱动辅助线显隐
      keyboard.onDragStart = () => {
        const cue = this.table.cue
        if (!cue.aimInputs || cue.aimInputs.isDisabled()) return
        // v1.3.20：白球击球点展开面板打开时，屏蔽画布拖拽瞄准，
        // 防止调整打点时滑动屏幕误触旋转瞄准方向。
        if (cue.aimInputs.isCueBallPopupOpen()) return
        // v1.3.76：这次按下刚把打点面板收起来 —— 本次手势只用来关面板，
        // 不改瞄准。真正吞事件的是 PointerDragInput.shouldIgnoreDrag（连 movement
        // 都不攒），这里再挡一道，保证辅助线也不会闪一下。
        if (cue.aimInputs.isAimSuppressed()) return
        cue.beginAimInteraction()
      }
      keyboard.onDragEnd = () => {
        this.table.cue.endAimInteraction()
      }
      // v1.3.76：打点面板刚被这次按下收起时，整段拖拽手势都不产生瞄准输入。
      // v1.8.2：全桌机位下拖屏是「转相机」，绝不能顺手改瞄准角 —— 复用
      // 同一条已验证的屏蔽链（比在 far-gestures 里 stopPropagation 更保险，
      // interact.js 的 start/move 不一定都走 element 的冒泡阶段）。
      // v2.16.0：释放视角（自由观察）同理。
      keyboard.shouldIgnoreDrag = () =>
        !!this.table.cue.aimInputs?.isAimSuppressed() ||
        this.view.camera.mode === this.view.camera.farView ||
        this.view.camera.mode === this.view.camera.lookView
    }
    this.sound = assets.sound
    this.chat = new Chat(this.sendChat)
    this.sliders = new Sliders()
    this.linkFormatter = new LinkFormatter(this)
    this.ballTray = new BallTray(this)
    this.recorder = new Recorder(this, this.linkFormatter)
    this.id = id ?? ""
    this.menu = new Menu(this)
    this.comment = new Comment(this)
    this.table.addToScene(this.view.scene)

    // v1.8.2：全桌机位自由化（旋转 + 缩放）与落袋回球通道，都是纯视觉/输入层。
    // 手势常驻绑容器，按机位门控；回球动画挂 advance 首行的每帧 hook。
    this.ballReturn = new BallReturn(this.view.scene)
    setupFarGestures(
      this.view.element as HTMLElement,
      this.view.camera,
      () => this.view.canvas,
      () => { this.lastEventTime = performance.now() },
      // v2.19.1：释放视角点球对准 —— 只对准杆方向，不退回瞄准机位
      (x, y) => {
        const ball = this.view.tapBallAt(x, y)
        if (ball) this.aimCueAtBall(ball)
      }
    )
    this.frame = (dt: number) => {
      // v1.18.19：回放模式下回球动画由 FramePlayer 按回放时间轴驱动
      // （暂停/倍速与画面严格同源），这里必须让位，否则同一帧会被推进两次。
      if (this.replayMode) return
      if (this.ballReturn.update(dt, this.table.balls, false)) {
        // 球全静止后容器 60s 会停 render；动画期间必须持续续命，否则会冻结
        this.lastEventTime = performance.now()
      }
    }
    this.view.onLineDrawn = (line) => {
      this.sendEvent(new ChatEvent(this.id, "", line))
    }
    this.view.onBallTap = (ball) => {
      this.aimCueAtBall(ball)
    }
    // 让球杆能访问 View（用于判断相机模式，控制辅助线显示 / 实时换肤）
    this.table.cue.view = this.view
    // v1.3.59：改用 TableConfig 读取并带上玩法名。此前写死默认 10，
    // 斯诺克默认改成 12 之后粒子平面的尺寸会跟不上（内部按 88R × 44R 硬编码），
    // 台面变大而粒子层没跟着变大就会露出边缘。
    const tableSize = TableConfig.tableSizeFromUrl(this.rules?.rulename)
    this.particles = new ParticleSystem({ tableSize })
    this.hud = new Hud()
    this.notification = new Notification()
    this.relay = relay
    this.scoreReporter = scoreReporter
    this.lobbyIndicator = new LobbyIndicator(
      Session.getInstance().botMode,
      this.replayMode,
      this.rules,
      (msg) => this.chat.showMessage(msg),
      config.messagingUrl,
      (url) => this.menu.showOverlay(url)
    )
    this.updateController(new Init(this))
    //  this.updateController(new End(this))
} catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    const stack = e instanceof Error ? e.stack : ""
    console.error("[Container] post-view setup failed:", msg, stack)
}
    // P0（v2.4.5）：切后台/回前台时对齐物理时钟，防止回前台第一帧的巨型 dt。
    try {
      document.addEventListener("visibilitychange", this.onVisibilityChange)
    } catch (e) {}
  }

  init() {
    if (location.port !== "8081" && this.lobbyIndicator) {
      this.lobbyIndicator.init()
    }
  }

  sendChat = (msg: string) => {
    this.sendEvent(new ChatEvent(this.id, msg))
  }

  throttle = new Throttle(250, (event: GameEvent) => {
    this.broadcast(event)
  })

  sendEvent(event: GameEvent) {
    // v1.5.4（#70）：本地玩家直接发出的事件标记为 local（回放归属=玩家）。
    this.recorder.record(event, "local")
    this.throttle.send(event)
  }

  private myHudSlot(): 1 | 2 {
    return Session.getInstance().playerIndex === 1 ? 2 : 1
  }

  private opponentHudSlot(): 1 | 2 {
    return this.myHudSlot() === 1 ? 2 : 1
  }

  /**
   * v2.19.1：点球对准的公共入口（瞄准态点球 / 释放视角点球共用）。
   * 对准被点的球并给出短暂辅助线窗口；各互斥守卫与原 onBallTap 一致。
   */
  private aimCueAtBall(ball: import("../model/ball").Ball): void {
    const cue = this.table.cue
    if (!cue.aimInputs || cue.aimInputs.isDisabled()) return
    // 白球击球点展开面板打开时，屏蔽点球瞄准（同拖拽瞄准互斥）。
    if (cue.aimInputs.isCueBallPopupOpen()) return
    // 这次点击只是把打点面板收起来（含 pointerup 之后才派发的
    // tap），不要顺手把瞄准对准到被点的球上。
    if (cue.aimInputs.isAimTapSuppressed()) return
    cue.aimAtNext(this.table.cueball, ball)
    // 点球对准是瞬时操作，没有松手事件，给一个短暂的辅助线可见窗口
    cue.flashAimInteraction()
    cue.rotateAim(0, this.table)
    cue.updateAimInput()
    this.lastEventTime = performance.now()
  }

  inferActivePlayer(controller: Controller = this.controller): ActivePlayer {
    if (
      controller instanceof Aim ||
      controller instanceof PlaceBall ||
      controller instanceof PlayShot
    ) {
      return this.myHudSlot()
    }
    if (controller instanceof WatchAim || controller instanceof WatchShot) {
      return this.opponentHudSlot()
    }
    return 0
  }

  setHudActivePlayer(active: ActivePlayer) {
    this.hudActivePlayer = active
    this.hud.setActivePlayer(active)
  }

  updateScoreHud(p1: number, p2: number, b: number, active?: ActivePlayer) {
    const session = Session.getInstance()
    session.updateScoresFromNetwork(p1, p2, b)
    const orderedScores = session.orderedScoresForHud()
    this.hudScores = orderedScores
    const orderedNames = session.orderedNamesForHud()

    // Format handicap append next to player names
    const isHandicapRule =
      this.rules.rulename === "sagu" || this.rules.rulename === "threecushion"
    const handicaps = session.getHandicaps()
    const hasHandicaps = isHandicapRule && Object.keys(handicaps).length > 0

    let p1Target = ThreeCushionConfig.raceTo
    let p2Target = ThreeCushionConfig.raceTo

    if (hasHandicaps) {
      const p1ClientId =
        session.playerIndex === 0
          ? session.clientId
          : (session.opponentClientId ?? "opponent")
      const p2ClientId =
        session.playerIndex === 0
          ? (session.opponentClientId ?? "opponent")
          : session.clientId

      p1Target = session.getRaceTargetForPlayer(p1ClientId)
      p2Target = session.getRaceTargetForPlayer(p2ClientId)

      if (orderedNames.p1Name) {
        orderedNames.p1Name = `${orderedNames.p1Name}(${p1Target})`
      }
      if (orderedNames.p2Name) {
        orderedNames.p2Name = `${orderedNames.p2Name}(${p2Target})`
      }
    }

    // v1.3.57：删除玩家名旁的 (solids)/(stripes) 花色标注。
    // v1.2.x 曾在八球分完花色后往自己名字后追加硬编码英文标注，形如
    // 「玩家(stripes)」——一是中英文混排突兀，二是 HUD 左上角的进球托盘
    // 已经直观显示了本方分到的球，这行标注纯属冗余。电脑名称不受影响
    // （标注只加在 orderedNames 的玩家槽位上，电脑名本来就没挂过）。

    const hideScore = this.rules.hideScoreHud?.() ?? false
    const isSagu = this.rules.rulename === "sagu"
    const p1Star = isSagu && orderedScores.p1 === p1Target - 1
    const p2Star = isSagu && orderedScores.p2 === p2Target - 1

    this.hud.updateScores(
      orderedScores.p1,
      orderedScores.p2,
      orderedNames.p1Name,
      orderedNames.p2Name,
      hideScore ? 0 : b,
      hideScore,
      p1Star,
      p2Star
    )
    this.setHudActivePlayer(active ?? this.inferActivePlayer())
  }

  sendScoreUpdate(p1: number, p2: number, b: number, active?: ActivePlayer) {
    const activePlayer = active ?? this.inferActivePlayer()
    const changed =
      this.hudScores.p1 !== p1 ||
      this.hudScores.p2 !== p2 ||
      Session.getInstance().currentBreak !== b ||
      this.hudActivePlayer !== activePlayer
    this.updateScoreHud(p1, p2, b, activePlayer)
    if (changed) {
      this.sendEvent(new ScoreEvent(p1, p2, b, activePlayer))
    }
  }

  notify(data: NotificationData | string, duration?: number) {
    this.notification.show(data, duration)
    this.sendEvent(new NotificationEvent(data, duration))
  }

  notifyLocal(
    data: NotificationData | string,
    duration?: number,
    actionHandlers?: NotificationActionHandlers
  ) {
    this.notification.show(data, duration, actionHandlers)
  }

  advance(elapsed: number) {
    this.frame?.(elapsed)

    // v1.10.0 回放重写：查表帧驱动旁路。命中时完全跳过表格物理推进，
    // 由 FramePlayer 把预计算帧注入 mesh；保持渲染活跃并回调进度条 UI。
    if (this.replayMode && this.replayFrameDriver) {
      this.stepAccum = 0
      this.replayFrameDriver(elapsed)
      this.lastEventTime = performance.now()
      this.view.update(elapsed, this.table.cue.aim)
      this.replayFrameHook?.()
      return
    }

    // v1.2.9 #F3 / #F5：回放模式下每帧决定 timeScale。
    // - 用户拖动进度条（seek）时冻结物理（timeScale=0）；
    // - 否则由 Replay 控制器回调给出本杆的动态倍速（常速 → 最后碰撞/进袋后倍速）；
    // - 非回放时保持 timeScale 原值（实时对局恒为 1）。
    if (this.replayMode) {
      if (this.replayPaused) {
        this.timeScale = 0
      } else if (this.replayTimeScaleHook) {
        this.timeScale = this.replayTimeScaleHook()
      } else {
        this.timeScale = 1
      }
    }

    // 物理步进用累加器：把上一帧没凑满一个子步（1/512s）的余量带到下一帧。
    //
    // 旧实现是 `steps = floor(elapsed * timeScale / step)`，余量每帧直接丢掉，
    // 于是模拟速度随刷新率漂移：60Hz 屏每帧 16.67ms 只能走 8 步（15.6ms），
    // 球速整体慢 6.2%；90Hz 慢 12%，144Hz 慢 15.6%。累加器让「真实时间 =
    // 模拟时间」与刷新率无关（60Hz 下会在 8/9 步之间交替，平均正好 512 步/秒）。
    //
    // 冻结（timeScale=0）时不累积，否则松手后会一次性补出一串子步。
    if (this.timeScale > 0) {
      this.stepAccum += elapsed * this.timeScale
    } else {
      this.stepAccum = 0
    }
    const steps = Math.floor(this.stepAccum / this.step + 1e-9)
    this.stepAccum = Math.max(0, this.stepAccum - steps * this.step)
    const computedElapsed = steps * this.step
    const stateBefore = this.table.allStationary()
    for (let i = 0; i < steps; i++) {
      this.table.advance(this.step)
      // v1.11.0 录像式回放：每个物理子步后按 table.time 节流采样真实球位。
      this.frameRecorder.sample(this.table)
    }
    // v1.11.0：球在运动且未在录制 → 开一杆新录制（基于物理状态，覆盖所有出杆路径）。
    // 放在推进后判定，避免 Table.hit() 多次调用造成重复开杆。球停时下方 end() 清空。
    if (!this.table.allStationary() && !this.frameRecorder.isRecording()) {
      this.frameRecorder.begin(this.table)
    }
    this.table.updateBallMesh(computedElapsed)
    this.view.update(computedElapsed, this.table.cue.aim)
    // v1.2.2：刷新积分牌下方的「已进球」整颗球（仅在落袋集合变化时重建 DOM）
    this.hud.updatePocketedBalls(this.table)
    this.table.cue.update(computedElapsed)
    this.particles.update(computedElapsed)
    if (!stateBefore && this.table.allStationary()) {
      // v1.11.0 录像式回放：本杆球停，抓末帧并封存这一杆的真实帧序列。
      this.frameRecorder.end(this.table)
      this.eventQueue.push(new StationaryEvent())
      // v1.23.30：回合结束（球全停）即收起球杆与它在台呢上的投影。
      // 旧代码只把 hittingAnimation 置 false，而真正的收杆（含阴影）要等
      // cue.update() 里 t>=STROKE_END_T 才触发；轻杆 / 短距离球在 t<3 前就停，
      // 收杆永远轮不到，一根杆影就留在台面中间（用户截图所报）。这里在球停的
      // 同一帧显式收起，下一回合 aimMode() 会重新亮出并复位位置。
      this.table.cue.hittingAnimation = false
      this.table.cue.hideCue()
    }
    // v1.3.20：每帧把监听者同步到相机，实现 3D 空间音频随视角变化
    this.sound.updateListener(this.view.camera?.camera)
    this.sound.processOutcomes(this.table.outcome)

    // v1.2.9 #F5：回放每帧刷新进度条 UI（仅回放模式、由 Replay 控制器提供回调）
    if (this.replayMode) {
      this.replayFrameHook?.()
    }
  }

  processEvents() {
    if (this.keyboard) {
      const inputs = this.keyboard.getEvents()
      inputs.forEach((i) => this.inputQueue.push(i))
    }

    while (this.inputQueue.length > 0) {
      this.lastEventTime = this.last
      const input = this.inputQueue.shift()
      if (input) this.updateController(this.controller.handleInput(input))
    }

    // only process events when stationary
    if (this.table.allStationary()) {
      const event = this.eventQueue.shift()
      if (event) {
        this.lastEventTime = performance.now()
        // v1.5.4（#70）：eventQueue 里的事件来自网络/本地 Bot 中继（对手侧），
        // 标记为 remote（回放归属=AI/对手）。本地玩家的 HIT 不走这条队列，
        // 而是经 sendEvent 直发，两者正好构成回放进度条分色的依据。
        this.recorder.record(event, "remote")
        this.updateController(event.applyToController(this.controller))
      }
    }
  }

  /** v1.4.8：teardown 后为 true，用于停止渲染循环（见 animate）。 */
  private tornDown = false

  /**
   * 空闲多久后停止重绘（rAF 仍跑，只跳过 view.render()）。
   *
   * 旧值 60s：球停之后还会白画整整一分钟。真正需要持续渲染的情况（相机插值、
   * 球杆待机摆动、粒子、球/球杆动画、布景挂载）现在都由 `view.isAnimating()` /
   * `particles.isActive()` / `consumeRenderRequest()` 逐帧判定，不依赖这个窗口，
   * 因此窗口只需覆盖「输入事件后画面还会滞后变化一小会儿」（辅助线闪烁、
   * DOM 过渡等），4 秒足够。
   */
  private static readonly IDLE_RENDER_MS = 4000

  /** v1.18.20：上一次真正渲染的时刻与上一次渲染间隔（ms），供帧率闸门与自适应分辨率使用。 */
  private lastRenderAt = 0
  private prevRenderMs = 0
  private frameEma = 0
  private adaptSamples = 0

  /**
   * v1.18.20：帧率上限闸门。
   *
   * 背景：Xiaomi Pad 5 Pro 这类 120Hz 平板，rAF 每秒索要 120 帧，而单帧在
   * 2560×1600 上要画 370 万像素（4x MSAA），GPU 喂不饱，帧率被拖到 30fps 以下
   * 且抖动。锁到 60 后每帧预算翻倍，观感是「稳定 60」而不是「抖动的 45」。
   *
   * 物理推进在闸门之外按真实 dt 走，球速与手感完全不变；只跳过重复的绘制。
   */
  private shouldRenderNow(timestamp: number): boolean {
    const cap = Settings.get().fpsCap
    if (!cap || cap <= 0) {
      this.prevRenderMs = this.lastRenderAt ? timestamp - this.lastRenderAt : 0
      this.lastRenderAt = timestamp
      return true
    }
    const interval = 1000 / cap
    // 留 1.5ms 容差：120Hz 屏上 1000/60 = 16.67，而 rAF 实际间隔在 16.6/16.7
    // 之间交替，不留容差会把本该渲染的帧判掉一半，直接掉成 40fps。
    if (this.lastRenderAt === 0 || timestamp - this.lastRenderAt >= interval - 1.5) {
      this.prevRenderMs = this.lastRenderAt ? timestamp - this.lastRenderAt : 0
      this.lastRenderAt = timestamp
      return true
    }
    return false
  }

  /**
   * v1.18.20：设置面板（help.html iframe）实时下发的运行时配置。
   *
   * 帧率上限与画质档位都当场生效（画质档位里的抗锯齿是上下文属性，需重开
   * 对局才生效，其余杠杆即时套用，见 View.applyQuality）。
   */
  applyRuntimeSettings(patch: {
    fpsCap?: number
    lod?: number
    aimSensitivity?: number
    controlScheme?: "classic" | "immersive"
  }): void {
    if (patch.controlScheme === "classic" || patch.controlScheme === "immersive") {
      Settings.set("controlScheme", patch.controlScheme)
      applyControlSchemeAttr()
      if (patch.controlScheme !== "immersive") {
        setShotCinema(false)
        const cam = this.view?.camera
        if (cam?.isShotView()) cam.exitShotView()
      }
    }
    if (typeof patch.fpsCap === "number") {
      Settings.set("fpsCap", patch.fpsCap)
      // 换档后清掉平滑值，避免用旧档位的 EMA 立刻触发一次误降档
      this.resetAdaptiveState()
    }
    if (typeof patch.aimSensitivity === "number" && Number.isFinite(patch.aimSensitivity)) {
      this.keyboard?.applySensitivity(patch.aimSensitivity)
    }
    if (typeof patch.lod === "number" && Number.isFinite(patch.lod)) {
      const next = Math.min(5, Math.max(0, Math.round(patch.lod)))
      if (next !== Settings.lod()) {
        // 用户/浮层显式改档位：同时作废会话内的自动降档覆盖值
        Settings.set("lod", next as QualityLevel)
        this.view.applyQuality()
        this.resetAdaptiveState()
      }
    }
  }

  /** 清空自适应分辨率的采样与试探状态（换档 / 场景切换后重新开始观测）。 */
  private resetAdaptiveState(): void {
    this.frameEma = 0
    this.adaptSamples = 0
    this.lastRenderAt = 0
    this.probing = false
    this.probeCooldown = 4
    this.probeBackoff = 4
    this.scaleLimit = Infinity
  }

  /**
   * v1.18.20：自适应分辨率。
   *
   * 观测量是「实际渲染间隔」：持续超过目标帧时长的 1.22 倍就降 7% 像素比，
   * 用 20 帧的滚动均值 + 1.5% 死区抑制抖动（像素比每变一次都要重分配绘制缓冲）。
   *
   * ## 回升为什么必须改成「试探 + 退避」
   *
   * 旧实现要求间隔低于目标 0.85 倍才升档，但帧率闸门（shouldRenderNow）保证
   * 渲染间隔恒 ≥ 1000/cap − 1.5ms：60fps 下是 15.2ms，而升档门槛是 14.2ms
   * —— **升档分支永远不成立**，分辨率只降不升，掉一次帧就永久变糊。
   *
   * 现在：间隔紧贴闸门（≤ 目标 1.06 倍，说明已经跑满帧率闸门）且冷却期满，
   * 就试探性 +4%；一旦试探后掉帧立刻回退，把该档位记为上限，并让冷却时间
   * 指数退避（4 → 8 → … → 64 个采样窗口），避免画质来回呼吸。
   *
   * 像素比触底仍持续掉帧时自动降一档画质（见 autoDowngradeLod）。
   */
  private adaptResolution() {
    const renderer = this.view.getRenderer()
    if (!renderer) return
    const gap = this.prevRenderMs
    // 首帧、切后台回来、切场景的异常长帧不参与采样，避免误降档
    if (!gap || gap < 4 || gap > 200) return
    const cap = Settings.get().fpsCap
    // 不限帧时「渲染间隔」等于 GPU 实际耗时，空闲时会被误判成「有余量」而反复抬升，
    // 形成分辨率呼吸。这种情况下不参与自适应，直接用像素预算给的初始值。
    if (!cap || cap <= 0) return
    // 布景异步加载期间帧时间没有参考价值（GLB 解码会挤占主线程），暂停采样
    if (this.view.isSceneLoading()) {
      this.adaptSamples = 0
      return
    }
    const target = 1000 / cap
    this.frameEma = this.frameEma === 0 ? gap : this.frameEma * 0.8 + gap * 0.2
    if (++this.adaptSamples < 20) return
    this.adaptSamples = 0
    const scale = getRenderScale()
    if (this.frameEma > target * 1.22) {
      if (this.probing) {
        // 试探失败：这一档带不动，记为上限并拉长下次试探的冷却
        this.scaleLimit = scale - 0.02
        this.probeBackoff = Math.min(this.probeBackoff * 2, 64)
      }
      this.probing = false
      this.probeCooldown = this.probeBackoff
      if (!applyRenderScale(renderer, scale - 0.07)) {
        // 已到下限仍持续掉帧 → 降一档画质
        this.autoDowngradeLod()
      }
      this.frameEma = target
      return
    }
    if (this.frameEma <= target * 1.06) {
      // 达标（跑满帧率闸门）：试探成功，冷却期满后允许再往上试一档
      this.probing = false
      if (--this.probeCooldown <= 0 && scale + 0.04 <= this.scaleLimit) {
        if (applyRenderScale(renderer, scale + 0.04)) {
          this.probing = true
          this.probeCooldown = this.probeBackoff
        }
      }
      this.frameEma = target
    }
  }

  /**
   * 渲染分辨率已触底仍持续掉帧：降一档画质。
   *
   * 只降不升，且只在本局有效（Settings.setLodOverride 不落盘）—— 下次启动仍按
   * 用户/自动分级给出的档位来，避免一次偶然卡顿永久改掉存档。
   */
  private autoDowngradeLod(): void {
    const lod = Settings.lod()
    if (lod <= 0) return
    Settings.setLodOverride(lod - 1)
    this.view.applyQuality()
    this.resetAdaptiveState()
  }

  /** 试探升档相关状态（见 adaptResolution）。 */
  private probing = false
  private probeCooldown = 4
  private probeBackoff = 4
  /** 已知带不动的渲染缩放上限（试探失败后记录，防止再试回去）。 */
  private scaleLimit = Infinity

  lastEventTime = performance.now()

  /**
   * P0（v2.4.5）：切后台 / 锁屏期间 rAF 停摆，回到前台第一帧的 timestamp 与
   * this.last 可能相差几分钟。物理步长 1/512s，若按真实 dt 补步会在一帧内
   * 跑几十万次 table.advance → 主线程卡死甚至 ANR。这里在可见性变化时把
   * 时钟对齐到当前时刻（与 rAF timestamp 同基准）。
   */
  private onVisibilityChange = () => {
    this.last = performance.now()
  }

  animate(timestamp: number): void {
    // v1.4.8：teardown 后不再调度下一帧 —— 退出主菜单时必须停掉渲染循环，
    // 否则页面若被 bfcache 保留，rAF 仍会持续唤醒并占用主线程（真机表现为
    // 「退出后卡几秒」）。
    if (this.tornDown) return
    // 关键：先调度下一帧，再执行业务。否则一旦本帧 render()/物理/相机更新
    // 抛出未捕获异常，requestAnimationFrame 就不会再被调用，动画循环永久死亡，
    // 画面冻结为黑屏。先调度可保证任何单帧异常都不会中断渲染循环。
    requestAnimationFrame((t) => {
      this.animate(t)
    })

    try {
      // P0（v2.4.5）：单帧 dt 上限 0.1s（约 51 个物理子步）。切后台、锁屏、
      // 断点调试或首帧时间戳异常时，真实 dt 可达几分钟，不钳制会卡死/ANR。
      // 同时先推进 this.last 再 advance：即使 advance 抛错，时钟也不会停在
      // 旧值上导致下一帧 dt 越滚越大。
      const rawDt = (timestamp - this.last) / 1000
      const dt = Math.min(Math.max(rawDt, 0), 0.1)
      this.last = timestamp
      this.advance(dt)
      this.processEvents()
      const needsRender =
        timestamp < this.lastEventTime + Container.IDLE_RENDER_MS ||
        !this.table.allStationary() ||
        this.view.sizeChanged() ||
        // 画面仍有持续变化（相机插值 / 球杆待机摆动 / 粒子 / 场景切换请求）
        this.view.isAnimating() ||
        this.particles?.isActive() ||
        this.view.consumeRenderRequest()
      if (needsRender && this.shouldRenderNow(timestamp)) {
        this.view.render()
        this.adaptResolution()
      }
      // 电脑对战每回合倒计时（仅 vs 电脑 + 配置了 timer 时生效）
      if (this.turnTimer.enabled()) {
        const r = this.turnTimer.tick(dt)
        if (r.justExpired) {
          this.notification.show(
            {
              type: "Info",
              title: "本回合超时",
              subtext: "系统判本局负",
              duration: 2200,
            },
            0,
            {}
          )
          this.eventQueue.push(new ConcedeEvent())
        }
      }
    } catch (e) {
      // 单帧异常不应中断循环（否则会表现为「永久黑屏」）。
      // 错误仅打印到 console（v1.1.28 已移除诊断浮层）。
      const msg = e instanceof Error ? e.message : String(e)
      console.error("animate loop error:", msg, e)
    }
  }

  updateLastShot() {
    const snapshot = ExportUtils.captureSnapshot(this.table)
    this.lastShotInit = snapshot.init
    this.lastShotData = snapshot.shot
  }

  /**
   * v1.4.6 引入、v1.4.9 收敛：游戏卸载（返回主菜单 / 关闭页面）时的统一清理。
   * 只做**零成本**的纯 JS 清理（停渲染循环 + 关 AudioContext）；
   * WebGL 资源一律交给浏览器随导航回收 —— 真机实测手动 dispose 会同步阻塞
   * 主线程约 3.5 秒（GPU 驱动删纹理），根因与数据见方法内注释。
   */
  teardown() {
    // v1.4.9：teardown 收敛为**纯 JS 轻量清理**，绝不做任何 WebGL 释放。
    //
    // 血泪教训（真机录屏逐帧分析，两次退出都精确冻结 3.5s）：
    //   v1.4.7 加了 renderer.dispose()、v1.4.8 又加了场景 geometry/material/
    //   texture 递归释放 —— 在 headless（swiftshader 软件渲染）下这些删除是
    //   空操作（实测 1~6ms），但**真机 GPU 驱动同步删除几十张 1024² 运行时
    //   纹理需要约 3.5 秒**，且阻塞主线程 —— 用户点「返回主菜单」后画面
    //   冻住 3.5 秒才跳转，「严重影响游戏体验」。
    //
    // 为什么可以不做：退出走 location.replace() 整页导航（v1.4.8 已改），
    // 浏览器随后会回收整个文档 —— 包括 WebGL context 与其全部 GPU 资源。
    // 手动 dispose 与浏览器回收做的是同一件事，只会把回收成本从「导航的
    // 后台阶段」提前到「点击响应路径」上，让用户白白多等 3.5 秒。
    // 累积问题由 replace 防住（旧文档可被回收），而不是靠手动释放。
    //
    // 这里只保留两件**零成本**且有益的事：
    //   1. tornDown = true 停掉渲染循环（页面被保留时 rAF 不再唤醒主线程）；
    //   2. 关闭 AudioContext（纯 JS 层操作，无 GPU 参与）。
    this.tornDown = true
    try {
      document.removeEventListener("visibilitychange", this.onVisibilityChange)
    } catch (e) {}
    try {
      const actx = (this.sound as any)?.actx
      if (actx && typeof actx.close === "function" && actx.state !== "closed") {
        actx.close()
      }
    } catch (e) {}
  }

  updateController(controller: Controller) {
    this.wasReplay = this.wasReplay || controller instanceof Replay
    if (controller !== this.controller) {
      // a     const playerName = Session.getInstance().playername
      // b     this.log(`${playerName}: Transition to ${controller.name}`)
      this.controller = controller
      // v2.14.0：沉浸模式击球运镜 + HUD 收放（经典模式为空操作）
      this.applyShotPresentation(controller)
      const active = this.inferActivePlayer(controller)
      if (
        active !== 0 ||
        controller instanceof Init ||
        controller instanceof End
      ) {
        this.setHudActivePlayer(active)
      }
      // 离线版：分享/图解/分析都依赖外部网站，一律隐藏
      this.menu?.setShareVisible(false)
      this.menu?.setDiagramVisible(false)
      this.menu?.setAnalysisVisible(false)
      // 人机对战时允许认输，练习和回放模式不需要
      this.menu?.setConcedeVisible(Session.isBotMode() && !this.replayMode)
      // 离线版没有聊天对象
      this.comment?.setVisible(false)

      this.controller.onFirst()

      // 电脑对战每回合倒计时：根据 controller 启停
      this.applyTurnTimerForController(controller)
    }
  }

  /**
   * v2.14.0：沉浸操作方式下的「击球运镜 + HUD 收放」。
   *
   * 击球阶段（PlayShot 本机出杆 / WatchShot 电脑或对手出杆）：
   *   body.shot-cinema 收起操作层，相机切入 3/4 俯视运镜机位；
   * 离开击球阶段：撤掉 shot-cinema；若仍停在运镜机位则退回瞄准机位
   *   （真正的机位落点由目标控制器自己决定：Aim=杆后、WatchAim=俯视、PlaceBall=俯视）。
   * 经典模式直接清掉可能残留的状态类，不做任何镜头干预。
   */
  private applyShotPresentation(controller: Controller) {
    const shooting =
      controller instanceof PlayShot || controller instanceof WatchShot
    const camera = this.view?.camera
    // v2.16.0：开始击球时退出「释放视角」（经典 / 沉浸都生效），
    // 否则出杆后会被观察机位钉住、镜头不跟随球。
    if (shooting && camera?.isLookView()) camera.exitLookView()
    // v2.18.5：击球运镜（3/4 俯视推镜 + 球停切回）经典 / 沉浸统一生效；
    // 仅「击球时收起操作层」仍只属于沉浸模式。
    if (isImmersiveScheme()) setShotCinema(shooting)
    else setShotCinema(false)
    if (!camera) return
    if (shooting) {
      camera.enterShotView()
    } else if (camera.isShotView()) {
      camera.exitShotView()
    }
  }

  /**
   * 当 controller 是「玩家在打」的阶段时启动倒计时，其它阶段停止。
   * 玩家回合包括 Aim（瞄准 / 击球）与 PlaceBall（自由球摆位）。
   */
  private applyTurnTimerForController(controller: Controller) {
    if (!this.turnTimer.enabled()) {
      this.turnTimer.stop()
      this.wasPlayerTurn = false
      return
    }
    const isPlayerTurn =
      controller instanceof Aim ||
      controller instanceof PlaceBall ||
      (controller as any).constructor?.name === "Aim"
    if (isPlayerTurn && !this.wasPlayerTurn) {
      this.turnTimer.start()
      this.wasPlayerTurn = true
    } else if (!isPlayerTurn && this.wasPlayerTurn) {
      this.turnTimer.stop()
      this.wasPlayerTurn = false
    }
  }
}
