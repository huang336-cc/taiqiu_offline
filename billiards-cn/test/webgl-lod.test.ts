import { Session } from "../src/network/client/session"
import {
  anisotropyForLod,
  applyRenderScale,
  getRenderScale,
  updateBudgetScale,
} from "../src/utils/webgl"

function stubRenderer() {
  const calls: number[] = []
  return {
    calls,
    setPixelRatio: (v: number) => calls.push(v),
  }
}

describe("画质档位与各向异性", () => {
  test("低档关各向异性，中高档逐级提高", () => {
    expect(anisotropyForLod(-1)).toBe(1)
    expect(anisotropyForLod(0)).toBe(1)
    expect(anisotropyForLod(1)).toBe(1)
    expect(anisotropyForLod(2)).toBe(4)
    expect(anisotropyForLod(3)).toBe(4)
    expect(anisotropyForLod(4)).toBe(8)
    expect(anisotropyForLod(5)).toBe(8)
  })
})

describe("自适应渲染分辨率预算", () => {
  let getLodSpy: jest.SpyInstance
  let dpr: number

  beforeEach(() => {
    getLodSpy = jest.spyOn(Session, "getLod").mockReturnValue(2)
    dpr = globalThis.devicePixelRatio
    Object.defineProperty(globalThis, "devicePixelRatio", { value: 1, configurable: true })
    // 复位模块内 renderScale 到 1
    const r = stubRenderer()
    applyRenderScale(r as never, 1)
    r.calls.length = 0
  })

  afterEach(() => {
    getLodSpy.mockRestore()
    Object.defineProperty(globalThis, "devicePixelRatio", { value: dpr, configurable: true })
  })

  test("小画布不缩放，超大画布按像素预算收缩且不低于下限", () => {
    const r = stubRenderer()
    updateBudgetScale(800, 600)
    expect(getRenderScale()).toBe(1)
    expect(applyRenderScale(r as never, 0.99)).toBe(false)

    updateBudgetScale(8000, 8000)
    expect(getRenderScale()).toBeLessThan(1)
    expect(getRenderScale()).toBeGreaterThanOrEqual(0.55)
    expect(applyRenderScale(r as never, 0.01)).toBe(false)
    expect(getRenderScale()).toBeGreaterThanOrEqual(0.55)
  })

  test("缩放变化小于 1.5% 被忽略，避免画面呼吸", () => {
    const r = stubRenderer()
    updateBudgetScale(8000, 8000)
    const cur = getRenderScale()
    expect(applyRenderScale(r as never, cur + 0.01)).toBe(false)
    expect(getRenderScale()).toBe(cur)
    expect(r.calls.length).toBe(0)
  })

  test("超出预算的新尺寸会收紧当前缩放", () => {
    const r = stubRenderer()
    updateBudgetScale(800, 600)
    expect(applyRenderScale(r as never, 0.8)).toBe(true)
    expect(r.calls[0]).toBeCloseTo(0.8)
    updateBudgetScale(8000, 8000)
    expect(getRenderScale()).toBeLessThan(0.8)
  })
})
