/**
 * v1.10.0 回放重写：无渲染逐帧预计算引擎。
 *
 * 把整局事件流（init + shots）用独立 headless Table 顺序重演，按 60fps
 * 把每一帧所有球的位置/状态存进 TypedArray，产出可直接查表的 ReplayTimeline。
 * 这是「全帧预计算 + 查表渲染」架构的数据生产端 —— 播放/seek 阶段不再跑物理。
 */
import { Table } from "../model/table"
import { State } from "../model/ball"
import { Vector3 } from "three"
import { EventType } from "../events/eventtype"
import { GameEvent } from "../events/gameevent"
import { AimEvent } from "../events/aimevent"
import { ScoreEvent } from "../events/scoreevent"
import { RerackEvent } from "../events/rerackevent"
import { PlaceBallEvent } from "../events/placeballevent"
import { PocketGeometry } from "../view/pocketgeometry"
import { OutcomeType } from "../model/outcome"
import {
  ReplayTimeline,
  ShotTimeline,
  ReplayScore,
  PotMarker,
  ReplaySfxEvent,
  FRAME_MS,
  encodeBallState,
} from "./ReplayTimeline"
import {
  RecordedShot,
  decodeInt16Base64,
  decodeUint8Base64,
} from "./LiveFrameRecorder"

const MAX_STEPS_PER_SHOT = 500000
const DEPTH_GUARD = 100
/** 录像坐标量化还原系数（LiveFrameRecorder 用 ×10000 存 int16）。 */
const POS_SCALE_INV = 1 / 10000

export interface BuildResult {
  timeline: ReplayTimeline
  /** 预计算期间捕获的非致命错误（供诊断，不影响结果）。 */
  warnings: string[]
  /**
   * v1.12.0：是否使用了真实录像帧。
   * - true  = 本局所有 AIM 杆都由 v1.11.0+ 真实逐帧录像驱动，渲染所见即所得；
   * - false = 老版本回放（无 recordedShots），只能物理重演，球位/轨迹与真实
   *           对局不一致（"乱打"），比分彩球快照也可能缺失。
   * 供回放界面给出诚实提示，避免用户把老回放的数据缺陷误认为新系统的 bug。
   */
  usedRecording: boolean
}

/**
 * 构建整局时间轴。
 * @param init  开球前的短序列化球位（32 个数字 = 16 球 x,y）
 * @param shots 原始事件流（Aim/SCORE/PLACEBALL/RERACK）
 * @param makeTable 生产独立 Table 的工厂（通常 `() => rules.table()`）
 * @param step  物理步长（秒，通常 container.step）
 * @param settings 保存回放时的视觉设置快照（可选）
 */
