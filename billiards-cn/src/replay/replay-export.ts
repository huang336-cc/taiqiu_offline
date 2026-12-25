/**
 * 回放数据导出（面向 AI 击球行为分析）。
 *
 * v2.1.7（schemaVersion 2）在 v1 基础上补齐分析最缺的「过程与结果」数据：
 * - 修复 potted 误把此前已落袋的球算进本杆的问题；
 * - coordinateSystem 纠正单位（坐标是米，球半径约 0.03275 m / 斯诺克 0.02625 m，
 *   旧文案误写 R=1，会让「2R 接触」这类判据整体算错）；
 * - 每杆新增：
 *   - events：击球后全部命中/碰撞/撞库/落袋事件（帧、时间、双方球号、速度、
 *     库边名、位置）；
 *   - result.firstContact：真实首撞（首次让目标球动起来的帧与球、接触前间距）；
 *   - aimPrediction：按出杆角度做几何射线预测——预测首撞球、撞击偏离量
 *     impactParameter 与 contactRatio（0 正撞、1 擦边）、切角、目标球出球
 *     方向及最接近的袋口，用来判断「是否瞄歪 / 是否太薄」；
 *   - trajectory：所有移动过的球（含母球）按 30Hz 采样的轨迹点、行程距离；
 *   - result：母球是否落袋/出界/最终位置、移动球列表、事件计数、
 *     回合是否换手、犯规原因（v2.1.7 起录制的回放才带）；
 *   - context：击球前台面剩余球、各球位置、比分快照（用于结合局面复盘）；
 * - 顶层新增 table（台面尺寸、球半径、六个袋口坐标）与 timeBasis。
 *
 * 纯函数、无渲染依赖，便于在回放控制器与单测中复用。
 */
import { ReplayTimeline, decodeBallState, FRAME_MS } from "./ReplayTimeline"
import { State } from "../model/ball"
import { VERSION } from "../utils/version"
import * as physics from "../model/physics/constants"
import { TableGeometry } from "../view/tablegeometry"
import { getAiDecisions } from "../network/bot/decision/diagnostic"
import { PocketGeometry } from "../view/pocketgeometry"
import { cornerPocketPotEntry, middleMouthPotEntry } from "../view/pocketreach"

export interface ExportBall {
  index: number
  label: number | null
  color: string
  striped: boolean
}

export interface ExportBallState {
  index: number
  label: number | null
  pos: [number, number, number]
  state: string
  inPlay: boolean
  /** v2.1.7：是否已飞出台面（掉出桌面）。 */
  offTable?: boolean
}

export interface ReplayExportOptions {
  timeline: ReplayTimeline
  init?: number[]
  rule?: string
  tableSize?: number
  players?: { player1?: string; player2?: string }
  ballMeta?: ExportBall[]
  /** 选中的杆下标（全局；缺省 = 全部）。 */
  shotIndices?: number[]
  /** clips = 左侧片段多选导出；full = 整局导出。 */
  mode?: "clips" | "full"
  /** 整局导出时附带原始回放数据（供「导入回放」无损恢复）。 */
  replayData?: unknown
  /** 轨迹采样间隔（帧）；默认 2 帧（约 30Hz）。 */
  trajectoryStepFrames?: number
  /** 是否输出轨迹（默认 true）。 */
  includeTrajectory?: boolean
  /** 自定义附加信息。 */
  extra?: Record<string, unknown>
}

const r4 = (v: number): number => {
  if (!Number.isFinite(v)) return 0
  return Math.round(v * 10000) / 10000
}

const r2 = (v: number): number => {
  if (!Number.isFinite(v)) return 0
  return Math.round(v * 100) / 100
}

const ballR = (): number => Number(physics.R) || 0.03275

const SFX_TYPE_NAMES = ["cueHit", "collision", "cushion", "pot"] as const

/** 从运行时球桌采集球号 / 颜色 / 花色元数据。 */
export function collectBallMeta(table: any): ExportBall[] {
  const balls = Array.isArray(table?.balls) ? table.balls : []
  return balls.map((ball: any, i: number) => {
    const label = typeof ball?.label === "number" ? ball.label : null
    let color = "#cccccc"
    try {
      const c = ball?.ballmesh?.color
      if (c && typeof c.getHexString === "function") color = "#" + c.getHexString()
    } catch {
      /* 纯元数据，读不到用兜底色 */
    }
    return {
      index: i,
      label,
      color,
      striped: label != null ? label > 8 : false,
    }
  })
}

