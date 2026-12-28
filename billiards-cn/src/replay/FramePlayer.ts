/**
 * v1.10.0 回放重写：帧播放器（查表渲染的心脏）。
 *
 * 职责：
 * - 维护时间光标 cursorMs、倍速档位、播放/暂停、播放结束状态；
 * - 每帧由 container 的 replayFrameDriver 旁路调用 tick(dtSec)，推进光标；
 * - 按光标查表，把该帧所有球位/状态写入 Ball 与 mesh，更新球杆、比分、轨迹。
 *
 * 核心保证：全程不调用 table.advance / table.hit —— 不做任何物理重跑，
 * 因此 seek/拖动/倒退都只是「换一个帧号查表」，不可能瞬移或错位。
 */
import { Vector3 } from "three"
import { decodeBallState, ReplayTimeline, FRAME_MS } from "./ReplayTimeline"
import { ReplayTraceLayer } from "./ReplayTraceLayer"
import { State } from "../model/ball"

export const REPLAY_SPEEDS = [1, 2, 4] as const
export type ReplaySpeed = (typeof REPLAY_SPEEDS)[number]

/** FramePlayer 需要的最小 container 接口（结构类型，便于解耦与测试）。 */
export interface FramePlayerHost {
  table: any // Table：balls / cue / cueball / showTraces
  view: any // View：camera
  updateScoreHud: (
    p1: number,
    p2: number,
    b: number,
    active?: 0 | 1 | 2
  ) => void
  /**
   * v2.0.17：回放时钟随进度更新。参数是当前播放帧对应的对局时间（秒），
   * 由 FramePlayer 每帧从 cursorMs 换算后回调。未注入时静默跳过。
   */
  updateReplayClock?: (seconds: number) => void
  /**
   * v1.10.2：回放比分栏彩色进球球渲染（纯查表）。参数已是 HUD 显示列顺序，
   * 来自录制时 HUD 的真实球色快照，与数字比分完全同源同帧。
   */
  updateReplayPocketedBalls: (
    p1Balls: Array<{ label: number; color: string; striped: boolean }>,
    p2Balls: Array<{ label: number; color: string; striped: boolean }>
  ) => void
  /**
   * v1.18.19：落袋回球动画（网兜 → 金色斜通道 → 集球盘）。
   * 只暴露三个方法，避免播放器直接依赖渲染层实现。
   */
  ballReturn?: FramePlayerBallReturn
  /**
   * v2.0.11：回放音效回调。只在连续前进播放时按帧触发，seek/倒退/首帧不触发。
   * 未注入（老调用方/测试）时静默跳过，不影响回放。
   */
  playSfx?: (typeCode: number, speed: number, x: number, y: number) => void
}

/** BallReturn 在回放中需要的最小接口。 */
export interface FramePlayerBallReturn {
  update: (dt: number, balls: any[], replayMode: boolean) => boolean
  registerFromReplay: (
    ball: any,
    at?: { x: number; y: number; z: number }
  ) => boolean
  /** v2.1.10：该球是否已由代理球接管（决定原 mesh 在 Falling 阶段是否隐藏）。 */
  hasAnim?: (ball: any) => boolean
  resetReplay: () => void
  /** seek 后把「当前帧已在袋里」的球静态摆进集球盘 */
  syncTraySnapshot: (balls: any[]) => void
}

export class FramePlayer {
  private readonly timeline: ReplayTimeline
  private readonly host: FramePlayerHost
  private readonly traceLayer: ReplayTraceLayer
  private readonly pos = new Vector3()

  /** 时间光标（ms）。 */
  cursorMs = 0
  /** 当前倍速档位下标。 */
  speedIndex = 0
  /** 用户是否暂停。 */
  paused = false
  /** 是否已播放到末尾。 */
  finished = false
  /**
   * 片段播放区间终点（ms）。非 null 时播放到该时刻自动暂停，
   * 用于「点击左侧片段只播放这一杆：从击球到所有球停止」。
   * 拖动进度条 / 跳帧会清掉它，恢复整局自由播放。
   */
  private clipEndMs: number | null = null

  /**
   * v1.18.0 性能：上一帧实际渲染的全局帧号。渲染循环可能远高于回放帧率
   * （60fps 数据 + 设备可能 120fps 渲染），同一帧号重复渲染毫无视觉变化，
   * 却会重复执行「全量球位写入 + 轨迹重建 + HUD 重建」。去重后同一帧只渲染一次。
   */
  private lastRenderedFrame = -1

