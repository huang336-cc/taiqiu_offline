import { State } from "../src/model/ball"
import type { AimEvent } from "../src/events/aimevent"
import {
  FRAME_MS,
  ReplayTimeline,
  decodeBallState,
  encodeBallState,
  type PotMarker,
  type ReplayScore,
  type ReplaySfxEvent,
  type ShotTimeline,
} from "../src/replay/ReplayTimeline"

function makeShot(
  startFrame: number,
  frameCount: number,
  ballCount: number,
  overrides: Partial<ShotTimeline> = {}
): ShotTimeline {
  const pos = new Float32Array(frameCount * ballCount * 3)
  const state = new Uint8Array(frameCount * ballCount)
  for (let f = 0; f < frameCount; f++) {
    for (let b = 0; b < ballCount; b++) {
      pos[(f * ballCount + b) * 3] = startFrame + f + b * 0.1
      pos[(f * ballCount + b) * 3 + 1] = 0.5
      pos[(f * ballCount + b) * 3 + 2] = 0
      state[f * ballCount + b] = encodeBallState(State.Stationary, false)
    }
  }
  return {
    startFrame,
    frameCount,
    pos,
    state,
    aim: {} as AimEvent,
    owner: "player",
    durationMs: frameCount * FRAME_MS,
    potFrames: [],
    scoreAfter: null,
    ...overrides,
  }
}

function potMarker(globalFrame: number, ballLabel: number, owner: "player" | "ai"): PotMarker {
  return {
    globalFrame,
    ballIdx: ballLabel - 1,
    ballLabel,
    ballColor: ballLabel === 1 ? "#d9a800" : "#c03030",
    striped: ballLabel > 8,
    pocketIdx: 0,
    owner,
  }
}

function sfx(frame: number, typeCode: number): ReplaySfxEvent {
  return { frame, typeCode, speed: 1, x: 0, y: 0 }
}

describe("回放状态编码", () => {
  test("状态与 offTable 位可无损往返", () => {
    for (const s of [
      State.Stationary,
      State.Rolling,
      State.Sliding,
      State.Falling,
      State.Airborne,
      State.InPocket,
    ]) {
      for (const off of [false, true]) {
        expect(decodeBallState(encodeBallState(s, off))).toEqual({ state: s, offTable: off })
      }
    }
  })

  test("非法状态回落 Stationary，越界位不污染状态", () => {
    expect(encodeBallState("mystery" as State, false)).toBe(encodeBallState(State.Stationary, false))
    expect(decodeBallState(0xff)).toEqual({ state: State.Stationary, offTable: true })
  })
})