/** 读某杆某一本地帧的全部球位与状态。 */
function readFrameBalls(
  timeline: ReplayTimeline,
  shot: ReplayTimeline["shots"][number],
  localFrame: number,
  ballMeta: ExportBall[]
): ExportBallState[] {
  const bc = timeline.ballCount
  const lf = Math.max(0, Math.min(shot.frameCount - 1, localFrame))
  const out: ExportBallState[] = []
  for (let b = 0; b < bc; b++) {
    const base = (lf * bc + b) * 3
    const code = shot.state[lf * bc + b]
    const decoded = decodeBallState(code)
    out.push({
      index: b,
      label: ballMeta[b]?.label ?? null,
      pos: [r4(shot.pos[base]), r4(shot.pos[base + 1]), r4(shot.pos[base + 2])],
      state: decoded.state,
      inPlay: !decoded.offTable && decoded.state !== State.InPocket,
      offTable: decoded.offTable,
    })
  }
  return out
}

interface BallSample {
  x: number
  y: number
  z: number
  inPlay: boolean
  code: number
}

function readBallAt(
  shot: ReplayTimeline["shots"][number],
  bc: number,
  frame: number,
  ballIdx: number
): BallSample {
  const lf = Math.max(0, Math.min(shot.frameCount - 1, frame))
  const base = (lf * bc + ballIdx) * 3
  const code = shot.state[lf * bc + ballIdx]
  const decoded = decodeBallState(code)
  return {
    x: shot.pos[base],
    y: shot.pos[base + 1],
    z: shot.pos[base + 2],
    inPlay: !decoded.offTable && decoded.state !== State.InPocket,
    code,
  }
}

function pocketList(): { x: number; y: number }[] {
  const centers = (PocketGeometry as any)?.pocketCenters
  if (!Array.isArray(centers)) return []
  return centers.map((p: any) => ({
    x: r4(Number(p?.pos?.x ?? p?.x) || 0),
    y: r4(Number(p?.pos?.y ?? p?.y) || 0),
  }))
}

/** 按出杆方向做射线预测：最先碰到哪颗球、多薄、出球方向与最近袋口。 */
function predictAim(
  shot: ReplayTimeline["shots"][number],
  before: ExportBallState[],
  cueIdx: number,
  pockets: { x: number; y: number }[],
  ballMeta: ExportBall[]
) {
  const R = ballR()
  const cue = before.find((b) => b.index === cueIdx)
  if (!cue) return null
  const cx = shot.aim?.pos?.x ?? cue.pos[0]
  const cy = shot.aim?.pos?.y ?? cue.pos[1]
  const angle = Number(shot.aim?.angle) || 0
  const dx = Math.cos(angle)
  const dy = Math.sin(angle)
  let best: {
    ball: ExportBallState
    dist: number
    perp: number
  } | null = null
  for (const b of before) {
    if (b.index === cueIdx || !b.inPlay) continue
    const rx = b.pos[0] - cx
    const ry = b.pos[1] - cy
    const along = rx * dx + ry * dy
    if (along <= 0) continue
    const perp = Math.abs(rx * dy - ry * dx)
    const contactDist = 2 * R
    if (perp > contactDist) continue
    const halfChord = Math.sqrt(Math.max(0, contactDist * contactDist - perp * perp))
    const dist = along - halfChord
    if (dist < -R) continue
    if (!best || dist < best.dist) best = { ball: b, dist: Math.max(0, dist), perp }
  }
  if (!best) return null
  const ghostX = cx + dx * best.dist
  const ghostY = cy + dy * best.dist
  const ox = best.ball.pos[0] - ghostX
  const oy = best.ball.pos[1] - ghostY
  const oLen = Math.hypot(ox, oy) || 1
  const outX = ox / oLen
  const outY = oy / oLen
  const cutCos = Math.max(-1, Math.min(1, dx * outX + dy * outY))
  let bestPocket: { pocketIndex: number; alignmentCos: number; distance: number } | null =
    null
  const hitBall = best.ball
  const bLabel = hitBall.label ?? ballMeta[hitBall.index]?.label ?? null
  if (bLabel !== null && bLabel !== 0) {
    pockets.forEach((p, idx) => {
      const px = p.x - hitBall.pos[0]
      const py = p.y - hitBall.pos[1]
      const len = Math.hypot(px, py) || 1
      const cos = (outX * px + outY * py) / len
      if (cos <= 0) return
      // v2.1.19：只有射线几何上真的能进这个袋才算候选。
      // 之前纯按余弦选最佳袋口，会把「在库边线交点超出中袋口半宽、实际
      // 会撞库弹回」的中袋误报为 bestPocket（用户实录 8 号球）。
      const isMiddle = Math.abs(p.x) < TableGeometry.tableX * 0.5
      const reachable = isMiddle
        ? !!middleMouthPotEntry(
            hitBall.pos[0],
            hitBall.pos[1],
            outX,
            outY,
            Math.sign(p.y)
          )
        : !!cornerPocketPotEntry(hitBall.pos[0], hitBall.pos[1], outX, outY, {
            pos: { x: p.x, y: p.y },
            radius: PocketGeometry.cornerRadius,
          })
      if (!reachable) return
      if (!bestPocket || cos > bestPocket.alignmentCos) {
        bestPocket = { pocketIndex: idx, alignmentCos: r4(cos), distance: r4(len) }
      }
    })
  }
  const contactRatio = best.perp / (2 * R)
  return {
    ballIndex: best.ball.index,
    label: bLabel,
    distance: r4(best.dist),
    ghostBallPos: [r4(ghostX), r4(ghostY)],
    impactParameter: r4(best.perp),
    /** 0 = 正撞球心，1 = 刚好擦到边；越大越薄、越容易「蹭球」。 */
    contactRatio: r4(contactRatio),
    cutAngleDeg: r2((Math.acos(cutCos) * 180) / Math.PI),
    objectBallOutgoingDir: [r4(outX), r4(outY)],
    bestPocket,
  }
}

