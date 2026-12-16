/**
 * v1.10.0 回放重写：时间轴数据结构与查表 API。
 *
 * 设计要点：
 * - 回放加载时把整局用无渲染 Table 逐帧重演，每帧把所有球的 x/y/z 与状态
 *   存进紧凑的 TypedArray（见 TimelineBuilder）。播放/拖动/进球跳转一律
 *   「查表」，不做任何物理重跑 —— 从根上消除旧版 seek 的浮点瞬移、球杆错位、
 *   轨迹丢失。
 * - 本文件只放数据结构与纯函数，不依赖渲染层，便于单测与 headless 构建。
 */
import { State } from "../model/ball"
import { AimEvent } from "../events/aimevent"

/** 一个渲染帧的毫秒数（60fps）。 */
export const FRAME_MS = 1000 / 60

/** State 字符串枚举 ↔ 单字节编码的映射表。 */
const STATE_ORDER: State[] = [
  State.Stationary,
  State.Rolling,
  State.Sliding,
  State.Falling,
  State.Airborne,
  State.InPocket,
]
const OFFTABLE_BIT = 0x80

export function encodeBallState(state: State, offTable: boolean): number {
  const idx = STATE_ORDER.indexOf(state)
  return (offTable ? OFFTABLE_BIT : 0) | (idx < 0 ? 0 : idx)
}

export function decodeBallState(code: number): {
  state: State
  offTable: boolean
} {
  return {
    state: STATE_ORDER[code & 0x07] ?? State.Stationary,
    offTable: (code & OFFTABLE_BIT) !== 0,
  }
}

/** 回放彩色进球球的一项（录制时快照，与正常游戏 HUD 同源）。 */
export interface ReplayPotBall {
  label: number
  color: string
  striped: boolean
}

/** 比分快照（某一帧起生效的对局比分）。 */
export interface ReplayScore {
  p1: number
  p2: number
  b: number
  active: 0 | 1 | 2
  /** 该比分从哪个全局帧开始生效。 */
  startFrame: number
  /**
   * v1.10.2：录制时快照的双方已进球序列（HUD 显示列顺序，按进球时间排序）。
   * 由 Recorder 从真实 HUD 导出，回放直接查表渲染彩色比分栏 —— 与正常游戏
   * 完全同源，不依赖会漂移的物理预演。可选：老回放数据无此字段。
   */
  p1Balls?: ReplayPotBall[]
  p2Balls?: ReplayPotBall[]
}

/** 进球标记（进度条上的可点击吸附点）。 */
export interface PotMarker {
  /** 进球发生的全局帧号。 */
  globalFrame: number
  /** 进袋球在 balls 数组中的下标。 */
  ballIdx: number
  /**
   * v1.10.2：进袋球的球号（1~15）。录制时快照，回放渲染彩色比分栏用。
   * -1 表示未知（如白球/无 label 球）。
   */
  ballLabel: number
  /**
   * v1.10.2：进袋球的颜色 hex 字符串（如 "#d9a800"）。录制时快照，
   * 使回放彩色球完全查表渲染，不依赖当前 table 的球数组顺序。
   */
  ballColor: string
  /** 进袋球是否为花色球（label > 8）。录制时快照。 */
  striped: boolean
  /** 袋口在 PocketGeometry.pocketCenters 中的下标，-1 表示未知。 */
  pocketIdx: number
  owner: "player" | "ai"
}

/**
 * v2.0.11：回放音效事件（按全局帧触发）。
 * typeCode 与 sound.ts 一致：0=Hit 1=Collision 2=Cushion 3=Pot。
 */
export interface ReplaySfxEvent {
  /** 事件发生的全局帧号。 */
  frame: number
  /** 事件类型码：0=Hit 1=Collision 2=Cushion 3=Pot。 */
  typeCode: number
  /** 碰撞速度，用于力度映射。 */
  speed: number
  /** 发声球桌面坐标（空间音频定位）。 */
  x: number
  y: number
  /** v2.1.7：发声球（ballA）在 balls 数组中的下标；老数据/未知省略。 */
  ball?: number
  /** v2.1.7：碰撞另一方（ballB）下标；非碰撞或老数据省略。 */
  ball2?: number
  /** v2.1.7：撞库库边名（Outcome.cushion）；非撞库省略。 */
  cushion?: string
}

