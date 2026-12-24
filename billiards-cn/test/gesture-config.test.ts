import {
  GESTURE_DEFAULTS,
  GESTURE_SENSITIVITY_LEVELS,
  gestureConfig,
  normalizeGestureSensitivity,
} from "../src/events/gesture-config"
import { EdgeSpinController } from "../src/events/edgespin"

describe("手势灵敏度统一配置", () => {
  test("只接受三档并回落到标准档", () => {
    expect(normalizeGestureSensitivity(undefined)).toBe(1)
    expect(normalizeGestureSensitivity("bad")).toBe(1)
    expect(normalizeGestureSensitivity(0.61)).toBe(0.6)
    expect(normalizeGestureSensitivity(1.39)).toBe(1.4)
    for (const v of GESTURE_SENSITIVITY_LEVELS) {
      expect(normalizeGestureSensitivity(v)).toBe(v)
    }
  })

  test("默认系数集中且可通过灵敏度覆盖", () => {
    const cfg = gestureConfig(0.6)
    expect(cfg.topHalfFactor).toBe(GESTURE_DEFAULTS.topHalfFactor)
    expect(cfg.gestureDivisor).toBe(GESTURE_DEFAULTS.gestureDivisor)
    expect(cfg.sensitivity).toBe(0.6)
  })
})

describe("EdgeSpinController 贴边自转", () => {
  const savedWidth = globalThis.innerWidth
  afterEach(() => {
    Object.defineProperty(globalThis, "innerWidth", { value: savedWidth, configurable: true })
  })

  test("未拖动或不在边缘带时不注入位移", () => {
    Object.defineProperty(globalThis, "innerWidth", { value: 1000, configurable: true })
    const ctrl = new EdgeSpinController(false, gestureConfig(1))
    expect(ctrl.frameDelta()).toBe(0)
    ctrl.begin({ client: { x: 500 } })
    expect(ctrl.frameDelta()).toBe(0)
    ctrl.end()
  })

  test("停在边缘带时按灵敏度成比例注入且方向一致", () => {
    Object.defineProperty(globalThis, "innerWidth", { value: 1000, configurable: true })
    const normal = new EdgeSpinController(false, gestureConfig(1))
    const low = new EdgeSpinController(false, gestureConfig(0.6))
    normal.begin({ client: { x: 10 } })
    low.begin({ client: { x: 10 } })
    const dn = normal.frameDelta()
    const dl = low.frameDelta()
    expect(dn).toBeLessThan(0)
    expect(dl).toBeCloseTo(dn * 0.6, 6)

    normal.trackPointer({ client: { x: 990 } })
    expect(normal.frameDelta()).toBeGreaterThan(0)
    normal.end()
    expect(normal.frameDelta()).toBe(0)
  })

  test("flip 参数翻转贴边转动方向", () => {
    Object.defineProperty(globalThis, "innerWidth", { value: 1000, configurable: true })
    const flipped = new EdgeSpinController(true, gestureConfig(1))
    flipped.begin({ client: { x: 10 } })
    expect(flipped.frameDelta()).toBeGreaterThan(0)
  })
})
