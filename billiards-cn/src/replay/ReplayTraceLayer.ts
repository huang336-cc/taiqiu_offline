/**
 * v1.10.0 回放重写：轨迹层。
 *
 * 从 ReplayTimeline 的帧数据重建轨迹，与球位同源（同一份帧数组），因此
 * 前进/倒退/跨杆跳转都正确。不再依赖实时 table.advance 逐点累积。
 *
 * - 当前杆：从杆首帧到游标帧逐帧写入 ballmesh.trace（量色实线）。
 * - 已完成杆：用半透明 ghost Line 一次性绘制（仿 Trace.freeze），挂在 scene。
 */
import { BufferGeometry, BufferAttribute, Line, LineBasicMaterial, Vector3 } from "three"
import { ReplayTimeline } from "./ReplayTimeline"
import { Table } from "../model/table"

const GHOST_OPACITY = 0.1
/** 轨迹抽稀：帧数据 60fps，逐点画太密，按此步长取样。 */
const TRACE_STEP = 2

export class ReplayTraceLayer {
  private readonly table: Table
  private readonly scene: { add: (o: any) => void; remove: (o: any) => void }
  private ghosts: Line[] = []
  private readonly vel = new Vector3()
  private readonly prev = new Vector3()
  private readonly cur = new Vector3()

  /**
   * v1.18.0 增量绘制状态：记录当前轨迹画到哪一杆的哪一帧。
   * 同杆、光标单调前进且步长连续时只在末尾追加新点；否则全量重建。
   * 这是回放卡顿的根治点——旧版每帧从杆首重画整杆轨迹，越播越慢（O(n²)）。
   */
  private lastShot: ReplayTimeline["shots"][number] | null = null
  private lastFrame = -1

  constructor(table: Table, scene: { add: (o: any) => void; remove: (o: any) => void }) {
    this.table = table
    this.scene = scene
  }

  /** 清空所有轨迹（进入回放/重建前调用）。 */
  reset() {
    this.clearGhosts()
    for (const ball of this.table.balls) {
      ball.ballmesh?.trace.reset()
    }
    this.lastShot = null
    this.lastFrame = -1
  }

  private clearGhosts() {
    for (const g of this.ghosts) {
      this.scene.remove(g)
      const geo = g.geometry as BufferGeometry
      geo.dispose?.()
      const mat = g.material as LineBasicMaterial
      mat.dispose?.()
    }
    this.ghosts = []
  }

  /**
   * 按游标帧同步轨迹：当前杆画到 cursorFrame。
   *
   * v1.18.0 性能重构——增量绘制：
   * - 同杆、光标单调前进、且步长连续（≤ TRACE_STEP+1 帧）→ 只在现有轨迹末尾
   *   追加新增采样点。回放数据 60fps、轨迹抽稀步长 2，正常播放每帧最多新增
   *   1 个点，从 O(n²) 全量重画降为 O(1) 追加。
   * - seek / 跨杆 / 倒退 / 步长跳变 → 回退为全量重建，保证任意跳转后轨迹正确。
   *
   * @param prelocated 可选的预定位结果（FramePlayer 已 locate 过，复用避免二次遍历）。
   */
  rebuild(
    timeline: ReplayTimeline,
    cursorFrame: number,
    prelocated?: { shot: ReplayTimeline["shots"][number]; localFrame: number } | null
  ) {
    const f = timeline.clampFrame(cursorFrame)
    const loc = prelocated ?? timeline.locate(f)
    if (!loc) return
    const localFrame = Math.min(loc.localFrame, loc.shot.frameCount - 1)

    // 增量追加：同杆 + 前进。appendShotLive 会按采样步长补齐 (lastFrame, localFrame]
    // 之间的所有采样点，因此高倍速一下前进多帧也不会漏点；跨杆/倒退才需全量重建。
    if (this.lastShot === loc.shot && localFrame > this.lastFrame) {
      this.appendShotLive(loc.shot, this.lastFrame, localFrame)
      this.lastFrame = localFrame
      return
    }

    // 全量重建：seek / 跨杆 / 倒退 / 首帧。
    // 关键：必须先让 trace.line.visible=true —— Trace.addTrace/forceTrace 内部
    // 见到 visible=false 会直接 return，若放在绘制之后首帧轨迹会全部丢失。
    for (const ball of this.table.balls) {
      if (ball.ballmesh) {
        ball.ballmesh.trace.line.visible = true
        ball.ballmesh.trace.reset()
      }
    }
    this.clearGhosts()

    // v1.10.1：只画当前杆到游标帧，不叠加历史 ghost（台面避免十几条交错暗线）。
    this.drawShotLive(loc.shot, localFrame)
    this.lastShot = loc.shot
    this.lastFrame = localFrame
  }