describe("ReplayTimeline 查表 API", () => {
  const balls = 3
  const shotA = makeShot(0, 10, balls, {
    potFrames: [potMarker(4, 1, "player"), potMarker(8, 2, "player")],
    sfxEvents: [sfx(2, 0), sfx(6, 1), sfx(10, 3)],
  })
  const shotB = makeShot(10, 12, balls, {
    owner: "ai",
    potFrames: [potMarker(15, 9, "ai")],
    sfxEvents: [sfx(12, 2), sfx(15, 3)],
  })
  const scores: ReplayScore[] = [
    { p1: 0, p2: 0, b: 0, active: 0, startFrame: 0 },
    { p1: 2, p2: 0, b: 0, active: 1, startFrame: 9 },
  ]
  const tl = new ReplayTimeline([shotA, shotB], balls, scores, { scene: "min" })

  test("总帧数与帧/毫秒夹取", () => {
    expect(tl.totalFrames).toBe(22)
    expect(tl.totalMs).toBeCloseTo(22 * FRAME_MS)
    expect(tl.clampFrame(Number.NaN)).toBe(0)
    expect(tl.clampFrame(-5)).toBe(0)
    expect(tl.clampFrame(999)).toBe(21)
    expect(tl.clampFrame(12.7)).toBe(12)
    expect(tl.msToFrame(0)).toBe(0)
    expect(tl.msToFrame(10 * FRAME_MS + 1)).toBe(10)
    expect(tl.msToFrame(1e9)).toBe(21)
  })

  test("locate 落在每一杆的正确局部帧；空时间轴返回 null", () => {
    expect(tl.locate(0)).toEqual({ shot: shotA, localFrame: 0 })
    expect(tl.locate(9)).toEqual({ shot: shotA, localFrame: 9 })
    expect(tl.locate(10)).toEqual({ shot: shotB, localFrame: 0 })
    expect(tl.locate(21)).toEqual({ shot: shotB, localFrame: 11 })
    expect(new ReplayTimeline([], 3).locate(0)).toBeNull()
  })

  test("readBall / readState 读取指定帧与球，落袋或台外视为不可见", () => {
    const out = { x: 0, y: 0, z: 0 }
    expect(tl.readBall(12, 1, out)).toBe(true)
    expect(out.x).toBeCloseTo(12 + 0.1)
    expect(out.y).toBeCloseTo(0.5)
    expect(tl.readBall(12, 3, out)).toBe(false)
    expect(tl.readBall(12, -1, out)).toBe(false)

    shotB.state[0 * balls + 0] = encodeBallState(State.InPocket, false)
    expect(tl.readBall(10, 0, out)).toBe(false)
    shotB.state[0 * balls + 0] = encodeBallState(State.Rolling, true)
    expect(tl.readBall(10, 0, out)).toBe(false)
    expect(tl.readState(10, 0)).toBe(encodeBallState(State.Rolling, true))
  })

  test("scoreAt 取不晚于该帧的最后一份快照", () => {
    expect(tl.scoreAt(0)?.p1).toBe(0)
    expect(tl.scoreAt(8)?.p1).toBe(0)
    expect(tl.scoreAt(9)?.p1).toBe(2)
    expect(tl.scoreAt(21)?.active).toBe(1)
  })

  test("sfxBetween 只返回开闭区间 (from, to] 内事件并按帧稳定排序", () => {
    expect(tl.sfxBetween(0, 10).map((e) => e.frame)).toEqual([2, 6, 10])
    expect(tl.sfxBetween(10, 16).map((e) => e.frame)).toEqual([12, 15])
    expect(tl.sfxBetween(3, 5)).toEqual([])
  })

  test("allPotMarkers 汇总并按帧排序，pocketedAt 在无球色快照时按回滚累积", () => {
    expect(tl.allPotMarkers().map((m) => m.ballLabel)).toEqual([1, 2, 9])
    expect(tl.pocketedAt(3)).toEqual({ p1: [], p2: [] })
    expect(tl.pocketedAt(8).p1.map((b) => b.label)).toEqual([1, 2])
    expect(tl.pocketedAt(15).p2.map((b) => b.label)).toEqual([9])
  })

  test("有录制快照时 pocketedAt 优先取快照，来回 seek 结果稳定", () => {
    const snap: ReplayScore = {
      p1: 1,
      p2: 0,
      b: 0,
      active: 0,
      startFrame: 5,
      p1Balls: [{ label: 7, color: "#222", striped: false }],
      p2Balls: [],
    }
    const withSnap = new ReplayTimeline([shotA], balls, [snap])
    // 快照生效前回退到 potMarkers；生效后优先采用录制快照，来回 seek 不漂移
    expect(withSnap.pocketedAt(3)).toEqual({ p1: [], p2: [] })
    expect(withSnap.pocketedAt(4).p1.map((b) => b.label)).toEqual([1])
    expect(withSnap.pocketedAt(5).p1.map((b) => b.label)).toEqual([7])
    expect(withSnap.pocketedAt(1).p1).toEqual([])
    expect(withSnap.pocketedAt(20).p1.map((b) => b.label)).toEqual([7])
  })
})
