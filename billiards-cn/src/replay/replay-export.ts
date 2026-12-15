/**
 * v2.0.35 回放数据导出（面向 AI 击球行为分析）。
 *
 * 本模块把回放的整局 / 选定片段整理成结构化的 JSON：
 * - 顶层带格式标识与字段说明（坐标系、杆法符号约定）；
 * - 每杆包含：出杆信息（母球位置/瞄准角/力度/高低杆/左右塞）、
 *   击球前与击球后所有球的位置与状态、进球明细、杆后比分快照；
 * - 同时保留球台球号/颜色元数据，便于分析 AI 选球与走位决策。
 *
 * 纯函数、无渲染依赖，便于在回放控制器与单测中复用。
 */
import { ReplayTimeline, decodeBallState } from "./ReplayTimeline"
import { State } from "../model/ball"
import { VERSION } from "../utils/version"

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
  /** 自定义附加信息。 */
  extra?: Record<string, unknown>
}

const r4 = (v: number): number => {
  if (!Number.isFinite(v)) return 0
  return Math.round(v * 10000) / 10000
}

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
    })
  }
  return out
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
    extra,
  } = opts

  const all = timeline.shots
  const indices =
    Array.isArray(shotIndices) && shotIndices.length > 0
      ? [...new Set(shotIndices)]
          .filter((i) => i >= 0 && i < all.length)
          .sort((a, b) => a - b)
      : all.map((_, i) => i)

  const shots = indices.map((i) => {
    const s = all[i]
    const before = readFrameBalls(timeline, s, 0, ballMeta)
    const after = readFrameBalls(timeline, s, s.frameCount - 1, ballMeta)
    const aim = s.aim
    return {
      shotIndex: i,
      /** 全局第几杆（从 1 开始，便于人类阅读）。 */
      shotNumber: i + 1,
      owner: s.owner,
      startFrame: s.startFrame,
      frameCount: s.frameCount,
      durationMs: r4(s.durationMs),
      aim: {
        cueBallIndex: aim.i ?? 0,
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
      potted: s.potFrames.map((p) => ({
        ballIndex: p.ballIdx,
        label: p.ballLabel,
        color: p.ballColor,
        striped: p.striped,
        localFrame: p.globalFrame - s.startFrame,
        globalFrame: p.globalFrame,
      })),
      scoreAfter: s.scoreAfter
        ? {
            p1: s.scoreAfter.p1,
            p2: s.scoreAfter.p2,
            b: s.scoreAfter.b,
            active: s.scoreAfter.active,
            p1Balls: s.scoreAfter.p1Balls ?? [],
            p2Balls: s.scoreAfter.p2Balls ?? [],
          }
        : null,
    }
  })

  const payload: Record<string, unknown> = {
    format: "billiards-cn-replay-export",
    schemaVersion: 1,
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
      units: "table world units (ball radius R = 1)",
      plane: "x/y horizontal table plane, z vertical",
      spinConvention:
        "aim.offset: x = side spin (left/right), y > 0 = topspin/follow, y < 0 = backspin/draw",
      powerUnit: "m/s",
      angleUnit: "radian",
      owner: "player = 保存回放的一方（玩家），ai = 对手/电脑",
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
