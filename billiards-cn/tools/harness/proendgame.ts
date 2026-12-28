/**
 * v2.5.4 回归探针：8 球专业 AI 终局（对手已无球）不得防守空转。
 *
 * 用户实录（eightball 7 杆片段）：对手花色已清完，AI 仍连续 7 杆走
 * def:snooker / def:touch 贴球轻推，既不进攻也不把球推向袋口。
 * 这里固化其中三个真实局面，断言：
 *   1. 决策路径不得为防守路径（def:*）；
 *   2. 真实物理模拟下至少 2 杆打进己方球。
 *
 * 用法：npx --no-install tsx tools/harness/proendgame.ts
 */
import "./predom"
import { Table } from "../../src/model/table"
import { Ball, State } from "../../src/model/ball"
import { AimCalculator } from "../../src/network/bot/aimcalculator"
import { Cue } from "../../src/view/cue"
import { AimEvent } from "../../src/events/aimevent"
import { Vector3 } from "three"
import { DIFFICULTY } from "../../src/network/bot/difficulty"
import { Professional } from "../../src/network/bot/strategies/professional"

const STEP = 0.001953125

interface Scene {
  shot: number
  cue: [number, number]
  /** 其它在桌球的 label 与坐标（含 8 号黑八） */
  balls: [number, number, number][]
}

const SCENES: Scene[] = [
  {
    shot: 21,
    cue: [1.0341, -0.231],
    balls: [
      [8, -1.3015, -0.4407],
      [12, 0.7681, 0.6815],
      [14, 0.3583, 0.6116],
      [15, 0.6984, 0.6314],
    ],
  },
  {
    shot: 23,
    cue: [-0.7371, -0.4902],
    balls: [
      [8, -0.299, -0.2556],
      [12, 0.7749, 0.6319],
      [14, 0.3583, 0.6116],
      [15, 0.2881, 0.3497],
    ],
  },
  {
    shot: 25,
    cue: [-1.1756, -0.2545],
    balls: [
      [8, -0.7145, 0.5338],
      [12, 0.7749, 0.6319],
      [14, 0.4419, 0.6733],
      [15, 1.3617, 0.6889],
    ],
  },
]

function runScene(sc: Scene, calculator: AimCalculator) {
  const balls: Ball[] = []
  const present = new Map<number, [number, number]>(
    sc.balls.map(([l, x, y]) => [l, [x, y]])
  )
  for (let i = 0; i < 16; i++) {
    const b = new Ball(new Vector3(0, 0, 0), undefined, i === 0 ? null : i)
    const p = i === 0 ? sc.cue : present.get(i)
    if (p) b.pos.set(p[0], p[1], 0)
    else {
      b.pos.set(-99, -99, 0)
      b.state = State.InPocket
    }
    balls.push(b)
  }
  const table = new Table(balls)
  table.cue = new Cue()
  table.cueball = balls[0]
  const targets = balls.filter(
    (b) => b.onTable() && (b.label ?? 0) >= 9 && (b.label ?? 0) <= 15
  )
  const strategy = new Professional(DIFFICULTY.Professional)
  const events = strategy.aim(
    {
      table,
      cueBall: balls[0],
      validTargetBalls: targets,
      opponentBalls: [],
      ballInHand: false,
      pockets: calculator.pockets,
      ruleName: "eightball",
      onEightBall: false,
      isBreak: false,
      potStreak: 0,
    } as any,
    calculator
  )

  const last = events[events.length - 1] as any
  const aimJson = last?.tablejson?.aim
  const aim = aimJson
    ? AimEvent.fromJson(aimJson)
    : (events.find((e) => e instanceof AimEvent) as AimEvent)
  table.cue!.aim = aim
  table.hit()
  const before = new Set(balls.filter((b) => b.onTable()).map((b) => b.label))
  let guard = 0
  while (!table.allStationary() && guard++ < 200000) table.advance(STEP)
  const potted = balls
    .filter((b) => before.has(b.label) && !b.onTable() && b.label !== 0)
    .map((b) => b.label)
  const scratch = !balls[0].onTable()
  return { shot: sc.shot, path: strategy.lastShotPath || "?", potted, scratch }
}

/**
 * v2.10.4：固定出杆噪声种子，消除 CI 偶发波动。
 * 专业档出杆噪声由 decision/error.ts 按难度动态缩放，同一局面连续跑 10 次
 * 约 1 次两杆同时打丢（终局进球 1/3 < 2），导致与代码改动无关的红灯。
 * 用确定性 PRNG 后，只要 AI 决策或物理退化仍会立刻失败，且回归可复现；
 * 其它探针（botcheck 24 局 / foulaudit 10 局）继续用真实 Math.random 做统计。
 */
function seedRandom(seed: number): () => void {
  const orig = Math.random
  let a = seed >>> 0
  Math.random = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return () => {
    Math.random = orig
  }
}

function main() {
  const restoreRandom = seedRandom(42)
  try {
    runMain()
  } finally {
    restoreRandom()
  }
}

function runMain() {
  const calculator = new AimCalculator()
  const results = SCENES.map((sc) => runScene(sc, calculator))
  for (const r of results) {
    console.log(
      `  shot #${r.shot}: path=${r.path} potted=[${r.potted.join(",")}] scratch=${r.scratch}`
    )
  }
  const defensive = results.filter((r) => r.path.startsWith("def:"))
  const pottedCount = results.filter((r) => r.potted.length > 0).length
  if (defensive.length > 0) {
    console.error(`✗ 终局出现 ${defensive.length} 杆无效防守（def:*）`)
    process.exitCode = 1
  }
  if (pottedCount < 2) {
    console.error(`✗ 终局进球不足：${pottedCount}/${results.length}（应 ≥2）`)
    process.exitCode = 1
  }
  if (!process.exitCode)
    console.log("✓ proendgame.ts 通过（无无效防守，主动进攻并进球）")
}

main()
