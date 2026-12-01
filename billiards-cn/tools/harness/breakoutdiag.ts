/**
 * v1.19.1 诊断：破堆（breakout）在「无候选」局面下的命中率与收益分布。
 *
 * 为什么单独写：botmatch 只能看到「破堆占全部出杆的 5%」，看不到剩下的
 * 95% 无候选局面里 planBreakout 是**没找到堆**、**母球打不到**、还是
 * **撞完仍然没球打**。这三种根因的修法完全不同，必须分开计数。
 *
 * 用法：npx tsx tools/harness/breakoutdiag.ts [局数]
 */
import "./predom"
import { Table } from "../../src/model/table"
import { Ball } from "../../src/model/ball"
import { R } from "../../src/model/physics/constants"
import { TableGeometry } from "../../src/view/tablegeometry"
import { Professional } from "../../src/network/bot/strategies/professional"
import { AimCalculator } from "../../src/network/bot/aimcalculator"
import { Cue } from "../../src/view/cue"
import { AimEvent } from "../../src/events/aimevent"
import { EventType } from "../../src/events/eventtype"
import { Vector3 } from "three"
import { Rack } from "../../src/utils/rack"
import { DIFFICULTY } from "../../src/network/bot/difficulty"
import {
  planBreakout,
  diagnoseBreakout,
} from "../../src/network/bot/decision/breakout"
import { planCombo, comboStats } from "../../src/network/bot/decision/combo"
import { planBank, bankStats } from "../../src/network/bot/decision/bank"

const STEP = 0.001953125
const GUARD = 300000

function mulberry32(seed: number) {
  return function () {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = Math.imul(t ^ (t >>> 7), 61 | t) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function makeBalls(): Ball[] {
  const balls: Ball[] = [new Ball(new Vector3(0, 0, 0), undefined, 0)]
  for (let l = 1; l <= 7; l++) balls.push(new Ball(new Vector3(0, 0, 0), undefined, l))
  balls.push(new Ball(new Vector3(0, 0, 0), undefined, 8))
  for (let l = 9; l <= 15; l++) balls.push(new Ball(new Vector3(0, 0, 0), undefined, l))
  return balls
}

let n = 0
let noCand = 0
let hit = 0
const gains: number[] = []
const comboGeo: number[] = []
let comboHit = 0
let comboVerifyFail = 0
const bankGeo: number[] = []
let bankHit = 0
let bankVerifyFail = 0
const reasons: Record<string, number> = {}

for (let m = 0; m < Number(process.argv[2] ?? 3); m++) {
  const rnd = mulberry32(20261201 + m * 7919)
  const balls = makeBalls()
  const table = new Table(balls)
  table.cue = new Cue()
  table.cueball = balls[0]
  const pos = Rack.trianglePositions()
  balls[0].pos.set(-TableGeometry.X / 2, 0, 0)
  balls[0].setStationary()
  for (let i = 0; i < pos.length; i++) {
    balls[i + 1].pos.copy(pos[i])
    balls[i + 1].pos.x += (rnd() - 0.5) * 0.05 * R
    balls[i + 1].pos.y += (rnd() - 0.5) * 0.05 * R
    balls[i + 1].setStationary()
  }
  const calculator = new AimCalculator()
  const strategy = new Professional(DIFFICULTY.Professional)
  const remaining = new Set<Ball>(balls.filter((b) => b.label >= 1 && b.label <= 7))

  for (let shot = 0; shot < 40 && remaining.size > 0; shot++) {
    const ctx: any = {
      table,
      cueBall: balls[0],
      validTargetBalls: [...remaining],
      ballInHand: false,
      pockets: calculator.pockets,
      ruleName: "eightball",
      opponentBalls: balls.filter((b) => b.label >= 9 && b.onTable()),
    }
    const events = strategy.aim(ctx, calculator) as any[]
    if (!events.length) break
    n++
    if ((strategy as any).lastNoCand) {
      noCand++
      const d = strategy.lastDecision
      if (d) {
        const plan = planBreakout(d)
        const diag = diagnoseBreakout(d)
        if (plan) {
          hit++
          gains.push(plan.gain)
        } else {
          for (const r of diag) reasons[r] = (reasons[r] ?? 0) + 1
        }
        const cs = comboStats(d)
        comboGeo.push(cs.count)
        const cp = planCombo(d)
        if (cp) comboHit++
        else if (cs.count > 0) comboVerifyFail += cs.count
        const bs = bankStats(d)
        bankGeo.push(bs.count)
        const bp = planBank(d)
        if (bp) bankHit++
        else if (bs.count > 0) bankVerifyFail += bs.count
      } else {
        reasons["无lastDecision"] = (reasons["无lastDecision"] ?? 0) + 1
      }
    }
    const hitEv = events.find((e: any) => e.type === EventType.HIT)
    if (!hitEv) break
    table.outcome = []
    table.cue!.aim = AimEvent.fromJson(hitEv.tablejson.aim)
    table.cue!.hit(table.cueball)
    let g = 0
    try {
      while (!table.allStationary() && g++ < GUARD) table.advance(STEP)
    } catch {
      break // 物理引擎边界（球堆过密），本局作废
    }
    for (const b of table.balls) {
      if (b !== balls[0] && remaining.has(b) && !b.onTable()) remaining.delete(b)
    }
  }
}

const avg = gains.length ? gains.reduce((a, b) => a + b, 0) / gains.length : 0
console.log(
  `总杆=${n} 无候选=${noCand} (${((noCand / Math.max(1, n)) * 100).toFixed(1)}%) ` +
    `破堆命中=${hit} (${((hit / Math.max(1, noCand)) * 100).toFixed(1)}% of 无候选) ` +
    `平均gain=${avg.toFixed(2)}`
)
console.log("未命中原因:", JSON.stringify(reasons))
console.log(
  `组合球几何候选 合计=${comboGeo.reduce((a, b) => a + b, 0)} 非零局面=${comboGeo.filter((x) => x > 0).length}/${comboGeo.length} ` +
    `上线成功=${comboHit} 验证失败候选=${comboVerifyFail}`
)
console.log(
  `翻袋几何候选 合计=${bankGeo.reduce((a, b) => a + b, 0)} 非零局面=${bankGeo.filter((x) => x > 0).length}/${bankGeo.length} ` +
    `上线成功=${bankHit} 验证失败候选=${bankVerifyFail}`
)