  /**
   * v1.18.19：上一渲染帧每颗球的编码状态与位置。
   * 用途只有一个 —— 判断「这一帧是不是刚跨过某颗球的入袋帧」，
   * 从而只在那一下触发一次回球动画（seek/倒退不触发）。
   */
  private prevStates: number[] = []
  private prevPos: Vector3[] = []

  constructor(
    timeline: ReplayTimeline,
    host: FramePlayerHost,
    traceLayer: ReplayTraceLayer
  ) {
    this.timeline = timeline
    this.host = host
    this.traceLayer = traceLayer
    this.renderAtCursor()
  }

  get speed(): ReplaySpeed {
    return REPLAY_SPEEDS[this.speedIndex]
  }

  get speedLabel(): string {
    return `${this.speed}x`
  }

  /** 循环切换倍速，返回新标签。 */
  cycleSpeed(): string {
    this.speedIndex = (this.speedIndex + 1) % REPLAY_SPEEDS.length
    return this.speedLabel
  }

  /** 切换暂停，返回是否处于暂停。 */
  togglePause(): boolean {
    this.paused = !this.paused
    return this.paused
  }

  /**
   * 每帧推进（由 container.replayFrameDriver 调用）。
   * @param dtSec 距上一帧的秒数
   */
  tick(dtSec: number) {
    const dt = Number.isFinite(dtSec) ? Math.max(0, Math.min(dtSec, 0.1)) : 0
    const balls = this.host.table?.balls ?? []
    if (this.paused) {
      // v1.18.19：播放到末尾自动停顿（finished）时，让还在金色通道里的球把
      // 最后一段走完、落进集球盘 —— 否则最后一颗进球会永远卡在管子中间。
      // 用户手动暂停（paused && !finished）仍然完全冻结。
      if (this.finished) this.host.ballReturn?.update(dt, balls, true)
      return
    }
    this.cursorMs += dt * 1000 * this.speed
    const total = this.timeline.totalMs
    // 片段模式：播到本杆末帧（所有球停止）即停住，不串到下一杆。
    if (this.clipEndMs !== null && this.cursorMs >= this.clipEndMs) {
      this.cursorMs = Math.min(this.clipEndMs, total)
      this.clipEndMs = null
      this.paused = true
      this.renderAtCursor()
      this.host.ballReturn?.update(dt * this.speed, balls, true)
      return
    }
    if (this.cursorMs >= total) {
      this.cursorMs = total
      this.finished = true
      this.paused = true
    }
    // renderAtCursor 内部按帧号去重：设备刷新率高于回放 60fps 数据时，
    // 同一帧的重复 tick 会在最前面直接返回，不做任何渲染。
    this.renderAtCursor()

    // v1.18.19：落袋回球动画跟回放时间轴走 —— 2x/4x 时球滚得一样快，暂停时
    // 整段冻结（不会出现「画面停在入袋帧、球却自己飘进集球盘」）。
    // container 的对局帧钩子在回放模式下已让位，这里不会重复推进。
    this.host.ballReturn?.update(dt * this.speed, balls, true)
  }

  /** 跳到进度条比例 [0,1]，并定格（暂停）。 */
  seekFraction(frac: number) {
    const f = Math.max(0, Math.min(1, Number.isFinite(frac) ? frac : 0))
    this.cursorMs = f * this.timeline.totalMs
    // 用户主动拖动进度条 = 恢复整局自由浏览，解除片段播放区间。
    this.clipEndMs = null
    // v1.15.4：0.999 → 1。旧阈值把「拖到 99.9% 想看最后一小段」也判成已结束，
    // 于是松手不续播、界面看着像「拖完就停了」。只有真正拖到底才定格结尾。
    this.finished = f >= 1
    this.paused = true
    this.renderAtCursor(true) // seek 必须强制渲染：帧号可能未变但轨迹已倒退，需全量重建
  }

  /** 跳到指定进球帧（进度条进球点点击），并定格。 */
  seekFrame(globalFrame: number) {
    this.cursorMs = this.timeline.clampFrame(globalFrame) * FRAME_MS
    this.clipEndMs = null
    this.finished = false
    this.paused = true
    this.renderAtCursor(true) // 跳帧可能倒退，强制全量重建轨迹
  }

  /**
   * 播放单个击球片段：从本杆第一帧播到最后一帧后自动暂停。
   * @param startFrame 片段起始全局帧（含）
   * @param endFrameExclusive 片段结束全局帧（不含，即下一杆起始帧）
   */
  playClip(startFrame: number, endFrameExclusive: number) {
    const start = this.timeline.clampFrame(startFrame)
    const startMs = start * FRAME_MS
    // 停在片段最后一帧本身（所有球已停），而不是下一杆的第一帧 ——
    // 这样进度条与左侧片段高亮都仍停留在本片段上。
    const lastFrame = Math.max(start, endFrameExclusive - 1)
    const endMs = lastFrame * FRAME_MS
    this.cursorMs = startMs
    this.clipEndMs = endMs
    this.finished = false
    this.paused = false
    this.renderAtCursor(true)
  }

