/** @jest-environment node */
import { Vector3 } from "three"
import { Table } from "../src/model/table"
import { Ball } from "../src/model/ball"
import { TableGeometry } from "../src/view/tablegeometry"
import { Cue } from "../src/view/cue"
import { AimCalculator } from "../src/network/bot/aimcalculator"
import { DIFFICULTY } from "../src/network/bot/difficulty"
import { Professional } from "../src/network/bot/strategies/professional"
import { chooseBallInHandPosition } from "../src/network/bot/decision/ballinhand"
import { describeOpenTable } from "../src/network/bot/decision/diagnostic"
import { AimEvent } from "../src/events/aimevent"
import { Outcome, OutcomeType } from "../src/model/outcome"

type BS = [index: number, label: number | null, x: number, y: number]

/**
 * 回归：用户 eightball 回放（2026-12-24 16:28）三处专业档 AI 决策问题。
 *  ① 第 3 杆：开放球台花色 6 < 全色 7，AI 自由球却打进 1 号全色定错组；
 *  ② 第 8 杆：解球/防守选出「击球后无球碰库」犯规杆，送对手自由球；
 *  ③ 第 16 杆：兜底安全球把 3 号推向黑 8，致黑 8 提前落袋直接判负。
 */
function setup(data: BS[]) {
  const balls = data.map(([_index, label, x, y]) => {
    const b = new Ball(new Vector3(x, y, 0), undefined, label ?? 0)
    b.setStationary()
    return b
  })
  const table = new Table(balls)
  table.cue = new Cue()
  return { table, balls }
}

function simulate(table: Table, aim: AimEvent) {
  table.cue!.aim = aim
  table.cue!.hit(table.cueball)
  let guard = 0
  while (!table.allStationary() && guard++ < 300000) {
    table.advance(0.001953125)
  }
  const pots = Outcome.pots(table.outcome).map((b) => b.label)
  const first = Outcome.firstCollision(
    Outcome.cueBallFirst(table.cueball, table.outcome)
  )
  const cushionAfter =
    first !== undefined &&
    table.outcome
      .slice(table.outcome.indexOf(first) + 1)
      .some((o) => o.type === OutcomeType.Cushion)
  return {
    pots,
    cushionAfter,
    cuePotted: !table.cueball.onTable(),
    foul: !table.cueball.onTable() || (pots.length === 0 && !cushionAfter),
  }
}

const shot3: BS[] = [
  [0, null, -0.0025, 0.2559],
  [1, 1, -0.0698, -0.5631],
  [2, 2, 0.7527, -0.1466],
  [3, 3, 0.9156, -0.6863],
  [4, 4, 0.9571, 0.4914],
  [5, 5, 0.7181, -0.587],
  [6, 6, 1.0834, 0.2495],
  [7, 7, -0.6762, 0.0736],
  [8, 8, 1.0503, -0.4503],
  [10, 10, 0.9491, -0.542],
  [11, 11, 0.3955, -0.5373],
  [12, 12, 0.9976, -0.4964],
  [13, 13, 1.4041, -0.2082],
  [14, 14, 1.313, -0.1811],
  [15, 15, 1.0546, 0.6872],
]

const shot8: BS[] = [
  [0, null, 0.9177, -0.5595],
  [3, 3, 0.9156, -0.6863],
  [5, 5, 0.7181, -0.587],
  [8, 8, 1.327, -0.6744],
  [10, 10, 0.6461, -0.2219],
  [11, 11, 0.3955, -0.5373],
  [12, 12, 1.1536, -0.6877],
  [13, 13, 1.4022, -0.4898],
  [14, 14, 0.9367, 0.2279],
  [15, 15, 1.0546, 0.6872],
]

const shot16: BS[] = [
  [0, null, -0.3911, -0.4195],
  [3, 3, 0.9125, -0.6827],
  [8, 8, 1.327, -0.6744],
  [12, 12, -0.3178, -0.2023],
]

function run(data: BS[], targets: number[], opponents: number[], ballInHand = false) {
  const { table, balls } = setup(data)
  const cue = balls[0]
  const calc = new AimCalculator()
  const t = balls.filter((b) => targets.includes(b.label ?? -99))
  const op = balls.filter((b) => opponents.includes(b.label ?? -99))
  const ctx: any = {
    table, cueBall: cue, validTargetBalls: t, ballInHand: false,
    pockets: calc.pockets, ruleName: "eightball", opponentBalls: op,
  }
  if (ballInHand) {
    const bic = chooseBallInHandPosition(
      table, t, DIFFICULTY.Professional, calc, ctx, () => new Vector3(0, 0, 0)
    )
    cue.pos.copy(bic.pos)
    cue.setStationary()
  }
  const pro = new Professional(DIFFICULTY.Professional)
  const ev = pro.aim(ctx, calc)
  const aj = (ev[ev.length - 1] as any).tablejson.aim
  return { table, pro, sim: simulate(table, AimEvent.fromJson(aj)), targetSet: new Set(t) }
}

describe("专业档 AI 开放球台与犯规闸门（v2.7.2）", () => {
  beforeAll(() => {
    // node 环境下给 Cue / 贴图工厂提供最小 DOM 桩（与 tools/harness/predom.ts 同源）
    const noop = () => {}
    const el: any = new Proxy(
      { style: {}, classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
        setAttribute: noop, getAttribute: () => null, appendChild: noop, removeChild: noop,
        addEventListener: noop, removeEventListener: noop, querySelector: () => null,
        querySelectorAll: () => [], getContext: () => null, append: noop, remove: noop,
        focus: noop, width: 0, height: 0 },
      { get: (t, p) => (p in t ? t[p] : noop) }
    )
    ;(globalThis as any).document = {
      getElementById: () => null,
      createElement: () => el,
      createElementNS: () => el,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: noop,
      removeEventListener: noop,
      body: el,
    }
    ;(globalThis as any).window = {
      devicePixelRatio: 1,
      addEventListener: noop,
      removeEventListener: noop,
      location: { href: "", search: "" },
      matchMedia: () => ({ matches: false, addEventListener: noop, removeEventListener: noop }),
    }
    ;(globalThis as any).requestAnimationFrame = noop
    TableGeometry.configureForRule("eightball", 10)
  })

  test("第 3 杆：开放球台自由球优先打数量少的花色，不打 1 号全色", () => {
    const all = shot3.slice(1)
    const open = describeOpenTable(
      all.map(([_i, label]) => new Ball(new Vector3(0, 0, 0), undefined, label ?? 0))
    )
    expect(open).toEqual({ solids: 7, stripes: 6, advantage: "stripe" })
    const targets = [1, 2, 3, 4, 5, 6, 7, 10, 11, 12, 13, 14, 15]
    const r = run(shot3, targets, [], true)
    expect(r.sim.pots.length).toBeGreaterThan(0)
    expect(r.sim.pots[0]).toBeGreaterThanOrEqual(9) // 花色
    expect(r.sim.pots).not.toContain(1)
    expect(r.sim.foul).toBe(false)
  })

  test("第 8 杆：不再打出「击球后无球碰库」犯规", () => {
    const r = run(shot8, [3, 5], [10, 11, 12, 13, 14, 15])
    expect(r.sim.foul).toBe(false)
    expect(r.sim.cushionAfter || r.sim.pots.length > 0).toBe(true)
  })

  test("第 16 杆：不再把黑 8 撞进袋（不提前判负）", () => {
    const r = run(shot16, [3], [12])
    expect(r.sim.pots).not.toContain(8)
    expect(r.sim.foul).toBe(false)
  })
})
