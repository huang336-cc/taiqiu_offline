/**
 * v1.11.0 录像式回放：真实逐帧球位录制器。
 *
 * 背景 / 为什么要重做：
 *   旧回放（v1.9~v1.10）只保存「击球事件」，回放时用一台独立 Table 重演物理
 *   来重建每帧球位。重演与真实对局并不一致（实测同一局：真实进 9 球、重演
 *   只落袋 4 球），因此查表得到的球位本身就是错的 —— 拖到任何一帧都是假画面，
 *   这是层层打补丁也修不好「拖动进度条错误」的根本原因。
 *
 * 本模块的做法：
 *   真实对局推进物理的同时，按 60fps 采样每一帧所有球的 x/y/z 与状态，量化为
 *   紧凑二进制（int16 坐标 ×10000 + uint8 状态）后 base64 编码，随回放数据保存。
 *   回放时直接注入 ReplayTimeline，完全不跑物理 —— 所见即所得，拖动到任何一帧
 *   都是真实发生过的画面。
 *
 * 新杆检测：Table.hit() 会把 table.time 重置为 0。sample() 发现 time 回退即
 *   开一杆新录制并抓首帧 —— 覆盖本地出杆 / AI / 观战所有路径，无需在各控制器埋点。
 *
 * 数据量：约每帧每球 7 字节（x/y/z 各 2 + 状态 1）。一杆 10 秒 ≈ 42KB，
 *   一局 15 杆 ≈ 0.6MB（base64 后），远低于 sessionStorage 上限。
 */
import { Table } from "../model/table"
import { OutcomeType } from "../model/outcome"
import { encodeBallState, FRAME_MS } from "./ReplayTimeline"
import { PocketGeometry } from "../view/pocketgeometry"
import { clearAiDecisions } from "../network/bot/decision/diagnostic"

/**
 * v2.0.11：Outcome 类型 → 音效事件码。Proximity / OffTable 不发声，返回 -1 忽略。
 * 与 sound.ts 的 outcomeToSound 只处理 Hit/Collision/Cushion/Pot 保持一致。
 */
function sfxCode(type: string): number {
  switch (type) {
    case OutcomeType.Hit:
      return 0
    case OutcomeType.Collision:
      return 1
    case OutcomeType.Cushion:
      return 2
    case OutcomeType.Pot:
      return 3
    default:
      return -1
  }
}

const POS_SCALE = 10000

const clamp16 = (v: number): number =>
  Math.max(-32768, Math.min(32767, Math.round(v * POS_SCALE)))

export function encodeInt16Base64(arr: Int16Array): string {
  const bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength)
  let s = ""
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk) as any)
  }
  return btoa(s)
}

export function decodeInt16Base64(str: string): Int16Array {
  const s = atob(str)
  const bytes = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i)
  return new Int16Array(bytes.buffer)
}

export function encodeUint8Base64(arr: Uint8Array): string {
  let s = ""
  const chunk = 0x8000
  for (let i = 0; i < arr.length; i += chunk) {
    s += String.fromCharCode.apply(null, arr.subarray(i, i + chunk) as any)
  }
  return btoa(s)
}

export function decodeUint8Base64(str: string): Uint8Array {
  const s = atob(str)
  const bytes = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i)
  return bytes
}

/** 真实录制的一杆中某个进球（从真实 state diff 检测）。 */
export interface RecordedPot {
  /** 进袋发生的杆内帧号。 */
  localFrame: number
  /** 进袋球在 balls 数组中的下标。 */
  ballIdx: number
  /** 球号（1~15），白球为 -1。 */
  ballLabel: number
  /** 球色 hex。 */
  ballColor: string
  /** 是否花色球。 */
  striped: boolean
  /** v2.1.7：落袋袋口下标（PocketGeometry.pocketCenters），未知为 -1。 */
  pocketIdx?: number
}

/**
 * v2.0.11：录制的一杆中某个音效事件（供回放逐帧还原击球/碰撞/撞库/落袋音）。
 *
 * 回放走查表旁路、不跑物理，正常游戏的 `sound.processOutcomes(table.outcome)`
 * 那条发声链路完全跳过 —— 所以录像时必须把 outcome 事件按帧记下来，回放时
 * 才能按帧触发。字段与 Outcome 一一对应，用短名压缩体积。
 */
export interface RecordedSfx {
  /** 事件发生所在的杆内帧号。 */
  f: number
  /** 事件类型码：0=Hit 1=Collision 2=Cushion 3=Pot（Proximity/OffTable 不发声，忽略）。 */
  t: number
  /** 碰撞速度（incidentSpeed），用于力度映射。 */
  s: number
  /** 发声球在 balls 数组中的下标（用于空间音频定位）。 */
  b: number
  /** 发声球桌面坐标 x。 */
  x: number
  /** 发声球桌面坐标 y。 */
  y: number
  /** v2.1.7：碰撞另一方（Outcome.ballB）的球下标；非碰撞或未知省略。 */
  b2?: number
  /** v2.1.7：撞库的库边名称（Outcome.cushion）；非撞库省略。 */
  cu?: string
}