  /** 当前光标所在全局帧号（供播放列表高亮当前片段）。 */
  get currentFrame(): number {
    return this.timeline.msToFrame(this.cursorMs)
  }

  /** 从暂停恢复播放；若已到末尾则从头重播。 */
  resume() {
    if (this.finished) {
      this.cursorMs = 0
      this.finished = false
      this.clipEndMs = null
    }
    this.paused = false
    // 从头重播时强制回到第 0 帧渲染，否则会因 lastRenderedFrame 未变而漏掉首帧
    if (this.cursorMs === 0) this.renderAtCursor(true)
  }

  /** 当前进度比例 [0,1]。 */
  get fraction(): number {
    const total = this.timeline.totalMs
    return total > 0 ? Math.max(0, Math.min(1, this.cursorMs / total)) : 0
  }

  /** 查表把当前帧渲染到 3D 场景。force=true 时忽略帧号去重（用于 seek/跳帧）。 */
  private renderAtCursor(force = false) {
    const timeline = this.timeline
    const frame = timeline.msToFrame(this.cursorMs)

    // v1.18.0 性能①：帧号去重。渲染循环（设备刷新率）常高于回放数据帧率 60fps，
    // 同一帧号被渲染多次时球位/轨迹/HUD 完全相同，此前却每次都做一遍全量重建。
    // seek / 跳帧 / 重播走 force，保证轨迹按新方向重建。
    if (!force && frame === this.lastRenderedFrame) return
    const prevFrame = this.lastRenderedFrame
    this.lastRenderedFrame = frame

    // v1.18.19：seek / 跳帧 / 从头重播一律丢掉上一帧快照，避免续播时把
    // 「本来就在袋里」的球误判成刚刚入袋、又滚一遍。已入袋球改为在球位
    // 写完之后做一次「集球盘快照」（见循环后的 syncTraySnapshot）。
    if (force) {
      this.prevStates.length = 0
    }
    // 只有连续前进跨过入袋帧才登记回球动画；倒退与首帧不登记。
    const advancing = prevFrame >= 0 && frame > prevFrame

    // v2.0.11：回放音效。只在连续前进时触发区间 (prevFrame, frame] 内的事件，
    // seek / 跳帧 / 倒退 / 从头重播（force）一律不发声，避免拖动进度条爆音。
    if (advancing && !force && this.host.playSfx) {
      try {
        const events = timeline.sfxBetween(prevFrame, frame)
        for (const e of events) {
          this.host.playSfx(e.typeCode, e.speed, e.x, e.y)
        }
      } catch (e) {
        console.warn("[replay] sfx playback failed:", (e as Error)?.message)
      }
    }

    const table = this.host.table
    const balls = table?.balls ?? []

    // v1.18.0 性能②：单次定位。原实现每个球各调 readBall + readState，
    // 二者内部都会 locate() 从后往前遍历所有杆；16 球 × 2 = 32 次遍历/帧。
    // 这里定位一次后直接从杆的 TypedArray 取值，语义与 readBall/readState 完全一致。
    const loc = timeline.locate(frame)
    const shot = loc?.shot
    const lf = loc?.localFrame ?? 0
    const ballCount = timeline.ballCount

    // 1) 写球位与状态（不调 table.advance；直接写 Ball + mesh）。
    // canHook：连续前进 + 上一帧已把这批球都采样过（首帧 / seek 后不成立）。
    const trackCount = Math.min(balls.length, ballCount)
    const canHook = advancing && this.prevStates.length >= trackCount
    for (let i = 0; i < balls.length; i++) {
      const ball = balls[i]
      let visible = false
      if (shot && i < ballCount) {
        const base = (lf * ballCount + i) * 3
        this.pos.set(shot.pos[base], shot.pos[base + 1], shot.pos[base + 2])
        const code = shot.state[lf * ballCount + i]
        const decoded = decodeBallState(code)
        ball.state = decoded.state
        ball.offTable = decoded.offTable

        // v1.18.19：刚跨过入袋帧 → 播「网兜 → 金色斜通道 → 发夹弯 → 落球口 → 集球盘」。
        // 袋口用**上一帧**的球位匹配：入袋这一帧球已在网兜里，按它就近匹配会
        // 偏到邻袋（尤其中袋与底袋只差 0.3m）。
        // v2.1.10：从 State.Falling 就开始登记代理球并隐藏原 mesh，由代理球完成
        // 唯一一次连续下落 —— 避免「物理球先掉一半 → 隐藏 → 代理球从袋口再掉一次」。
        // 若录像里没有 Falling 帧（旧数据/采样跳过），在 InPocket 帧兜底登记。
        const inHole =
          decoded.state === State.Falling || decoded.state === State.InPocket
        if (canHook && inHole && !decoded.offTable) {
          this.host.ballReturn?.registerFromReplay(ball, this.prevPos[i])
        }
        const proxyOwnsFall =
          decoded.state === State.InPocket ||
          (decoded.state === State.Falling &&
            canHook &&
            !!this.host.ballReturn?.hasAnim?.(ball))
        visible = !decoded.offTable && !proxyOwnsFall

        this.prevStates[i] = code
        const pv = this.prevPos[i] ?? (this.prevPos[i] = new Vector3())
        pv.copy(this.pos)
      }
      ball.pos.copy(this.pos)
      const bm = ball.ballmesh
      if (bm) {
        bm.updatePosition(this.pos)
        bm.mesh.visible = visible
        bm.setShadowVisible?.(false) /* 回放阴影跟随场景，简化关闭 */
      }
    }

    // v1.18.19：seek/跳帧后，把这一帧已经在袋里的球静态补进集球盘，否则拖到
    // 中后段会「桌上少球、盘里也空」。必须放在球位/状态写入之后。
    if (force) this.host.ballReturn?.syncTraySnapshot(balls)

    // v2.0.17：回放时钟随进度变化。用当前播放帧换算成对局时间（秒），
    // 让比分栏时钟跟着进度条前进 / 拖动，而不是定格在总时长。
    if (this.host.updateReplayClock) {
      try {
        this.host.updateReplayClock((frame * FRAME_MS) / 1000)
      } catch (e) {
        console.warn("[replay] clock update failed:", (e as Error)?.message)
      }
    }

    // 2) 同步比分（查表）。
    const score = timeline.scoreAt(frame)
    if (score) {
      this.host.updateScoreHud(score.p1, score.p2, score.b, score.active)
    }

    // 2b) v1.10.2：同步比分栏彩色进球球（查表，与数字同源同帧）。
    // 正常游戏靠 updatePocketedBalls 增量归因，但回放走查表旁路拿不到那套状态；
    // 这里按帧重算「截至此刻双方进的球」，拖动/倒退永远正确。
    try {
      const pocketed = timeline.pocketedAt(frame)
      this.host.updateReplayPocketedBalls(pocketed.p1, pocketed.p2)
    } catch (e) {
      console.warn(
        "[replay] pocketed balls render failed:",
        (e as Error)?.message
      )
    }

    // 3) 轨迹：同杆前进走增量追加，仅 seek / 跨杆 / 倒退才全量重建。
    try {
      this.traceLayer.rebuild(timeline, frame, loc)
    } catch (e) {
      console.warn("[replay] trace rebuild failed:", (e as Error)?.message)
    }

    // 4) 同步球杆（同一帧数据同源，杜绝错位杆）。
    this.syncCue(frame, balls)
  }

