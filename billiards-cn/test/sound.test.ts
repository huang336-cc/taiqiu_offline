/**
 * 声音系统回归测试（v2.5.7）
 *
 * 覆盖：首杆解锁（不依赖 navigator.userActivation）、3D 距离衰减参数、
 * 落袋按球去重与连续进球、极短窗口类别节流、并发上限抢占。
 */

const mockState: any = {
  sources: [] as any[],
  panners: [] as any[],
  resumeCalls: 0,
  now: 1000,
}

jest.mock("three", () => {
  const param = (v: any = 0) => ({ value: v })
  const node = (extra: any = {}) => ({
    connect: jest.fn(),
    disconnect: jest.fn(),
    ...extra,
  })
  class FakeAudioContext {
    state = "suspended"
    destination = {}
    listener = {
      positionX: param(), positionY: param(), positionZ: param(),
      forwardX: param(), forwardY: param(), forwardZ: param(),
    }
    resume() {
      mockState.resumeCalls++
      this.state = "running"
      return Promise.resolve()
    }
    createGain() { return node({ gain: param(1) }) }
    createDynamicsCompressor() {
      return node({
        threshold: param(), knee: param(), ratio: param(),
        attack: param(), release: param(),
      })
    }
    createDelay() { return node({ delayTime: param() }) }
    createBiquadFilter() { return node({ type: "", frequency: param() }) }
    createPanner() {
      const p = node({
        panningModel: "", distanceModel: "",
        refDistance: 1, maxDistance: 1, rolloffFactor: 1,
        positionX: param(), positionY: param(), positionZ: param(),
      })
      mockState.panners.push(p)
      return p
    }
    createBufferSource() {
      const s = node({
        buffer: null, playbackRate: param(1), onended: null,
        start: jest.fn(), stop: jest.fn(),
      })
      mockState.sources.push(s)
      return s
    }
  }
  return {
    AudioListener: class {
      context = new FakeAudioContext()
    },
    AudioLoader: class {
      load(_url: string, _onLoad: any) { /* 测试直接注入 buffer */ }
    },
    Vector3: class {
      x = 0; y = 0; z = 0
      set(x: number, y: number, z: number) { this.x = x; this.y = y; this.z = z; return this }
    },
  }
})

import { Sound } from "../src/view/sound"

const FAKE_BUFFER = { duration: 0.2 } as any

function makeSound() {
  const s = new Sound(true)
  // 给全部变体注入同一个假 buffer，避免依赖真实 ogg 解码
  const LIB_FILES = [
    "sfx/collision_soft.ogg", "sfx/collision_clack.ogg", "sfx/collision_mid.ogg",
    "sfx/collision_hard.ogg", "sfx/cushion_tight.ogg", "sfx/cushion_full.ogg",
    "sfx/cue_tight.ogg", "sfx/cue_full.ogg", "sfx/cue_s1.ogg", "sfx/cue_s2.ogg",
    "sfx/pot_sink_1.ogg", "sfx/pot_sink_2.ogg", "sfx/pot_sink_3.ogg",
    "sfx/pot_sink_4.ogg", "sfx/pot_sink_5.ogg", "sfx/pot_light.ogg",
    "sfx/pot_sink_6.ogg", "sfx/pot_mid.ogg", "sfx/pot_sink_7.ogg",
    "sfx/pot_heavy_4.ogg", "sfx/pot_sink_8.ogg", "sfx/pot_heavy_3.ogg",
    "sfx/pot_heavy_2.ogg", "sfx/pot_heavy_5.ogg", "sfx/pot_heavy_1.ogg",
  ]
  for (const f of LIB_FILES) (s as any).buffers.set(f, FAKE_BUFFER)
  return s
}

const pot = (id: number, speed = 2.5) => ({
  type: "Pot", incidentSpeed: speed,
  ballA: { id, pos: { x: 0.1, y: 0.2 } },
})
describe("Sound 音效系统", () => {
  let nowSpy: jest.SpyInstance

  beforeEach(() => {
    mockState.sources = []
    mockState.panners = []
    mockState.resumeCalls = 0
    mockState.now = 1000
    nowSpy = jest.spyOn(performance, "now").mockImplementation(() => mockState.now)
    delete (navigator as any).userActivation
    window.localStorage.clear()
  })

  afterEach(() => {
    nowSpy.mockRestore()
  })

  test("suspended 且无 userActivation 时仍解锁并发出首杆音效", () => {
    const s = makeSound()
    s.outcomeToSound({ type: "Hit", incidentSpeed: 4, ballA: { id: 0, pos: { x: 0, y: 0 } } })
    expect(mockState.resumeCalls).toBeGreaterThan(0)
    expect(mockState.sources.length).toBe(1)
    expect(mockState.sources[0].start).toHaveBeenCalled()
    expect(mockState.panners[0].refDistance).toBe(2.5)
    expect(mockState.panners[0].rolloffFactor).toBe(0.55)
  })

  test("同一球 250ms 内落袋只响一次，不同球连续落袋都能听见", () => {
    const s = makeSound()
    s.outcomeToSound(pot(1))
    mockState.now += 80
    s.outcomeToSound(pot(1)) // 同球重复上报 → 吞掉
    expect(mockState.sources.length).toBe(1)
    mockState.now += 80
    s.outcomeToSound(pot(2)) // 不同球，间隔 160ms > 60ms → 应发声
    expect(mockState.sources.length).toBe(2)
    mockState.now += 100
    s.outcomeToSound(pot(1)) // 距同球首次 260ms > 250ms → 应发声
    expect(mockState.sources.length).toBe(3)
  })

  test("同一瞬间两球落袋只响一声，被吞的球不会永久失声", () => {
    const s = makeSound()
    s.outcomeToSound(pot(1))
    mockState.now += 20
    s.outcomeToSound(pot(2)) // 全局 60ms 窗口内 → 吞掉
    expect(mockState.sources.length).toBe(1)
    mockState.now += 100
    s.outcomeToSound(pot(2)) // 球 2 未被拉黑 → 补响
    expect(mockState.sources.length).toBe(2)
  })

  test("回放与实时走同一套去重和节流规则", () => {
    const s = makeSound()
    s.playSfxEvent(3, 2.5, 0, 0)
    mockState.now += 30
    s.playSfxEvent(3, 2.5, 0, 0)
    expect(mockState.sources.length).toBe(1)
    s.playSfxEvent(1, 3, 0, 0)
    mockState.now += 10
    s.playSfxEvent(1, 3, 0, 0) // Collision 22ms 窗口内
    expect(mockState.sources.length).toBe(2)
  })

  test("并发达到上限后强音抢占最弱一路，活跃源不超上限", () => {
    const s = makeSound()
    for (let i = 1; i <= 20; i++) {
      mockState.now += 70
      // 速度 0.1 → 音量最低，速度 3.2 → 音量最高
      s.outcomeToSound(pot(i, i <= 14 ? 0.1 : 3.2))
    }
    expect((s as any).activeVoices.size).toBeLessThanOrEqual(14)
  })
})
