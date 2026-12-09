/**
 * v1.23.30：玩家回合开始前的「智能力度」。
 *
 * 背景：v1.22.8 把每回合复位力度固定成 20%（≈1.05m/s）。用户反馈到我方回合
 * 时默认力度太小，往往推不到位、要每次重新拉力度条。这里在回合开始前根据
 * 当前球局反解一个「够用且不过猛」的力度：
 *   - 只依赖台面几何与物理常量，和 AI 共用同一套 cueSpeedFor 反解，保证口径一致；
 *   - 结果 clamp 在中力区间，绝不暴力开球级力度，也不低到推不动球；
 *   - 纯计算、零副作用，失败时回退到原来的 20% 基准，绝不让回合卡住。
 */
import { Vector3 } from "three"
import { Table } from "../model/table"
import { R, maxPower } from "../model/physics/constants"
import { cueSpeedFor, POCKET_RADIUS_CORNER, POCKET_RADIUS_MIDDLE } from "../network/bot/powerphysics"
import { PocketGeometry } from "../view/pocketgeometry"

/** 中力区间：下限保证推得到球、上限避免母球跟进摔袋。R=0.03275 时约 1.30~2.55 m/s。 */
const SMART_MIN = 0.30 * maxPower
const SMART_MAX = 0.52 * maxPower
/** 反解值的安全余量：略超最小进袋速度，抗物理噪声，但仍落在中力区间。 */
const MARGIN = 1.22

const FALLBACK = 0.2 * maxPower

/**
 * 依据当前台面给出一个建议力度（m/s，与 aim.power 同单位）。
 *
 * @param table     当前台面（含母球、目标球、袋口）
 * @param target    本回合要打的目标球（通常取 rules.nextCandidateBall()）
 */
export function smartDefaultPower(table: Table, target?: Vector3 | null): number {
  try {
    const cueball = table.cueball
    if (!cueball || !target) return FALLBACK

    const pockets: any[] = PocketGeometry.pocketCenters || []
    if (pockets.length === 0) return FALLBACK

    const cueToBall = cueball.pos.distanceTo(target)
    if (cueToBall <= 1e-6) return FALLBACK

    let best = Infinity
    for (const pocket of pockets) {
      const pocketPos: Vector3 = pocket.pos
      if (!pocketPos) continue
      const ballToPocket = target.distanceTo(pocketPos)
      // 切球角余弦：母球→目标球 与 目标球→袋口 的夹角；过小表示几乎打不到，跳过
      const cutCos = cosineTo(cueball.pos, target, pocketPos)
      if (cutCos <= 0.15) continue
      // 角袋在台面四角（|x| 接近 PX），中袋在上下边中点（x≈0）。
      // pocket.pos 已按 R 缩放，PX = tableX + R*(0.8/0.5)，接近半台长。
      const absX = Math.abs(pocketPos.x)
      const hw = (R * 43) * 0.9 // tableX = 43R；超过九成即角袋
      const isCorner = absX > hw
      const pocketRadius = isCorner ? POCKET_RADIUS_CORNER : POCKET_RADIUS_MIDDLE
      const speed = cueSpeedFor(
        cueToBall,
        ballToPocket,
        pocketRadius,
        cutCos,
        0,
        0,
        MARGIN
      )
      if (Number.isFinite(speed) && speed < best) best = speed
    }

    if (!Number.isFinite(best)) return FALLBACK
    const power = best * MARGIN
    return Math.max(SMART_MIN, Math.min(SMART_MAX, power))
  } catch {
    return FALLBACK
  }
}

/** 目标球处「母球来向」与「去袋方向」的夹角余弦。 */
function cosineTo(cuePos: Vector3, target: Vector3, pocketPos: Vector3): number {
  const ax = target.x - cuePos.x
  const ay = target.y - cuePos.y
  const bx = pocketPos.x - target.x
  const by = pocketPos.y - target.y
  const la = Math.hypot(ax, ay)
  const lb = Math.hypot(bx, by)
  if (la <= 1e-6 || lb <= 1e-6) return 0
  return (ax * bx + ay * by) / (la * lb)
}
