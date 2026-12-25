/** @jest-environment node */
import { Vector3 } from "three"
import { Ball, State } from "../src/model/ball"
import { AimEvent } from "../src/events/aimevent"
import { ReplayTimeline, encodeBallState, FRAME_MS } from "../src/replay/ReplayTimeline"
import { buildReplayExport } from "../src/replay/replay-export"
import {
  clearAiDecisions,
  describeOpenTable,
  getAiDecisions,
  recordAiDecision,
} from "../src/network/bot/decision/diagnostic"

/** v2.7.2：回放导出必须带 AI 判断依据，避免下次只能重跑AI复现。 */
describe("回放决策诊断（v2.7.2）", () => {
  beforeEach(() => clearAiDecisions())

  test("开放球台统计两组数量与优势组", () => {
    const mk = (label: number) => {
      const b = new Ball(new Vector3(0, 0, 0), undefined, label)
      b.setStationary()
      return b
    }
    const targets = [1, 2, 3, 4, 5, 6, 7, 10, 11, 12, 13, 14, 15].map(mk)
    expect(describeOpenTable(targets)).toEqual({
      solids: 7,
      stripes: 6,
      advantage: "stripe",
    })
    expect(describeOpenTable([1, 2, 3, 4].map(mk))).toBeNull()
  })

  test("AI 杆的导出结果附带 aiDecision，玩家杆为 null", () => {
    const shotNumber = 1
    recordAiDecision({
      shotNumber,
      recordedAt: "2026-12-25T00:00:00.000Z",
      profile: "professional",
      strategy: "Professional",
      shotPath: "attack",
      defenseKind: null,
      difficulty: 0.311,
      noCandidate: false,
      legalTargets: [10, 11, 12, 13, 14, 15],
      opponentBalls: [1, 2, 3, 4, 5, 6, 7],
      openTable: { solids: 7, stripes: 6, advantage: "stripe" },
      ballInHand: {
        pos: [0.2, 0.28],
        score: 1.2,
        easiestDifficulty: 0.311,
        risky: false,
        evaluated: 20,
      },
      candidates: [
        {
          label: 14,
          pocket: [1.37, -0.7],
          difficulty: 0.311,
          offenseScore: 0.62,
          cutCos: 0.9,
          scratchRisk: 0.3,
        },
      ],
      candidateCount: 13,
      reason: "开放球台 全色7/花色6，优先花色；路径=attack",
    })
    expect(Object.keys(getAiDecisions())).toEqual(["1"])

    const ballCount = 2
    const frameCount = 2
    const pos = new Float32Array(frameCount * ballCount * 3)
    const state = new Uint8Array(frameCount * ballCount)
    for (let i = 0; i < frameCount * ballCount; i++) {
      state[i] = encodeBallState(State.Stationary)
    }
    const aim = new AimEvent()
    aim.i = 0
    aim.angle = -1.79
    aim.power = 2.4
    const timeline = new ReplayTimeline(
      [
        {
          startFrame: 0,
          frameCount,
          pos,
          state,
          aim,
          owner: "ai",
          durationMs: frameCount * FRAME_MS,
          potFrames: [],
          scoreAfter: null,
        },
        {
          startFrame: frameCount,
          frameCount,
          pos,
          state,
          aim,
          owner: "player",
          durationMs: frameCount * FRAME_MS,
          potFrames: [],
          scoreAfter: null,
        },
      ],
      ballCount
    )
    const payload = buildReplayExport({
      timeline,
      rule: "eightball",
      ballMeta: [
        { index: 0, label: null, color: "#ffffff", striped: false },
        { index: 1, label: 1, color: "#d9a800", striped: false },
      ],
    }) as any
    expect(payload.shots[0].aiDecision.shotPath).toBe("attack")
    expect(payload.shots[0].aiDecision.openTable.advantage).toBe("stripe")
    expect(payload.shots[0].aiDecision.ballInHand.pos).toEqual([0.2, 0.28])
    expect(payload.shots[0].aiDecision.candidates[0].label).toBe(14)
    expect(payload.shots[1].aiDecision).toBeNull()
  })
})