/** 单杆的逐帧数据。 */
export interface ShotTimeline {
  /** 本杆第一帧的全局帧号。 */
  startFrame: number
  /** 本杆包含的帧数（>=1）。 */
  frameCount: number
  /** 每帧所有球的位置，布局为 frame*ballCount*3 + ball*3 + (x,y,z)。 */
  pos: Float32Array
  /** 每帧所有球的编码状态，布局为 frame*ballCount + ball。 */
  state: Uint8Array
  /** 本杆的瞄准事件快照（用于回放球杆朝向/力度/击球点）。 */
  aim: AimEvent
  /** 本杆归属。 */
  owner: "player" | "ai"
  /** 本杆物理时长（ms，供参考）。 */
  durationMs: number
  /** 本杆内的进球标记（globalFrame 已换算好）。 */
  potFrames: PotMarker[]
  /** 本杆结束后的比分快照（若该杆产生了 SCORE 事件）。 */
  scoreAfter: ReplayScore | null
  /** v2.0.11：本杆的音效事件（全局帧已换算，回放逐帧触发）。 */
  sfxEvents?: ReplaySfxEvent[]
  /** v2.1.7：本杆规则判定的犯规原因（无犯规为 null；老回放数据无此字段）。 */
  foulReason?: string | null
}

/** 保存回放时的场景/外观设置，供回放时还原（需求5）。 */
export interface ReplayVisualSettings {
  scene?: string
  skin?: string
  cueTheme?: string
  tableSkin?: string
}

/** 整局时间轴。 */
export class ReplayTimeline {
  readonly shots: ShotTimeline[]
  readonly ballCount: number
  readonly totalFrames: number
  readonly settings?: ReplayVisualSettings
  /** 全局比分快照，按 startFrame 升序。 */
  readonly scores: ReplayScore[]

  constructor(
    shots: ShotTimeline[],
    ballCount: number,
    scores: ReplayScore[] = [],
    settings?: ReplayVisualSettings
  ) {
    this.shots = shots
    this.ballCount = ballCount
    this.settings = settings
    this.scores = [...scores].sort((a, b) => a.startFrame - b.startFrame)
    let last = 0
    for (const s of shots) {
      last = Math.max(last, s.startFrame + s.frameCount)
    }
    this.totalFrames = last
  }

  get totalMs(): number {
    return this.totalFrames * FRAME_MS
  }

  /** 把帧号夹在 [0, totalFrames-1]。 */
  clampFrame(frame: number): number {
    if (!Number.isFinite(frame)) return 0
    return Math.max(0, Math.min(this.totalFrames - 1, Math.floor(frame)))
  }

  /** 把毫秒夹到合法帧号。 */
  msToFrame(ms: number): number {
    return this.clampFrame(Math.round(ms / FRAME_MS))
  }