/** 真实录制的一杆逐帧快照。 */
export interface RecordedShot {
  /** 帧数。 */
  frameCount: number
  /** 球数。 */
  ballCount: number
  /** 采样间隔(ms)，通常等于 FRAME_MS。 */
  frameMs: number
  /** 位置：Int16 量化后 base64，布局 frame*ballCount*3 + ball*3 + (x,y,z)。 */
  posB64: string
  /** 状态：Uint8 编码后 base64，布局 frame*ballCount + ball。 */
  stateB64: string
  /** 本杆物理时长(ms)。 */
  durationMs: number
  /** 本杆的真实进球事件（state diff 检测）。 */
  pots: RecordedPot[]
  /** v2.0.11：本杆的音效事件序列（录制期从 table.outcome 抓取，回放逐帧触发）。 */
  sfx?: RecordedSfx[]
  /** v2.1.7：本杆开始时全部球的 label/color/striped 快照（完整球元数据）。 */
  meta?: Array<{ label: number; color: string; striped: boolean }>
}

interface CapturingShot {
  pos: number[]
  state: number[]
  frameCount: number
  nextSampleMs: number
  ballCount: number
  /** 本杆起始时各球的 label/color/striped 快照（用于进球归因）。 */
  meta: Array<{ label: number; color: string; striped: boolean }>
  /** 已知 offTable 的球下标集合，避免同一球重复计进球。 */
  potted: Set<number>
  /** v2.1.7：记录每颗球落袋时的袋口下标。 */
  potPocket: Map<number, number>
  /** v2.0.11：本杆累积的音效事件。 */
  sfx: RecordedSfx[]
  /** v2.0.11：当前采样帧已消费到的 outcome 下标（避免重复抓同一事件）。 */
  outcomeCursor: number
}

/**
 * 逐帧录制器。生命周期跟随 container。由 advance() 的物理循环驱动：
 * - sample(table)：每个物理子步后调用。table.time 回退（<上一采样时刻-阈值）→ 开新杆抓首帧；
 *   否则按 FRAME_MS 节流采样。
 * - end(table)：球停时调用，抓末帧并封存当前杆。
 */
export class LiveFrameRecorder {
  private cur: CapturingShot | null = null
  private shots: RecordedShot[] = []

  get count(): number {
    return this.shots.length
  }

  /** 当前是否正在录制一杆（球在运动中）。 */
  isRecording(): boolean {
    return this.cur !== null
  }

  /** 对每个物理子步采样（按 table.time 节流到 60fps）。新杆由 begin() 显式开启。 */
  sample(table: Table) {
    const c = this.cur
    if (!c) return
    const t = table?.time ?? 0
    if (t + 1e-6 < c.nextSampleMs) return
    this.capture(table)
    c.nextSampleMs += FRAME_MS
  }

  /** 出杆时显式调用：开一杆新录制并抓首帧。由 Table.hit() 的 hook 触发。 */
  begin(table: Table) {
    this.openShot(table)
  }

  /** 球停时抓末帧并封存当前杆。 */
  end(table: Table) {
    if (!this.cur) return
    this.capture(table)
    const c = this.cur
    // 从真实 state 序列 diff 出本杆所有进球。
    // 落袋球在物理里 state=InPocket（编码低 3 位 = 5），跳台出界球才是 offTable 位。
    // 两者都要算「离台」，否则落袋球会被漏掉（曾导致进度条进球点标记为空）。
    // v2.1.7：修复「已落袋的球被算成本杆进球」——录制开始时台面上早已不在
    // 台面的球（此前几杆进的）在第 0 帧就是 InPocket/offTable，旧逻辑从 0 帧
    // 开始 diff，会把它们全部记到本杆 pots（localFrame=0），导致导出数据里
    // 每杆都列出一串假进球、真实进球反而被淹没。先把第 0 帧已经不在台面的
    // 球标记为已处理，再扫描本杆真正发生的状态变化。
    for (let b = 0; b < c.ballCount; b++) {
      const code0 = c.state[b] | 0
      const inPocket0 = (code0 & 0x07) === 5 // State.InPocket
      const offTable0 = (code0 & 0x80) !== 0
      if (inPocket0 || offTable0) c.potted.add(b)
    }
    const pots: RecordedPot[] = []
    for (let f = 0; f < c.frameCount; f++) {
      for (let b = 0; b < c.ballCount; b++) {
        if (c.potted.has(b)) continue
        const code = c.state[f * c.ballCount + b]
        const inPocket = (code & 0x07) === 5 // State.InPocket
        const offTable = (code & 0x80) !== 0
        if (!inPocket && !offTable) continue
        c.potted.add(b)
        const meta = c.meta[b] ?? { label: -1, color: "#cccccc", striped: false }
        const pot: RecordedPot = {
          localFrame: f,
          ballIdx: b,
          ballLabel: meta.label,
          ballColor: meta.color,
          striped: meta.striped,
        }
        const pk = c.potPocket.get(b)
        if (pk !== undefined) pot.pocketIdx = pk
        pots.push(pot)
      }
    }
    this.shots.push({
      frameCount: c.frameCount,
      ballCount: c.ballCount,
      frameMs: FRAME_MS,
      posB64: encodeInt16Base64(Int16Array.from(c.pos)),
      stateB64: encodeUint8Base64(Uint8Array.from(c.state)),
      durationMs: table.time,
      pots,
      sfx: c.sfx,
      meta: c.meta,
    })
    this.cur = null
  }