export function buildTimeline(
  init: number[],
  shots: GameEvent[],
  makeTable: () => Table,
  step: number,
  settings?: { scene?: string; skin?: string; cueTheme?: string; tableSkin?: string },
  /**
   * v1.11.0 录像式回放：真实逐帧球位。按 AIM 事件出现顺序一一对应。
   * 提供时优先使用真实帧（零物理重演），彻底根治「重演与真实对局不一致」
   * 导致的拖动球位/轨迹错误。缺省/不匹配时回退到旧的物理重演（兼容老数据）。
   */
  recordedShots?: RecordedShot[]
): BuildResult {
  const warnings: string[] = []
  const sim = makeTable()
  /** AIM 事件游标：第 k 个 AIM 对应 recordedShots[k]。 */
  let aimCursor = 0
  const hasRecording = Array.isArray(recordedShots) && recordedShots.length > 0
  /** v1.12.0：只要有一杆落到物理重演，本局就不是「所见即所得」的真实录像回放。 */
  let usedRealFrames = hasRecording
  try {
    sim.updateFromShortSerialised(init)
  } catch (e) {
    warnings.push("init deserialise: " + (e as Error)?.message)
  }
  sim.time = 0
  sim.outcome.length = 0

  const shotTimelines: ShotTimeline[] = []
  const scores: ReplayScore[] = []
  // 全局帧游标：一杆接一杆，帧号连续。
  let globalFrameCursor = 0
  // 杆间比分状态（SCORE 事件更新，写入杆末的 scoreAfter 与全局 scores）。
  // v1.10.2：附带录制时 HUD 快照的双方进球球序列（彩色比分栏数据源）。
  let scoreState: ReplayScore = {
    p1: 0,
    p2: 0,
    b: 0,
    active: 0 as 0 | 1 | 2,
    startFrame: 0,
    p1Balls: [],
    p2Balls: [],
  }

  /**
   * v1.10.1 比分同步修复：事件流为 AIM(k) → SCORE(k) → AIM(k+1)。
   * SCORE(k) 描述的是「刚打完的第 k 杆」的结果，必须立刻落到当前最后一杆
   * （即 shotTimelines 末尾那杆）的末帧。旧实现把它暂存到 pendingScore，
   * 直到处理 AIM(k+1) 才落账到 k+1 的末帧 —— 比分整整晚一杆，拖动到进球
   * 瞬间比分栏纹丝不动（实测进球@帧636，比分到帧844才跳，延迟3.5秒）。
   */
  const commitScoreToLastShot = () => {
    if (shotTimelines.length === 0) return
    const last = shotTimelines[shotTimelines.length - 1]
    // 比分生效帧 = 本杆「最后一个进球帧」：球一落袋比分立即跳，符合拖动时
    // "看到进球那一刻比分同步变化"的直觉。若本杆没进球（如犯规/置换球后
    // 的 SCORE），退到杆末帧。旧实现一律用杆末帧，导致进球后还要等半杆到
    // 一杆比分才更新（实测延迟 268~768 帧 = 4~13 秒）。
    let startFrame = last.startFrame + last.frameCount - 1
    if (last.potFrames.length > 0) {
      startFrame = last.potFrames.reduce(
        (mx, p) => Math.max(mx, p.globalFrame),
        last.potFrames[0].globalFrame
      )
    }
    const snap: ReplayScore = {
      ...scoreState,
      startFrame,
    }
    last.scoreAfter = snap
    // 同一杆多次 SCORE：用相同 startFrame 覆盖，scoreAt 取最后一份。
    const existing = scores.findIndex((s) => s.startFrame === snap.startFrame)
    if (existing >= 0) scores[existing] = snap
    else scores.push(snap)
  }

  const eventList = Array.isArray(shots) ? shots : []

  for (let i = 0; i < eventList.length; i++) {
    const shot = eventList[i]
    const t = shot?.type

    // ---- RERACK：重摆球，不产生帧 ----
    if (t === EventType.RERACK) {
      try {
        const rerack = RerackEvent.fromJson((shot as RerackEvent).ballinfo)
        RerackEvent.applyBallinfoToTable(sim, rerack.ballinfo)
      } catch (e) {
        warnings.push(`rerack@${i}: ` + (e as Error)?.message)
      }
      continue
    }

    // ---- PLACEBALL：摆球，不产生帧（下一杆起始布局会自然带上）----
    if (t === EventType.PLACEBALL) {
      try {
        const place = PlaceBallEvent.fromJson(shot)
        sim.cueball.pos.copy(place.pos)
        sim.cueball.setStationary()
        if (place.respot) {
          const b = sim.balls[place.respot.id]
          if (b) {
            b.pos.copy(place.respot.pos)
            b.setStationary()
          }
        }
      } catch (e) {
        warnings.push(`placeball@${i}: ` + (e as Error)?.message)
      }
      continue
    }

    // ---- SCORE：立即落到刚打完的那一杆末帧（v1.10.1 比分同步修复）----
    if (t === EventType.SCORE) {
      const se = shot as ScoreEvent
      scoreState = {
        p1: se.p1 ?? scoreState.p1,
        p2: se.p2 ?? scoreState.p2,
        b: se.b ?? scoreState.b,
        active: (se.active ?? 0) as 0 | 1 | 2,
        startFrame: scoreState.startFrame,
        // v1.10.2：录制快照优先；无快照时保留上一份（老数据兼容）。
        p1Balls: se.p1Balls ?? scoreState.p1Balls,
        p2Balls: se.p2Balls ?? scoreState.p2Balls,
      }
      commitScoreToLastShot()
      continue
    }

    // ---- 其它（含非 AIM）：忽略 ----
    if (t !== EventType.AIM) {
      continue
    }

    // ---- AIM：产出逐帧快照 ----
    const aim = AimEvent.fromJson(shot)
    const owner: "player" | "ai" = (shot as { ow?: number }).ow === 2 ? "ai" : "player"

    // v1.11.0：优先使用录制的真实帧 —— 零物理重演，球位与真实对局逐帧一致。
    const rec = hasRecording ? recordedShots![aimCursor] : undefined
    aimCursor++

    let pos: Float32Array
    let state: Uint8Array
    let frameIdx: number
    let durationMs: number
    let potFrames: PotMarker[]
    /** v2.0.11：本杆音效事件（局部帧，下面统一回填全局帧）。 */
    let sfxLocal: Array<{
      f: number
      t: number
      s: number
      x: number
      y: number
      b?: number
      b2?: number
      cu?: string
    }> = []
    /** v2.1.7：本杆规则犯规原因（写入 AIM 事件的扩展字段）。 */
    const foulReason =
      typeof (shot as any).foulReason === "string" ? (shot as any).foulReason : null

    if (rec && rec.frameCount > 0 && rec.ballCount === sim.balls.length) {
      // ===== 录像式：直接解码真实帧 =====
      const qpos = decodeInt16Base64(rec.posB64)
      const qstate = decodeUint8Base64(rec.stateB64)
      frameIdx = rec.frameCount
      const bc = rec.ballCount
      pos = new Float32Array(frameIdx * bc * 3)
      state = new Uint8Array(frameIdx * bc)
      for (let n = 0; n < qpos.length; n++) pos[n] = qpos[n] * POS_SCALE_INV
      state.set(qstate.subarray(0, frameIdx * bc))
      durationMs = rec.durationMs
      // 进球帧：来自录制时的真实 state diff（球号/颜色/花色都是真实快照）。
      // v2.1.7：旧录像把「本杆开始前就已经在袋里的球」也记成了本杆进球
      // （localFrame=0）。这里按第 0 帧状态再兜底过滤一次，老录像重新导出也正确。
      const isOutAtStart = (ballIdx: number): boolean => {
        if (ballIdx < 0 || ballIdx >= bc) return true
        const code0 = state[ballIdx]
        return (code0 & 0x07) === 5 || (code0 & 0x80) !== 0
      }
      potFrames = rec.pots
        .filter((p) => !isOutAtStart(p.ballIdx))
        .map((p) => ({
          globalFrame: 0, // 下面用 startFrame 回填
          ballIdx: p.ballIdx,
          ballLabel: p.ballLabel,
          ballColor: p.ballColor,
          striped: p.striped,
          pocketIdx: p.pocketIdx ?? -1,
          owner,
          _localFrame: p.localFrame,
        } as any)) as PotMarker[]
      // v2.0.11：回放音效事件来自录制时抓取的 outcome（老录像无 sfx 字段 → 静音兜底）。
      sfxLocal = (rec.sfx ?? []).map((e) => ({
        f: e.f,
        t: e.t,
        s: e.s,
        x: e.x,
        y: e.y,
        b: typeof e.b === "number" ? e.b : undefined,
        b2: typeof e.b2 === "number" ? e.b2 : undefined,
        cu: typeof e.cu === "string" ? e.cu : undefined,
      }))
    } else {
      // ===== 回退：旧物理重演（老回放数据无录像时兼容）=====
      usedRealFrames = false
      warnings.push(`shot@${i}: no real frame (#${aimCursor - 1}), fallback to physics replay`)
      const cueIdx = Math.min(Math.max(aim.i || 0, 0), sim.balls.length - 1)
      sim.cueball = sim.balls[cueIdx]
      sim.cueball.pos.copy(aim.pos)
      sim.cue.aim = aim.copy()
      sim.time = 0
      sim.outcome.length = 0

      const ballCount = sim.balls.length
      const maxFrames = 2400
      const posBuf = new Float32Array(maxFrames * ballCount * 3)
      const stateBuf = new Uint8Array(maxFrames * ballCount)
      let f = 0
      const capture = () => {
        if (f >= maxFrames) return
        const fbase = f * ballCount
        for (let b = 0; b < ballCount; b++) {
          const ball = sim.balls[b]
          const pbase = (fbase + b) * 3
          posBuf[pbase] = ball.pos.x
          posBuf[pbase + 1] = ball.pos.y
          posBuf[pbase + 2] = ball.pos.z
          stateBuf[fbase + b] = encodeBallState(ball.state, ball.offTable)
        }
        f++
      }
      try {
        sim.hit()
        capture()
        let guard = 0
        let nextSampleMs = FRAME_MS
        while (!sim.allStationary() && guard++ < MAX_STEPS_PER_SHOT) {
          sim.advance(step)
          if (sim.time >= nextSampleMs) {
            capture()
            nextSampleMs += FRAME_MS
          }
        }
        capture()
      } catch (e) {
        warnings.push(`shot@${i} physics: ` + (e as Error)?.message)
        if (f === 0) capture()
      }
      if (f === 0) capture()
      pos = posBuf.slice(0, f * ballCount * 3)
      state = stateBuf.slice(0, f * ballCount)
      frameIdx = f
      durationMs = sim.time

      potFrames = []
      sfxLocal = []
      for (const o of sim.outcome) {
        const localFrame = Math.min(
          frameIdx - 1,
          Math.max(0, Math.round((o.timestamp ?? 0) / FRAME_MS))
        )
        const ball = o.ballA
        // v2.0.11：音效事件（与录制端 sfxCode 同映射 0=Hit 1=Collision 2=Cushion 3=Pot）。
        const code =
          o.type === OutcomeType.Hit
            ? 0
            : o.type === OutcomeType.Collision
              ? 1
              : o.type === OutcomeType.Cushion
                ? 2
                : o.type === OutcomeType.Pot
                  ? 3
                  : -1
        if (code >= 0) {
          const fbBallIdx = ball ? sim.balls.indexOf(ball) : -1
          const fbBall2Idx = o.ballB ? sim.balls.indexOf(o.ballB) : -1
          sfxLocal.push({
            f: localFrame,
            t: code,
            s: Number(o.incidentSpeed) || 0,
            x: Number(ball?.pos?.x) || 0,
            y: Number(ball?.pos?.y) || 0,
            b: fbBallIdx >= 0 ? fbBallIdx : undefined,
            b2: fbBall2Idx >= 0 ? fbBall2Idx : undefined,
            cu: typeof o.cushion === "string" && o.cushion ? o.cushion : undefined,
          })
        }
        if (o.type !== OutcomeType.Pot) continue
        const ballIdx = ball ? sim.balls.indexOf(ball) : -1
        const pocketIdx = ball?.pocket ? PocketGeometry.pocketCenters.indexOf(ball.pocket) : -1
        const label = typeof ball?.label === "number" ? ball.label : -1
        const color =
          ball?.ballmesh?.color instanceof Object && typeof ball.ballmesh.color.getHexString === "function"
            ? "#" + ball.ballmesh.color.getHexString()
            : "#cccccc"
        potFrames.push({
          globalFrame: 0,
          ballIdx,
          ballLabel: label,
          ballColor: color,
          striped: label > 8,
          pocketIdx,
          owner,
          _localFrame: localFrame,
        } as any as PotMarker)
      }
    }

    const startFrame = globalFrameCursor
    globalFrameCursor += frameIdx

    // 回填进球帧的全局帧号（两种数据源统一在此处理）。
    for (const pf of potFrames) {
      const lf = (pf as any)._localFrame ?? 0
      delete (pf as any)._localFrame
      pf.globalFrame = startFrame + Math.min(frameIdx - 1, Math.max(0, lf))
    }

    // v2.0.11：音效事件局部帧 → 全局帧。
    const sfxEvents: ReplaySfxEvent[] = sfxLocal.map((e) => {
      const ev: ReplaySfxEvent = {
        frame: startFrame + Math.min(frameIdx - 1, Math.max(0, e.f)),
        typeCode: e.t,
        speed: e.s,
        x: e.x,
        y: e.y,
      }
      if (e.b !== undefined) ev.ball = e.b
      if (e.b2 !== undefined) ev.ball2 = e.b2
      if (e.cu !== undefined) ev.cushion = e.cu
      return ev
    })

    // 本杆的 scoreAfter 由紧随其后的 SCORE 事件通过 commitScoreToLastShot()
    // 回填（SCORE 在事件流中位于本 AIM 之后）。这里先置 null。
    shotTimelines.push({
      startFrame,
      frameCount: frameIdx,
      pos,
      state,
      aim: aim.copy(),
      owner,
      durationMs,
      potFrames,
      scoreAfter: null,
      sfxEvents,
      foulReason,
    })
  }

  // 一杆真实录像都没有 → 明确的「老格式」回放。
  if (shotTimelines.length > 0 && aimCursor === 0) usedRealFrames = false
  const timeline = new ReplayTimeline(shotTimelines, sim.balls.length, scores, settings)
  return { timeline, warnings, usedRecording: usedRealFrames }
}