  /**
   * 球杆同步（v1.10.1）：回放全程隐藏球杆。
   *
   * 回放的用途是看球位/轨迹/比分，球杆在这里既不承载交互，又反复出现渲染错位
   * —— 旧版 multi 轮修过"回放球杆渲染完全错误"（杆尾伸到袋口、横穿半桌、
   * 与母球不同源）。定格时用录制 aim + 当前帧母球位重建球杆，两者即便同源，
   * 挥杆动画/视觉补偿/杆长投影仍会产生突兀的巨大斜杆（实测截图确认）。
   * 最稳妥且符合"看回放"语义的做法：回放不显示球杆。退出回放时 dispose() 会
   * 恢复球杆视觉补偿，Aim 控制器接管后正常显示。
   */
  private syncCue(_frame: number, _balls: any[]) {
    try {
      const cue = this.host.table?.cue
      if (cue) cue.hideCue()
    } catch {
      /* 表现层异常不影响回放推进 */
    }
  }

  /** 退出回放：清理轨迹与球杆视觉补偿。 */
  dispose() {
    this.traceLayer.dispose()
    try {
      const cue = this.host.table?.cue
      if (cue) {
        cue.setVisualBoost(0, 1)
        cue.aimMode()
      }
    } catch {
      /* 忽略 */
    }
  }
}
