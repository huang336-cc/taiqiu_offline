import { updateNotchShift } from "../src/utils/notch"

/** v2.7.2：游戏画面全屏不避让；仅回放列表按摄像头侧右挪。 */
describe("刘海摄像头位置识别（v2.7.2）", () => {
  beforeEach(() => {
    delete (window as any).__CUTOUT__
    document.documentElement.style.removeProperty("--notch-shift")
  })

  test("摄像头在左：小挖孔按实际宽度右挪", () => {
    ;(window as any).__CUTOUT__ = { left: 20, right: 0, top: 0 }
    const m = updateNotchShift()
    expect(m.side).toBe("left")
    expect(m.shift).toBe(20)
    expect(document.documentElement.style.getPropertyValue("--notch-shift")).toBe("20px")
  })

  test("摄像头在左：过宽上报（如 360px）按 3vw 封顶，避免把列表推到台面中间", () => {
    ;(window as any).__CUTOUT__ = { left: 360, right: 0, top: 0 }
    const cap = Math.round(window.innerWidth * 0.03)
    const m = updateNotchShift()
    expect(m.side).toBe("left")
    expect(m.shift).toBe(cap)
    expect(document.documentElement.style.getPropertyValue("--notch-shift")).toBe(`${cap}px`)
  })

  test("摄像头在右：列表在左侧本就不被挡，右挪 0", () => {
    ;(window as any).__CUTOUT__ = { left: 0, right: 42, top: 0 }
    const m = updateNotchShift()
    expect(m.side).toBe("right")
    expect(m.shift).toBe(0)
    expect(document.documentElement.style.getPropertyValue("--notch-shift")).toBe("0px")
  })

  test("无刘海：右挪 0", () => {
    const m = updateNotchShift()
    expect(m.side).toBe("none")
    expect(m.shift).toBe(0)
  })
})
