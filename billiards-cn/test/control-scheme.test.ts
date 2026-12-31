import { AimEvent } from "../src/events/aimevent"
import { Settings } from "../src/utils/settings"
import { Camera } from "../src/view/camera"
import { FAR_ROOM_MAX } from "../src/view/camera/math"
import {
  applyControlSchemeAttr,
  getControlScheme,
  isImmersiveScheme,
  setHudLocked,
  setShotCinema,
} from "../src/view/control-scheme"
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

describe("操作方式（v2.14.0 沉浸模式）", () => {
  afterEach(() => {
    document.body.className = ""
    document.body.innerHTML = ""
    document.documentElement.removeAttribute("data-control-scheme")
    resetSettings({})
  })

  test("默认经典；切到沉浸后属性与判断同步", () => {
    resetSettings({})
    expect(getControlScheme()).toBe("classic")
    expect(applyControlSchemeAttr()).toBe("classic")
    expect(document.documentElement.getAttribute("data-control-scheme")).toBe("classic")
    resetSettings({ controlScheme: "immersive" })
    expect(isImmersiveScheme()).toBe(true)
    expect(applyControlSchemeAttr()).toBe("immersive")
    expect(document.documentElement.getAttribute("data-control-scheme")).toBe("immersive")
  })

  test("shot-cinema 只在沉浸模式生效，经典模式会被清掉", () => {
    resetSettings({ controlScheme: "classic" })
    setShotCinema(true)
    expect(document.body.classList.contains("shot-cinema")).toBe(false)
    resetSettings({ controlScheme: "immersive" })
    setShotCinema(true)
    expect(document.body.classList.contains("shot-cinema")).toBe(true)
    setShotCinema(false)
    expect(document.body.classList.contains("shot-cinema")).toBe(false)
    // 沉浸模式下从击球态切回经典：状态类必须清除
    setShotCinema(true)
    resetSettings({ controlScheme: "classic" })
    setShotCinema(true)
    expect(document.body.classList.contains("shot-cinema")).toBe(false)
  })

  test("hud-locked 独立于操作方式切换", () => {
    setHudLocked(true)
    expect(document.body.classList.contains("hud-locked")).toBe(true)
    setHudLocked(false)
    expect(document.body.classList.contains("hud-locked")).toBe(false)
  })
})

describe("右侧竖向拉杆 PowerRail", () => {
  function mountRail() {
    document.body.innerHTML = `
      <aside id="powerRail" class="power-rail" aria-valuenow="20">
        <span id="powerRailPct">20%</span>
        <div id="powerRailTrack">
          <div id="powerCue"></div>
        </div>
      </aside>`
    return document.getElementById("powerRail") as HTMLElement
  }

  test("下拉蓄力：相对位移映射并同步视觉，松手触发击球", () => {
    const rail = mountRail()
    const powers: number[] = []
    let hits = 0
    const stub = {
      isDisabled: () => false,
      setPowerFromRail: (r: number) => powers.push(r),
      hit: () => hits++,
    }
    const pr = new PowerRail(stub as any)
    pr.sync(0.2)
    const travel = Math.max(120, Math.min(260, (window.innerHeight || 640) * 0.32))
    rail.dispatchEvent(pointer("pointerdown", { clientY: 200 }))
    // 向下拉半程 → 0.2 + 0.5
    window.dispatchEvent(pointer("pointermove", { clientY: 200 + travel * 0.5 }))
    expect(powers[powers.length - 1]).toBeCloseTo(0.7, 5)
    pr.sync(powers[powers.length - 1])
    expect(document.getElementById("powerRailPct")!.textContent).toBe("70%")
    // v2.17.0：力度可视化改为球杆前端的下滑比例（CSS 变量 --pull），不再有填充条/标线
    expect(
      document.getElementById("powerRailTrack")!.style.getPropertyValue("--pull")
    ).toBe("0.7000")
    expect(rail.classList.contains("is-dragging")).toBe(true)
    window.dispatchEvent(pointer("pointerup", { clientY: 200 + travel * 0.5 }))
    expect(hits).toBe(1)
    expect(rail.classList.contains("is-dragging")).toBe(false)
  })

  test("只点一下不移动：不击球且力度回到按下前", () => {
    const rail = mountRail()
    const powers: number[] = []
    let hits = 0
    const stub = {
      isDisabled: () => false,
      setPowerFromRail: (r: number) => powers.push(r),
      hit: () => hits++,
    }
    const pr = new PowerRail(stub as any)
    pr.sync(0.35)
    rail.dispatchEvent(pointer("pointerdown", { clientY: 300 }))
    window.dispatchEvent(pointer("pointerup", { clientY: 300 }))
    expect(hits).toBe(0)
    expect(powers[powers.length - 1]).toBeCloseTo(0.35, 5)
  })

  test("向上调小力度后松手不击球；pointercancel 回退且不击球", () => {
    const rail = mountRail()
    const powers: number[] = []
    let hits = 0
    const stub = {
      isDisabled: () => false,
      setPowerFromRail: (r: number) => powers.push(r),
      hit: () => hits++,
    }
    const pr = new PowerRail(stub as any)
    pr.sync(0.6)
    const travel = Math.max(120, Math.min(260, (window.innerHeight || 640) * 0.32))
    // 往上拖 → 调小力度，松手不出杆
    rail.dispatchEvent(pointer("pointerdown", { clientY: 300 }))
    window.dispatchEvent(pointer("pointermove", { clientY: 300 - travel * 0.3 }))
    expect(powers[powers.length - 1]).toBeCloseTo(0.3, 5)
    window.dispatchEvent(pointer("pointerup", { clientY: 300 - travel * 0.3 }))
    expect(hits).toBe(0)
    // 系统取消：退回 0.3（当前值），不击球
    rail.dispatchEvent(pointer("pointerdown", { clientY: 300 }))
    window.dispatchEvent(pointer("pointermove", { clientY: 300 + travel * 0.4 }))
    window.dispatchEvent(pointer("pointercancel", { clientY: 300 + travel * 0.4 }))
    expect(hits).toBe(0)
    expect(powers[powers.length - 1]).toBeCloseTo(0.3, 5)
  })
})

describe("沉浸模式击球运镜机位", () => {
  test("enterShotView 切入 / 逐帧更新不越界 / exitShotView 回瞄准机位", () => {
    const cam = new Camera(16 / 9)
    const aim = new AimEvent()
    aim.angle = 0
    aim.pos.set(0, 0, 0)
    cam.enterShotView()
    expect(cam.isShotView()).toBe(true)
    for (let i = 0; i < 240; i++) cam.update(1 / 60, aim)
    const p = cam.camera.position
    expect(Number.isFinite(p.x + p.y + p.z)).toBe(true)
    expect(p.z).toBeGreaterThan(0.8)
    expect(p.z).toBeLessThanOrEqual(FAR_ROOM_MAX.z + 1e-6)
    expect(Math.hypot(p.x, p.y)).toBeLessThanOrEqual(
      Math.hypot(FAR_ROOM_MAX.x, FAR_ROOM_MAX.y) + 1e-6
    )
    cam.exitShotView()
    expect(cam.isShotView()).toBe(false)
    expect(cam.mode).toBe(cam.aimView)
  })

  test("回放模式不允许被击球运镜检查覆盖", () => {
    const cam = new Camera(16 / 9)
    cam.setReplayMode(true)
    cam.enterShotView()
    expect(cam.isShotView()).toBe(false)
  })
})
