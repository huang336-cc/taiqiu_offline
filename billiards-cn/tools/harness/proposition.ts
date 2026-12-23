/**
 * v2.5.5 回归探针：8 球专业 AI 的下一杆叫位 / K 球思路。
 *
 * 用户反馈「8 球专业 AI 欠缺为下一杆 K 球思路，下一个球的叫位不行，
 * 不要越改越蠢」。本探针用固定种子的 20 个「半台聚堆」局面（本方 1~7
 * 集中在右半台、母球在左半台）驱动真实决策 + 真实物理模拟，度量：
 *   - 进球率：不能为了走位放弃进球（防越改越蠢）
 *   - 下一杆有球可打率 / 停死率：叫位质量的直接体现
 *   - 下一杆最佳难度与 K 球线路评分：验证「本杆为下一杆铺路」
 *
 * 用法：npx --no-install tsx tools/harness/proposition.ts
 */
import "./predom"
import { Table } from "../../src/model/table"
import { Ball } from "../../src/model/ball"
import { AimCalculator } from "../../src/network/bot/aimcalculator"
import { Cue } from "../../src/view/cue"
import { AimEvent } from "../../src/events/aimevent"
import { EventType } from "../../src/events/eventtype"
import { Outcome } from "../../src/model/outcome"
import { Vector3 } from "three"
import { R } from "../../src/model/physics/constants"
import { TableGeometry } from "../../src/view/tablegeometry"
import { DIFFICULTY } from "../../src/network/bot/difficulty"
import { Professional } from "../../src/network/bot/strategies/professional"
import { buildDecisionContext } from "../../src/network/bot/decision/shotcontext"
import { enumerateCandidates } from "../../src/network/bot/decision/offense"

const STEP = 0.001953125
const SEEDS = 20

function mulberry32(seed: number) {
  return function () {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = Math.imul(t ^ (t >>> 7), 61 | t) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function placeScene(rnd: () => number): Ball[] {
  const balls: Ball[] = [new Ball(new Vector3(0, 0, 0), undefined, 0)]
  for (let l = 1; l <= 15; l++) {
    balls.push(new Ball(new Vector3(0, 0, 0), undefined, l))
  }
  const X = TableGeometry.X - 2.3 * R
  const Y = TableGeometry.Y - 2.3 * R
  const placed: Vector3[] = []
  const put = (b: Ball, zoneX0: number, zoneX1: number) => {
    for (let a = 0; a < 400; a++) {
      const p = new Vector3(
        zoneX0 + rnd() * (zoneX1 - zoneX0),
        (rnd() * 2 - 1) * Y,
        0
      )
      if (placed.every((q) => q.distanceTo(p) >= 2.35 * R)) {
        b.pos.copy(p)
        b.setStationary()
        placed.push(p)
        return
      }
    }
    throw new Error("布球失败")
  }
  // 母球在左半台，本方 1~7 集中在右半台（叫位 / K 球最有价值的一类球型）
  put(balls[0], -0.8 * X, -0.3 * X)
  for (let l = 1; l <= 7; l++) put(balls[l], 0.05 * X, X)
  put(balls[8], -0.2 * X, 0.2 * X)
  for (let l = 9; l <= 15; l++) put(balls[l], -X, 0.2 * X)
  return balls
}

function simulate(table: Table, aim: AimEvent) {
  table.outcome = []
  table.cue!.aim = aim
  table.cue!.hit(table.cueball)
  let guard = 0
  while (!table.allStationary() && guard++ < 300000) table.advance(STEP)
}

function main() {
  const calculator = new AimCalculator()
  const strategy = new Professional(DIFFICULTY.Professional)
  let total = 0
  let pottedShots = 0
  let nextEasy = 0
  let dead = 0
  let nextDiffSum = 0
  let qualitySum = 0
  let kBallSum = 0
  let openedSum = 0

  for (let seed = 1; seed <= SEEDS; seed++) {
    const balls = placeScene(mulberry32(seed * 7919 + 13))
    const table = new Table(balls)
    table.cue = new Cue()
    table.cueball = balls[0]
    const mine = balls.filter((b) => b.label! >= 1 && b.label! <= 7)
    const theirs = balls.filter((b) => b.label! >= 9)
    const events = strategy.aim({
      table,
      cueBall: balls[0],
      validTargetBalls: mine,
      opponentBalls: theirs,
      ballInHand: false,
      pockets: calculator.pockets,
      ruleName: "eightball",
      onEightBall: false,
      isBreak: false,
      potStreak: 0,
    } as any, calculator) as any[]
    const hit = events.find((e) => e.type === EventType.HIT) ?? events[events.length - 1]
    if (!hit?.tablejson) continue
    total++
    simulate(table, AimEvent.fromJson(hit.tablejson.aim))
    qualitySum += strategy.lastPositionQuality ?? 0
    kBallSum += strategy.lastKBallScore ?? 0
    openedSum += strategy.lastOpenedCount ?? 0

    const potted = Outcome.pots(table.outcome).filter((b) => mine.includes(b))
    if (potted.length === 0 || !balls[0].onTable()) continue
    pottedShots++

    const remaining = mine.filter((b) => b.onTable() && !potted.includes(b))
    if (remaining.length === 0) {
      nextEasy++
      continue
    }
    const dctx = buildDecisionContext({
      table,
      cueBall: balls[0],
      validTargetBalls: remaining,
      ballInHand: false,
      pockets: calculator.pockets,
      ruleName: "eightball",
    } as any, DIFFICULTY.Professional, calculator)
    const cands = enumerateCandidates(dctx, 0.15)
    const good = cands.filter(
      (c) => c.difficulty <= (DIFFICULTY.Professional.offenseThreshold ?? 0.72)
    )
    if (good.length > 0) nextEasy++
    else dead++
    nextDiffSum += cands.length > 0
      ? Math.min(...cands.map((c) => c.difficulty))
      : 1
  }

  const potRate = pottedShots / Math.max(1, total)
  const nextEasyRate = nextEasy / Math.max(1, pottedShots)
  const deadRate = dead / Math.max(1, pottedShots)
  const avgNextDiff = nextDiffSum / Math.max(1, pottedShots)
  console.log(
    `  N=${total}  进球率=${(potRate * 100).toFixed(1)}%  ` +
      `下一杆有球可打=${(nextEasyRate * 100).toFixed(1)}%  停死=${(deadRate * 100).toFixed(1)}%  ` +
      `下一杆最佳难度=${avgNextDiff.toFixed(3)}  ` +
      `规划质量=${(qualitySum / Math.max(1, total)).toFixed(3)}  ` +
      `K球线路=${(kBallSum / Math.max(1, total)).toFixed(3)}  解出被挡球=${(openedSum / Math.max(1, total)).toFixed(2)}`
  )
  const fail: string[] = []
  if (potRate < 0.6) fail.push(`进球率过低 ${(potRate * 100).toFixed(1)}%`)
  if (nextEasyRate < 0.75) fail.push(`下一杆有球可打过低 ${(nextEasyRate * 100).toFixed(1)}%`)
  if (deadRate > 0.12) fail.push(`停死率过高 ${(deadRate * 100).toFixed(1)}%`)
  if (fail.length) {
    console.error("✗ proposition.ts 未通过：" + fail.join("；"))
    process.exitCode = 1
  } else {
    console.log("✓ proposition.ts 通过（进球、叫位与 K 球衔接达标）")
  }
}

main()