  private openShot(table: Table) {
    const balls = table?.balls ?? []
    // 若上一杆尚未封存（异常路径），先兜底封存，避免丢帧。
    if (this.cur) this.end(table)
    const meta = balls.map((b) => {
      const label = typeof b.label === "number" ? b.label : -1
      let color = "#cccccc"
      const c: any = b.ballmesh?.color
      if (c && typeof c.getHexString === "function") color = "#" + c.getHexString()
      return { label, color, striped: label > 8 }
    })
    this.cur = {
      pos: [],
      state: [],
      frameCount: 0,
      nextSampleMs: FRAME_MS,
      ballCount: balls.length,
      meta,
      potted: new Set<number>(),
      potPocket: new Map<number, number>(),
      sfx: [],
      outcomeCursor: 0,
    }
    // 首帧：击球瞬间球位。
    this.capture(table)
  }

  private capture(table: Table) {
    const c = this.cur
    if (!c) return
    const balls = table?.balls ?? []
    for (let i = 0; i < balls.length; i++) {
      const b = balls[i]
      c.pos.push(clamp16(b.pos.x), clamp16(b.pos.y), clamp16(b.pos.z))
      c.state.push(encodeBallState(b.state, b.offTable))
      // v2.1.7：球开始落袋时把袋口对象映射成下标存下来（供导出标明进哪个袋）。
      if (!c.potPocket.has(i) && b?.pocket) {
        const centers = (PocketGeometry as any)?.pocketCenters
        if (Array.isArray(centers)) {
          const idx = centers.indexOf(b.pocket)
          if (idx >= 0) c.potPocket.set(i, idx)
        }
      }
    }
    // v2.0.11：抓取自上次采样以来新增的 outcome，按本帧帧号记成音效事件。
    // table.outcome 在一杆内累积（hit 时由 controllerbase 重置为 [Hit]），
    // 用游标只取新增部分，避免重复发声。
    const outcomes: any[] = table?.outcome ?? []
    const frame = c.frameCount
    for (let k = c.outcomeCursor; k < outcomes.length; k++) {
      const o = outcomes[k]
      const code = sfxCode(o?.type)
      if (code < 0) continue
      const ball = o?.ballA
      let ballIdx = -1
      if (ball) {
        const found = balls.indexOf(ball)
        if (found >= 0) ballIdx = found
      }
      // v2.1.7：事件帧号按 outcome.timestamp 换算，而不是统一记在采样帧上
      // （旧逻辑同一采样周期里的连撞全记成同一帧，首撞时刻对不上轨迹）。
      const ts = Number(o?.timestamp)
      const rawFrame = Number.isFinite(ts) ? Math.round(ts / FRAME_MS) : frame
      const evFrame = Math.max(0, Math.min(frame, rawFrame))
      const rec: RecordedSfx = {
        f: evFrame,
        t: code,
        s: Number(o?.incidentSpeed) || 0,
        b: ballIdx,
        x: Number(ball?.pos?.x) || 0,
        y: Number(ball?.pos?.y) || 0,
      }
      // v2.1.7：碰撞记录另一方球，撞库记录库边名，便于导出做碰撞/首撞分析。
      const ballB = o?.ballB
      if (ballB && ballB !== ball) {
        const b2 = balls.indexOf(ballB)
        if (b2 >= 0) rec.b2 = b2
      }
      if (typeof o?.cushion === "string" && o.cushion) rec.cu = o.cushion
      c.sfx.push(rec)
    }
    c.outcomeCursor = outcomes.length
    c.frameCount++
  }

  /** 取出全部录制数据（拷贝，不清空）—— 供 wholeGame 写入回放。 */
  snapshot(): RecordedShot[] {
    return this.shots.slice()
  }

  /** 新开一局时清空。 */
  reset() {
    this.cur = null
    this.shots = []
    clearAiDecisions()
  }
}
