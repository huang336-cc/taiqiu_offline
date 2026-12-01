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
import { encodeBallState, FRAME_MS } from "./ReplayTimeline"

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
        pots.push({
          localFrame: f,
          ballIdx: b,
          ballLabel: meta.label,
          ballColor: meta.color,
          striped: meta.striped,
        })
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
    }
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
  }
}
