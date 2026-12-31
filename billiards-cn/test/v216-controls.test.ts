import { AimEvent } from "../src/events/aimevent"
import { Settings } from "../src/utils/settings"
import { Camera } from "../src/view/camera"
import { FAR_DIST_MAX } from "../src/view/camera/math"
import { TableGeometry } from "../src/view/tablegeometry"
import { R } from "../src/model/physics/constants"
import { PowerRail } from "../src/view/dom/powerrail"

function resetSettings(raw: Record<string, unknown>) {
  localStorage.clear()
  localStorage.setItem("billiards_cn_settings_v1", JSON.stringify(raw))
  ;(Settings as unknown as { cache: unknown }).cache = null
}

function pointer(type: string, init: { clientY?: number; pointerId?: number }) {
  const e: any = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientY: init.clientY ?? 0,
    button: 0,
  })
  Object.defineProperty(e, "pointerId", { value: init.pointerId ?? 1 })
  Object.defineProperty(e, "pointerType", { value: "touch" })
  return e as PointerEvent
}

describe("释放视角（v2.16.0：远台按钮改为自由观察）", () => {
  beforeEach(() => resetSettings({}))
  afterEach(() => resetSettings({}))

  test("进入：从当前画面接管；旋转 / 缩放 / 平移生效并有夹限", () => {
    const cam = new Camera(16 / 9)
    const aim = new AimEvent()
    aim.angle = 0
    aim.pos.set(0, 0, 0)
    cam.forceMode(cam.aimView)
    for (let i = 0; i < 60; i++) cam.update(1 / 60, aim)
    const events: boolean[] = []
    cam.onLookViewChange = (on) => events.push(on)

    expect(cam.enterLookView()).toBe(true)
    expect(cam.isLookView()).toBe(true)
    expect(events).toEqual([true])

    const yaw0 = cam.lookCam.yaw
    cam.orbitLookBy(50, 10)
    expect(cam.lookCam.yaw).toBeLessThan(yaw0)

    const dist0 = cam.lookCam.dist
    cam.zoomLookBy(0.5)
    expect(cam.lookCam.dist).toBeCloseTo(dist0 * 0.5, 6)
    cam.zoomLookBy(1e6)
    expect(cam.lookCam.dist).toBeLessThanOrEqual(FAR_DIST_MAX + 1e-6)

    cam.panLookBy(99999, 0)
    const mx = TableGeometry.tableX + R * 4
    expect(Math.abs(cam.lookCam.target.x)).toBeLessThanOrEqual(mx + 1e-6)

    for (let i = 0; i < 60; i++) cam.update(1 / 60, aim)
    const p = cam.camera.position
    expect(Number.isFinite(p.x + p.y + p.z)).toBe(true)
    expect(p.z).toBeGreaterThan(0)
  })

  test("退出回到进入前机位；forceMode 会静默退出；suggestMode 不打断观察", () => {
    const cam = new Camera(16 / 9)
    const aim = new AimEvent()
    aim.angle = 0
    aim.pos.set(0, 0, 0)
    cam.forceMode(cam.aimView)
    cam.update(1 / 60, aim)

    cam.enterLookView()
    // 观察中 suggestMode（如回合自动建议）不打断
    cam.suggestMode(cam.topView)
    expect(cam.isLookView()).toBe(true)

    cam.exitLookView()
    expect(cam.mode).toBe(cam.aimView)

    // 强制机位（回合切换 / 回放等）静默退出观察并回调 false
    const events: boolean[] = []
    cam.onLookViewChange = (on) => events.push(on)
    cam.enterLookView()
    cam.forceMode(cam.topView)
    expect(cam.mode).toBe(cam.topView)
    expect(cam.isLookView()).toBe(false)
    expect(events[events.length - 1]).toBe(false)
  })

  test("回放模式不允许进入释放视角", () => {
    const cam = new Camera(16 / 9)
    cam.setReplayMode(true)
    expect(cam.enterLookView()).toBe(false)
    expect(cam.isLookView()).toBe(false)
  })
})