  /** 定位某全局帧落在哪一杆，返回该杆与杆内帧下标。 */
  locate(globalFrame: number): { shot: ShotTimeline; localFrame: number } | null {
    const f = this.clampFrame(globalFrame)
    // 从后往前找（seek 多在中后段，命中更快）。
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i]
      if (f >= s.startFrame && f < s.startFrame + s.frameCount) {
        return { shot: s, localFrame: f - s.startFrame }
      }
    }
    // 落在终帧之后（理论上 clamp 后不会发生）→ 最后一杆的最后一帧。
    const last = this.shots[this.shots.length - 1]
    return last
      ? { shot: last, localFrame: last.frameCount - 1 }
      : null
  }

  /** 读某全局帧某球的位置，写入 out。返回是否可见（未在台面/落袋为 false）。 */
  readBall(
    globalFrame: number,
    ballIdx: number,
    out: { x: number; y: number; z: number }
  ): boolean {
    const loc = this.locate(globalFrame)
    if (!loc || ballIdx < 0 || ballIdx >= this.ballCount) return false
    const { shot, localFrame } = loc
    const base = (localFrame * this.ballCount + ballIdx) * 3
    out.x = shot.pos[base]
    out.y = shot.pos[base + 1]
    out.z = shot.pos[base + 2]
    const code = shot.state[localFrame * this.ballCount + ballIdx]
    const decoded = decodeBallState(code)
    return !decoded.offTable && decoded.state !== State.InPocket
  }

  /** 读某帧某球的编码状态。 */
  readState(globalFrame: number, ballIdx: number): number {
    const loc = this.locate(globalFrame)
    if (!loc || ballIdx < 0 || ballIdx >= this.ballCount) return 0
    return loc.shot.state[loc.localFrame * this.ballCount + ballIdx]
  }

  /** 取不晚于该帧的最后一份比分快照。 */
  scoreAt(globalFrame: number): ReplayScore | null {
    let result: ReplayScore | null = null
    for (const s of this.scores) {
      if (s.startFrame <= globalFrame) result = s
      else break
    }
    return result
  }

  /**
   * v2.0.11：取帧区间 (fromExclusive, toInclusive] 内触发的音效事件。
   * 回放播放器每帧推进光标后调用，只播这一帧新跨过的事件（seek/倒退时不调用）。
   */
  sfxBetween(fromExclusive: number, toInclusive: number): ReplaySfxEvent[] {
    const out: ReplaySfxEvent[] = []
    for (const s of this.shots) {
      if (!s.sfxEvents || s.sfxEvents.length === 0) continue
      // 本杆帧范围与查询区间无交集则跳过。
      if (s.startFrame + s.frameCount - 1 < fromExclusive + 1) continue
      if (s.startFrame > toInclusive) continue
      for (const e of s.sfxEvents) {
        if (e.frame > fromExclusive && e.frame <= toInclusive) out.push(e)
      }
    }
    // 同一帧可能来自不同杆（边界），按帧号稳定排序保证发声顺序。
    out.sort((a, b) => a.frame - b.frame)
    return out
  }

  /** 汇总所有进球标记（进度条吸附点）。 */
  allPotMarkers(): PotMarker[] {
    const out: PotMarker[] = []
    for (const s of this.shots) {
      out.push(...s.potFrames)
    }
    return out.sort((a, b) => a.globalFrame - b.globalFrame)
  }

  /**
   * v1.10.2：查表得到「截至某帧，双方各自已进的彩色球」。
   *
   * 完全按 globalFrame 顺序累积 potMarkers，是纯函数、无副作用 —— 无论在
   * 时间轴上来回拖动多少次，同一帧永远得到同样的结果（不存在增量 diff 的
   * 漂移问题）。这是回放比分栏能像正常游戏一样显示彩色进球球的数据基础。
   *
   * 归属按「出杆方」而非球色：与正常游戏 Hud.updatePocketedBalls 一致 ——
   * 球在出杆方的回合落袋，就记到该出杆方名下。owner==="player" 归到捕获
   * 回放一方的 HUD 主列（见 FramePlayer 的 ownerToHud 映射），ai 归另一列。
   *
   * @returns 按进球时间排序的进球列表（label/color/striped 均来自录制快照）
   */
  pocketedAt(globalFrame: number): {
    p1: ReplayPotBall[]
    p2: ReplayPotBall[]
  } {
    // 首选：录制时从真实 HUD 快照的进球序列（准确，与正常游戏同源）。
    // scoreAt 已返回「不晚于该帧的最后一份比分」，其 p1Balls/p2Balls 即为
    // 截至此刻双方已进的全部球。
    const score = this.scoreAt(globalFrame)
    if (score && (score.p1Balls || score.p2Balls)) {
      return { p1: score.p1Balls ?? [], p2: score.p2Balls ?? [] }
    }

    // 回退（老回放数据无球色快照）：用物理预演的 potMarkers。
    // 注意预演物理可能与真实对局不一致，序列可能偏少 —— 仅作兼容兜底。
    const p1: ReplayPotBall[] = []
    const p2: ReplayPotBall[] = []
    for (const m of this.allPotMarkers()) {
      if (m.globalFrame > globalFrame) break
      if (m.ballLabel < 1) continue
      const item = { label: m.ballLabel, color: m.ballColor, striped: m.striped }
      if (m.owner === "ai") p2.push(item)
      else p1.push(item)
    }
    return { p1, p2 }
  }
}