/** 从逐帧球位检测真实首撞：第一颗被母球撞得动起来的目标球。 */
function findFirstContact(
  timeline: ReplayTimeline,
  shot: ReplayTimeline["shots"][number],
  cueIdx: number,
  before: ExportBallState[],
  ballMeta: ExportBall[]
) {
  const bc = timeline.ballCount
  const R = ballR()
  const n = shot.frameCount
  if (n < 2) return null
  const cueStart = readBallAt(shot, bc, 0, cueIdx)
  const startPos = before.map((b) => b.pos)
  const moveThresh = Math.max(0.001, R * 0.03)
  for (let f = 1; f < n; f++) {
    const candidates: { ballIdx: number; distPrev: number }[] = []
    for (let b = 0; b < bc; b++) {
      if (b === cueIdx) continue
      const bef = before[b]
      if (!bef || !bef.inPlay) continue
      const cur = readBallAt(shot, bc, f, b)
      const p0 = startPos[b]
      const moved = Math.hypot(cur.x - p0[0], cur.y - p0[1]) > moveThresh
      if (!moved) continue
      const prev = readBallAt(shot, bc, f - 1, b)
      const cuePrev = readBallAt(shot, bc, f - 1, cueIdx)
      const distPrev = Math.hypot(cuePrev.x - prev.x, cuePrev.y - prev.y)
      candidates.push({ ballIdx: b, distPrev })
    }
    if (candidates.length) {
      candidates.sort((a, b) => a.distPrev - b.distPrev)
      const hit = candidates[0]
      const ballPrev = readBallAt(shot, bc, f - 1, hit.ballIdx)
      const cuePrev = readBallAt(shot, bc, f - 1, cueIdx)
      return {
        ballIndex: hit.ballIdx,
        label: ballMeta[hit.ballIdx]?.label ?? before[hit.ballIdx]?.label ?? null,
        localFrame: f,
        frame: shot.startFrame + f,
        timeMs: r4(f * FRAME_MS),
        cueBallPos: [r4(cuePrev.x), r4(cuePrev.y)],
        objectBallPos: [r4(ballPrev.x), r4(ballPrev.y)],
        cueBallStartPos: [r4(cueStart.x), r4(cueStart.y)],
        centerDistanceBeforeContact: r4(hit.distPrev),
        gapBeforeContact: r4(hit.distPrev - 2 * R),
        note: "首撞帧 = 第一颗目标球开始移动的帧；位置取撞击前一帧",
      }
    }
  }
  return null
}