describe("真实球杆力度条（v2.16.0：主题同步 + 蓄满震动）", () => {
  function mountRail() {
    document.body.innerHTML = `
      <aside id="powerRail" class="power-rail" aria-valuenow="20">
        <span id="powerRailPct">20%</span>
        <div id="powerRailTrack">
          <div id="powerRailFill"></div>
          <div id="powerRailThumb"></div>
        </div>
      </aside>`
    return document.getElementById("powerRail") as HTMLElement
  }

  afterEach(() => {
    document.body.innerHTML = ""
    resetSettings({})
  })

  test("不再跟随球杆主题：--cue-* 变量不再写入（v2.18.1）", () => {
    resetSettings({ cueTheme: "dragon" })
    mountRail()
    new PowerRail({
      isDisabled: () => false,
      setPowerFromRail: () => {},
      hit: () => {},
    } as any)
    const track = document.getElementById("powerRailTrack") as HTMLElement
    expect(track.style.getPropertyValue("--cue-dark")).toBe("")
    expect(track.style.getPropertyValue("--cue-light")).toBe("")
  })

  test("力度 1:1 跟手：位移线性对应、封顶不跳、回拖立即回退", () => {
    resetSettings({})
    const rail = mountRail()
    const powers: number[] = []
    const pr = new PowerRail({
      isDisabled: () => false,
      setPowerFromRail: (r: number) => powers.push(r),
      hit: () => {},
    } as any)
    pr.sync(0.2)
    // 无布局环境（jsdom）下力度杆行程按窗口高度回退，和实现同一公式
    const travel = Math.max(120, Math.min(260, (window.innerHeight || 640) * 0.32))
    rail.dispatchEvent(pointer("pointerdown", { clientY: 300 }))
    window.dispatchEvent(pointer("pointermove", { clientY: 300 + travel * 0.25 }))
    expect(powers[powers.length - 1]).toBeCloseTo(0.45, 5)
    window.dispatchEvent(pointer("pointermove", { clientY: 300 + travel * 0.5 }))
    expect(powers[powers.length - 1]).toBeCloseTo(0.7, 5)
    // 拖过底：封顶 1；往回到 10% 处立即落回 0.3（无迟滞、无残留）
    window.dispatchEvent(pointer("pointermove", { clientY: 300 + travel * 3 }))
    expect(powers[powers.length - 1]).toBe(1)
    window.dispatchEvent(pointer("pointermove", { clientY: 300 + travel * 0.1 }))
    expect(powers[powers.length - 1]).toBeCloseTo(0.3, 5)
    window.dispatchEvent(pointer("pointerup", { clientY: 300 + travel * 0.1 }))
  })

  test("蓄力到满力时震动一次；下拉过阈值松手出杆", () => {
    resetSettings({})
    const rail = mountRail()
    const powers: number[] = []
    let hits = 0
    const vibrate = jest.fn(() => true)
    Object.defineProperty(navigator, "vibrate", {
      value: vibrate,
      configurable: true,
    })
    const pr = new PowerRail({
      isDisabled: () => false,
      setPowerFromRail: (r: number) => powers.push(r),
      hit: () => hits++,
    } as any)
    pr.sync(0.2)
    const travel = Math.max(120, Math.min(260, (window.innerHeight || 640) * 0.32))
    rail.dispatchEvent(pointer("pointerdown", { clientY: 100 }))
    window.dispatchEvent(pointer("pointermove", { clientY: 100 + travel * 0.5 }))
    expect(vibrate).not.toHaveBeenCalled()
    window.dispatchEvent(pointer("pointermove", { clientY: 100 + travel * 0.95 }))
    expect(vibrate).toHaveBeenCalledTimes(1)
    // 继续拖不重复震
    window.dispatchEvent(pointer("pointermove", { clientY: 100 + travel }))
    expect(vibrate).toHaveBeenCalledTimes(1)
    window.dispatchEvent(pointer("pointerup", { clientY: 100 + travel }))
    expect(hits).toBe(1)
  })
})
