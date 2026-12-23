import {
  clearBreakRecord,
  nextStarter,
  recordFrameStarter,
  recordFrameWinner,
} from "../src/utils/breakorder"

const KEY = "billiards_cn_breakorder_v1"

beforeEach(() => {
  localStorage.clear()
})

describe("breakorder", () => {
  test("无记录时首局按 openingBreak 决定，默认玩家先开", () => {
    expect(nextStarter("eightball", "winner")).toBe(0)
    expect(nextStarter("eightball", "alternate", "bot")).toBe(1)
  })

  test("胜方开球：上一局谁赢谁开，换玩法后记录失效", () => {
    recordFrameStarter("eightball", 0)
    recordFrameWinner("eightball", 1)
    expect(nextStarter("eightball", "winner")).toBe(1)
    expect(nextStarter("nineball", "winner", "player")).toBe(0)
  })

  test("轮流开球：严格交替，与胜负无关", () => {
    recordFrameStarter("eightball", 0)
    recordFrameWinner("eightball", 1)
    expect(nextStarter("eightball", "alternate")).toBe(1)
    recordFrameStarter("eightball", 1)
    recordFrameWinner("eightball", 1)
    expect(nextStarter("eightball", "alternate")).toBe(0)
  })

  test("旧存档缺 starter 时轮流开球回落到 winner 取反", () => {
    localStorage.setItem(KEY, JSON.stringify({ rule: "eightball", winner: 1 }))
    expect(nextStarter("eightball", "alternate")).toBe(0)
  })

  test("斯诺克固定玩家先开，不受记录与规则影响", () => {
    recordFrameStarter("snooker", 1)
    recordFrameWinner("snooker", 1)
    expect(nextStarter("snooker", "winner")).toBe(0)
    expect(nextStarter("snooker", "alternate")).toBe(0)
  })

  test("坏存档不抛错并回落默认；clear 后清零", () => {
    localStorage.setItem(KEY, "{not-json")
    expect(nextStarter("eightball", "winner")).toBe(0)
    recordFrameStarter("eightball", 0)
    recordFrameWinner("eightball", 1)
    clearBreakRecord()
    expect(localStorage.getItem(KEY)).toBeNull()
  })
})