/** 所有移动过的球（含母球）轨迹采样 + 行程距离。 */
function buildTrajectory(
  timeline: ReplayTimeline,
  shot: ReplayTimeline["shots"][number],
  cueIdx: number,
  before: ExportBallState[],
  ballMeta: ExportBall[],
  step: number
) {
  const bc = timeline.ballCount
  const n = shot.frameCount
  const R = ballR()
  const stepFrames = Math.max(1, Math.floor(step || 2))
  const moved = new Set<number>()
  if (cueIdx >= 0 && cueIdx < bc) moved.add(cueIdx)
  for (let b = 0; b < bc; b++) {
    if (b === cueIdx) continue
    const bef = before[b]
    if (!bef || !bef.inPlay) continue
    const p0 = readBallAt(shot, bc, 0, b)
    for (let f = 1; f < n; f++) {
      const p = readBallAt(shot, bc, f, b)
      if (Math.hypot(p.x - p0.x, p.y - p0.y) > Math.max(0.001, R * 0.03)) {
        moved.add(b)
        break
      }
    }
  }
  const balls: Array<{
    ballIndex: number
    label: number | null
    role: "cue" | "object"
    movedDistance: number
    potted: boolean
    finalState: string
    samples: [number, number, number, number][]
  }> = []
  const indices = [...moved].sort((a, b) => a - b)
  for (const b of indices) {
    const samples: [number, number, number, number][] = []
    let dist = 0
    let prevX = 0
    let prevY = 0
    let prevZ = 0
    let hasPrev = false
    let lastFrame = -1
    let potted = false
    let finalState = "Stationary"
    for (let f = 0; f < n; f++) {
      const p = readBallAt(shot, bc, f, b)
      const decoded = decodeBallState(p.code)
      if (!p.inPlay) {
        potted = true
        finalState = decoded.state
        if (lastFrame !== f) {
          samples.push([f, r4(p.x), r4(p.y), r4(p.z)])
        }
        break
      }
      finalState = decoded.state
      if (hasPrev) dist += Math.hypot(p.x - prevX, p.y - prevY, p.z - prevZ)
      prevX = p.x
      prevY = p.y
      prevZ = p.z
      hasPrev = true
      if (f % stepFrames === 0 && lastFrame !== f) {
        samples.push([f, r4(p.x), r4(p.y), r4(p.z)])
        lastFrame = f
      }
      if (f === n - 1 && lastFrame !== f) {
        samples.push([f, r4(p.x), r4(p.y), r4(p.z)])
        lastFrame = f
      }
    }
    balls.push({
      ballIndex: b,
      label: ballMeta[b]?.label ?? before[b]?.label ?? null,
      role: b === cueIdx ? "cue" : "object",
      movedDistance: r4(dist),
      potted,
      finalState,
      samples,
    })
  }
  return {
    sampleStepFrames: stepFrames,
    frameMs: r4(FRAME_MS),
    format: "samples = [localFrame, x, y, z]",
    balls,
  }
}

function exportScore(
  s:
    | {
        p1: number
        p2: number
        b: number
        active: 0 | 1 | 2
        p1Balls?: unknown[]
        p2Balls?: unknown[]
      }
    | null
    | undefined
) {
  if (!s) return null
  return {
    p1: s.p1,
    p2: s.p2,
    b: s.b,
    active: s.active,
    p1Balls: s.p1Balls ?? [],
    p2Balls: s.p2Balls ?? [],
  }
}