  /**
   * 增量追加：把 (fromFrame, toFrame] 区间的新采样点画到现有轨迹末尾，
   * 不 reset、不重画历史点。间距/曲率逻辑与 drawShotLive 完全一致，
   * 但因为复用了 Trace 内部 lastPos/lastVel，无需从头累积。
   */
  private appendShotLive(
    shot: ReplayTimeline["shots"][number],
    fromFrame: number,
    toFrame: number
  ) {
    const n = this.table.balls.length
    // 采样点落在 TRACE_STEP 的整数倍上；从上一个取整采样点之后开始，避免漏点/重点。
    const start = Math.floor(fromFrame / TRACE_STEP) * TRACE_STEP + TRACE_STEP
    for (let fr = start; fr <= toFrame; fr += TRACE_STEP) {
      for (let b = 0; b < n; b++) {
        const trace = this.table.balls[b]?.ballmesh?.trace
        if (!trace) continue
        const curBase = (fr * n + b) * 3
        const prevBase = ((fr - TRACE_STEP) * n + b) * 3
        this.cur.set(shot.pos[curBase], shot.pos[curBase + 1], shot.pos[curBase + 2])
        this.prev.set(shot.pos[prevBase], shot.pos[prevBase + 1], shot.pos[prevBase + 2])
        this.vel.copy(this.cur).sub(this.prev)
        if (this.vel.lengthSq() > 1e-12) trace.addTrace(this.cur, this.vel)
      }
    }
  }

  /** 当前杆活动轨迹：杆首 → 游标帧，用 ballmesh.trace 原生绘制（带曲率优化）。 */
  private drawShotLive(shot: ReplayTimeline["shots"][number], toLocalFrame: number) {
    const n = this.table.balls.length
    const last = Math.min(toLocalFrame, shot.frameCount - 1)
    for (let b = 0; b < n; b++) {
      const trace = this.table.balls[b]?.ballmesh?.trace
      if (!trace) continue
      // 起点强制落一个点（forceTrace 忽略 vel=0）
      const b0 = b * 3
      this.cur.set(shot.pos[b0], shot.pos[b0 + 1], shot.pos[b0 + 2])
      trace.forceTrace(this.cur)
      for (let fr = TRACE_STEP; fr <= last; fr += TRACE_STEP) {
        const curBase = (fr * n + b) * 3
        const prevBase = ((fr - TRACE_STEP) * n + b) * 3
        this.cur.set(
          shot.pos[curBase],
          shot.pos[curBase + 1],
          shot.pos[curBase + 2]
        )
        this.prev.set(
          shot.pos[prevBase],
          shot.pos[prevBase + 1],
          shot.pos[prevBase + 2]
        )
        // 速度用相邻采样帧位移反推，方向正确即可（Trace 只用它算曲率/间距）。
        this.vel.copy(this.cur).sub(this.prev)
        if (this.vel.lengthSq() > 1e-12) {
          trace.addTrace(this.cur, this.vel)
        }
      }
    }
  }

  /** 已完成杆 ghost：整杆轨迹画成一条半透明 Line。 */
  private drawShotGhost(timeline: ReplayTimeline, shot: ReplayTimeline["shots"][number]) {
    const n = this.table.balls.length
    for (let b = 0; b < n; b++) {
      const pts: number[] = []
      for (let fr = 0; fr < shot.frameCount; fr += TRACE_STEP) {
        const base = (fr * n + b) * 3
        pts.push(shot.pos[base], shot.pos[base + 1], shot.pos[base + 2])
      }
      if (pts.length < 6) continue
      const geo = new BufferGeometry()
      geo.setAttribute("position", new BufferAttribute(new Float32Array(pts), 3))
      const mat = new LineBasicMaterial({
        color: this.table.balls[b].ballmesh?.trace?.line
          ? (this.table.balls[b].ballmesh!.trace.line.material as LineBasicMaterial).color
          : 0xffffff,
        opacity: GHOST_OPACITY,
        transparent: true,
      })
      const line = new Line(geo, mat)
      this.scene.add(line)
      this.ghosts.push(line)
    }
  }

  /** 退出回放：移除全部 ghost。 */
  dispose() {
    this.clearGhosts()
  }
}
