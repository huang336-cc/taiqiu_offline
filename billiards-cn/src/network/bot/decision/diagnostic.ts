/**
 * v2.7.2：AI 决策诊断快照（随回放导出，避免每次问题都要重新复现局面）。
 *
 * 背景：v2.1.7 的回放导出已经记录了杆前球位、比分、出杆参数、首撞、碰库、
 * 落袋事件与轨迹，但**没有记录 AI 的判断依据**（本方合法目标球、开放球台
 * 数量对比、候选评分、选择了哪条决策路径、自由球摆位评分）。用户反馈
 * 「第 8 / 第 16 杆送犯规」时，先要从 JSON 反推出当时的决策上下文，再在
 * harness 里重建牌面重跑 AI，才能知道是「没找到可行杆」还是「选错了杆」。
 *
 * 现在每次 AI 出杆时把决策摘要写入内存缓冲，按全局杆序号索引；导出回放时
 * 直接并入每杆的 `aiDecision` 字段。这样只看导出的 JSON 就能回答：
 *   · 当时开放球台两组各剩几颗、AI 认为哪一方优先；
 *   · 枚举出哪些进攻候选、各自难度/切角/摔袋风险；
 *   · 为什么没打进攻（无候选 / 难度超阈值 / 转防守 / 一库解球）；
 *   · 自由球摆在哪、评分多少、评估了几个点。
 */
import { Ball } from "../../../model/ball"

export interface AiCandidateDiagnostic {
  label: number | null
  pocket: [number, number]
  difficulty: number
  offenseScore: number | null
  cutCos: number
  scratchRisk: number
}

export interface AiBallInHandDiagnostic {
  pos: [number, number]
  score: number
  easiestDifficulty: number
  risky: boolean
  evaluated: number
}

export interface AiShotDecision {
  /** 全局第几杆（从 1 开始，与导出 shotNumber 一致） */
  shotNumber: number
  /** 记录时刻 */
  recordedAt: string
  /** 难度档位名 + 策略名 */
  profile: string
  strategy: string
  /** 决策路径：attack / def:snooker / def:kick / safeKick / safety / break / bank ... */
  shotPath: string | null
  defenseKind: string | null
  difficulty: number | null
  noCandidate: boolean
  /** 本方合法目标球 label（八球开放台=非黑8全部） */
  legalTargets: number[]
  /** 对手球 label */
  opponentBalls: number[]
  /** 开放球台（未分花色）的两组数量与优势组 */
  openTable: {
    solids: number
    stripes: number
    advantage: "solid" | "stripe" | null
  } | null
  /** 自由球摆位评估（非自由球为 null） */
  ballInHand: AiBallInHandDiagnostic | null
  /** 枚举出的进攻候选（最多 12 条，按难度升序） */
  candidates: AiCandidateDiagnostic[]
  /** 枚举候选总数 */
  candidateCount: number
  /** 人类可读的一句话判断摘要 */
  reason: string
}

const decisions = new Map<number, AiShotDecision>()
const MAX_KEEP = 200

export function recordAiDecision(d: AiShotDecision): void {
  decisions.set(d.shotNumber, d)
  if (decisions.size > MAX_KEEP) {
    const oldest = Math.min(...decisions.keys())
    decisions.delete(oldest)
  }
}

export function getAiDecisions(): Record<number, AiShotDecision> {
  const out: Record<number, AiShotDecision> = {}
  for (const [k, v] of decisions) out[k] = v
  return out
}

export function clearAiDecisions(): void {
  decisions.clear()
}

/** 统计开放球台两组剩余数；已分球台或数量相同返回 null。 */
export function describeOpenTable(targets: Ball[]): AiShotDecision["openTable"] {
  const solids = targets.filter((b) => (b.label ?? 0) >= 1 && (b.label ?? 0) <= 7)
  const stripes = targets.filter((b) => (b.label ?? 0) >= 9 && (b.label ?? 0) <= 15)
  if (solids.length === 0 || stripes.length === 0) return null
  return {
    solids: solids.length,
    stripes: stripes.length,
    advantage:
      solids.length === stripes.length
        ? null
        : solids.length < stripes.length
          ? "solid"
          : "stripe",
  }
}