/** 把回放时间轴整理成可读 JSON 载荷。 */
export function buildReplayExport(opts: ReplayExportOptions) {
  const {
    timeline,
    rule = "",
    tableSize,
    players,
    ballMeta = [],
    shotIndices,
    mode = "clips",
    replayData,
    trajectoryStepFrames = 2,
    includeTrajectory = true,
    extra,
  } = opts

  const all = timeline.shots
  const indices =
    Array.isArray(shotIndices) && shotIndices.length > 0
      ? [...new Set(shotIndices)]
          .filter((i) => i >= 0 && i < all.length)
          .sort((a, b) => a - b)
      : all.map((_, i) => i)

  const R = ballR()
  const pockets = pocketList()
  // v2.7.2：AI 决策诊断按全局杆序号关联（仅 AI 回合有值）
  const aiDecisions = getAiDecisions()

  const shots = indices.map((i) => {
    const s = all[i]
    const before = readFrameBalls(timeline, s, 0, ballMeta)
    const after = readFrameBalls(timeline, s, s.frameCount - 1, ballMeta)
    const aim = s.aim
    const cueIdx = aim.i ?? 0

    // 只保留「击球前在台面上、击球后离台」的球为本杆真实进球（再兜底一次）。
    const beforeByIdx = new Map(before.map((b) => [b.index, b]))
    const afterByIdx = new Map(after.map((b) => [b.index, b]))
    const potted = s.potFrames
      .filter((p) => beforeByIdx.get(p.ballIdx)?.inPlay !== false)
      .map((p) => {
        const localFrame = p.globalFrame - s.startFrame
        let pocketIndex = typeof p.pocketIdx === "number" ? p.pocketIdx : -1
        if (pocketIndex < 0 && pockets.length) {
          const ppos = readBallAt(s, timeline.ballCount, localFrame, p.ballIdx)
          let bestD = Infinity
          pockets.forEach((pk, idx) => {
            const dd = Math.hypot(ppos.x - pk.x, ppos.y - pk.y)
            if (dd < bestD) {
              bestD = dd
              pocketIndex = idx
            }
          })
          if (bestD > R * 6) pocketIndex = -1
        }
        return {
          ballIndex: p.ballIdx,
          label: p.ballLabel,
          color: p.ballColor,
          striped: p.striped,
          localFrame,
          globalFrame: p.globalFrame,
          timeMs: r4(localFrame * FRAME_MS),
          pocketIndex,
        }
      })

    const cueAfter = afterByIdx.get(cueIdx)
    const cueBefore = beforeByIdx.get(cueIdx)
    const cueBallPotted = potted.some(
      (p) => p.ballIndex === cueIdx || p.label === -1
    )
    const cueBallOffTable = !!cueAfter?.offTable

    const firstContact = findFirstContact(timeline, s, cueIdx, before, ballMeta)
    const aimPrediction = predictAim(s, before, cueIdx, pockets, ballMeta)
    const trajectory = includeTrajectory
      ? buildTrajectory(timeline, s, cueIdx, before, ballMeta, trajectoryStepFrames)
      : null

    const eventList = (s.sfxEvents ?? []).map((e) => {
      const localFrame = e.frame - s.startFrame
      return {
        frame: e.frame,
        localFrame,
        timeMs: r4(localFrame * FRAME_MS),
        type: SFX_TYPE_NAMES[e.typeCode] ?? String(e.typeCode),
        speed: r4(e.speed),
        ballIndex: typeof e.ball === "number" ? e.ball : null,
        ballLabel:
          typeof e.ball === "number" ? (ballMeta[e.ball]?.label ?? null) : null,
        ball2Index: typeof e.ball2 === "number" ? e.ball2 : null,
        ball2Label:
          typeof e.ball2 === "number" ? (ballMeta[e.ball2]?.label ?? null) : null,
        cushion: e.cushion ?? null,
        pos: [r4(e.x), r4(e.y)],
      }
    })
    const eventCounts = {
      cueHit: eventList.filter((e) => e.type === "cueHit").length,
      collision: eventList.filter((e) => e.type === "collision").length,
      cushion: eventList.filter((e) => e.type === "cushion").length,
      pot: eventList.filter((e) => e.type === "pot").length,
    }
    const objectBallsMoved = (trajectory?.balls ?? [])
      .filter((b) => b.role === "object" && b.movedDistance > 0)
      .map((b) => ({
        ballIndex: b.ballIndex,
        label: b.label,
        movedDistance: b.movedDistance,
      }))

    // 杆前比分：取本杆起始帧之前最后一份比分快照。
    const scoreBeforeRaw =
      s.startFrame > 0 ? timeline.scoreAt(s.startFrame - 1) : null
    const scoreBefore = exportScore(scoreBeforeRaw)
    const scoreAfter = exportScore(s.scoreAfter)
    const activeBefore = scoreBefore ? scoreBefore.active : null
    const activeAfter = scoreAfter ? scoreAfter.active : null
    const turnChanged =
      activeBefore != null && activeAfter != null && activeBefore !== 0 && activeAfter !== 0
        ? activeBefore !== activeAfter
        : null

    const objectsBefore = before.filter((b) => b.inPlay && b.label !== null && b.label > 0)
    const tableBefore = {
      cueBallPos: cueBefore ? cueBefore.pos : null,
      ballsOnTable: before
        .filter((b) => b.inPlay)
        .map((b) => ({
          ballIndex: b.index,
          label: b.label,
          pos: b.pos,
        })),
      remainingObjectLabels: objectsBefore
        .map((b) => b.label as number)
        .sort((a, b) => a - b),
      objectBallsOnTableCount: objectsBefore.length,
      allObjectBallsOnTable: ballMeta
        .filter((b) => b.label !== null && b.label !== 0)
        .every((b) => beforeByIdx.get(b.index)?.inPlay),
    }

    return {
      shotIndex: i,
      /** 全局第几杆（从 1 开始，便于人类阅读）。 */
      shotNumber: i + 1,
      owner: s.owner,
      startFrame: s.startFrame,
      frameCount: s.frameCount,
      frameMs: r4(FRAME_MS),
      durationMs: r4(s.durationMs),
      aim: {
        cueBallIndex: cueIdx,
        cueBallPos: [r4(aim.pos?.x ?? 0), r4(aim.pos?.y ?? 0), r4(aim.pos?.z ?? 0)],
        angle: r4(aim.angle ?? 0),
        power: r4(aim.power ?? 0),
        offset: [
          r4(aim.offset?.x ?? 0),
          r4(aim.offset?.y ?? 0),
          r4(aim.offset?.z ?? 0),
        ],
        elevation: r4(aim.elevation ?? 0),
      },
      before: { frame: s.startFrame, balls: before },
      after: { frame: s.startFrame + s.frameCount - 1, balls: after },
      potted,
      scoreAfter,
      /** v2.1.7：本杆结果摘要。 */
      result: {
        pottedLabels: potted.map((p) => p.label).filter((l) => l > 0),
        cueBallPotted,
        cueBallOffTable,
        cueBallInPlayAfter: !!cueAfter?.inPlay,
        cueBallFinalPos: cueAfter ? cueAfter.pos : null,
        cueBallFinalState: cueAfter ? cueAfter.state : null,
        firstContact,
        objectBallsMoved,
        eventCounts,
        foulReason: typeof s.foulReason === "string" ? s.foulReason : null,
        turnChanged,
        activeBefore,
        activeAfter,
      },
      /** v2.1.7：按出杆角度的几何预测（与实际首撞对比即可看出瞄偏/太薄）。 */
      aimPrediction,
      /** v2.1.7：击球后按帧记录的全部碰撞/撞库/落袋事件（来自录像音效事件）。 */
      events: eventList,
      /** v2.1.7：移动球轨迹（默认 2 帧 / 约 30Hz 采样）。 */
      trajectory,
      /** v2.1.7：杆前局面与比分。 */
      context: {
        scoreBefore,
        tableBefore,
      },
      /** v2.7.2：AI 出杆时的判断依据（合法目标、开放球台数量对比、候选评分、自由球摆位）。 */
      aiDecision: s.owner === "ai" ? (aiDecisions[i + 1] ?? null) : null,
    }
  })

  const payload: Record<string, unknown> = {
    format: "billiards-cn-replay-export",
    schemaVersion: 2,
    generator: `Ultraman Billiards ${VERSION}`,
    mode,
    exportedAt: new Date().toISOString(),
    rule,
    tableSize: tableSize ?? null,
    ballCount: timeline.ballCount,
    players: {
      player: players?.player1 || "玩家",
      opponent: players?.player2 || "对手",
    },
    coordinateSystem: {
      units: "meters (table world coordinates)",
      plane: "x/y horizontal table plane, z vertical",
      ballRadiusUnit: "meter",
      spinConvention:
        "aim.offset: x = side spin (left/right), y > 0 = topspin/follow, y < 0 = backspin/draw",
      angleConvention:
        "aim.angle is direction of cue-ball velocity: (cos(angle), sin(angle)) on x/y plane",
      powerUnit: "m/s",
      angleUnit: "radian",
      owner: "player = 保存回放的一方（玩家），ai = 对手/电脑",
      note:
        "v2.1.7 纠正：坐标单位为米，球半径并非 1（见 table.ballRadius，球直径=2×ballRadius）；" +
        "旧版本此处误写为 R=1。",
    },
    timeBasis: {
      frameMs: r4(FRAME_MS),
      frameOrigin: "每杆 localFrame 0 = 出杆瞬间；帧号为 60fps 物理采样",
    },
    ballRadius: r4(R),
    table: {
      tableSize: tableSize ?? null,
      ballRadius: r4(R),
      /** 球心可达范围半宽/半长（库边内沿减去一个球半径）。 */
      tableX: r4((TableGeometry as any)?.tableX ?? 0),
      tableY: r4((TableGeometry as any)?.tableY ?? 0),
      X: r4((TableGeometry as any)?.X ?? 0),
      Y: r4((TableGeometry as any)?.Y ?? 0),
      pockets,
    },
    ballMeta,
    shotCount: shots.length,
    totalShotsInGame: all.length,
    shots,
  }

  if (replayData !== undefined) {
    payload.replayData = replayData
  }
  if (extra && typeof extra === "object") {
    Object.assign(payload, extra)
  }
  return payload
}
