import { AimEvent } from "../src/events/aimevent"
import { Settings } from "../src/utils/settings"
import { Camera } from "../src/view/camera"
import { FAR_DIST, FAR_PITCH, FAR_ROOM_MAX, FAR_YAW } from "../src/view/camera/math"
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

function pointer(type: string, init: { clientY?: number; clientX?: number; pointerId?: number }) {
  const e: any = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: init.clientX ?? 0,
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
      </aside>
      <button id="powerCancel" class="power-cancel"><span>撤销</span></button>`
    const rail = document.getElementById("powerRail") as HTMLElement
    const track = document.getElementById("powerRailTrack") as HTMLElement
    // 槽：top=100，高 400（视口坐标）；力度条左缘 316
    const rect = (x: number, y: number, w: number, h: number) =>
      ({
        x,
        y,
        left: x,
        top: y,
        width: w,
        height: h,
        right: x + w,
        bottom: y + h,
        toJSON() {},
      }) as DOMRect
    track.getBoundingClientRect = () => rect(340, 100, 34, 400)
    rail.getBoundingClientRect = () => rect(316, 60, 58, 460)
    return rail
  }

  function makeRail() {
    const rail = mountRail()
    const powers: number[] = []
    let hits = 0
    const pr = new PowerRail({
      isDisabled: () => false,
      setPowerFromRail: (r: number) => powers.push(r),
      hit: () => hits++,
    } as any)
    return {
      rail,
      pr,
      powers,
      getHits: () => hits,
      cancel: () => document.getElementById("powerCancel") as HTMLElement,
    }
  }

  test("皮头跟手映射：手指在槽高 f 处 → 皮头在 f、力度 = f/0.93，93% 即满力", () => {
    const { rail, pr, powers, getHits, cancel } = makeRail()
    pr.sync(0.2)
    rail.dispatchEvent(pointer("pointerdown", { clientY: 300 }))
    // f = (300 - 100) / 400 = 0.5 → 力度 0.5 / 0.93
    expect(powers[powers.length - 1]).toBeCloseTo(0.5 / 0.93, 5)
    expect(document.getElementById("powerRailPct")!.textContent).toBe("54%")
    expect(
      document.getElementById("powerRailTrack")!.style.getPropertyValue("--pull")
    ).toBe((0.5 / 0.93).toFixed(4))
    expect(rail.classList.contains("is-dragging")).toBe(true)
    // 撤销按钮出现，但手指还在力度条上 → 未高亮
    expect(cancel().classList.contains("is-visible")).toBe(true)
    expect(cancel().classList.contains("is-armed")).toBe(false)

    // 手指滑到槽高 93% 处 → 皮头到达 100% 位置，力度满
    window.dispatchEvent(pointer("pointermove", { clientY: 100 + 400 * 0.93 }))
    expect(powers[powers.length - 1]).toBeCloseTo(1, 5)
    window.dispatchEvent(pointer("pointerup", { clientY: 100 + 400 * 0.93 }))
    expect(getHits()).toBe(1)
    expect(rail.classList.contains("is-dragging")).toBe(false)
    expect(cancel().classList.contains("is-visible")).toBe(false)
  })

  test("进入调节后全屏任意位置滑动都持续映射；任意位置松手都出杆", () => {
    const { rail, powers, getHits } = makeRail()
    rail.dispatchEvent(pointer("pointerdown", { clientY: 300 }))
    expect(powers[powers.length - 1]).toBeCloseTo(0.5 / 0.93, 5)
    // 手指滑到屏幕最右上角：横坐标完全无关，只按 Y 的高度比例算
    window.dispatchEvent(pointer("pointermove", { clientY: 200 }))
    expect(powers[powers.length - 1]).toBeCloseTo(0.25 / 0.93, 5)
    window.dispatchEvent(pointer("pointermove", { clientY: 460 }))
    expect(powers[powers.length - 1]).toBeCloseTo(0.9 / 0.93, 5)
    window.dispatchEvent(pointer("pointermove", { clientY: 700 }))
    expect(powers[powers.length - 1]).toBe(1)
    window.dispatchEvent(pointer("pointermove", { clientY: 260 }))
    expect(powers[powers.length - 1]).toBeCloseTo(0.4 / 0.93, 5)
    window.dispatchEvent(pointer("pointerup", { clientY: 260 }))
    expect(getHits()).toBe(1)
  })

  test("手指滑到左侧撤销按钮高亮，松手取消并回退按下前力度", () => {
    const { rail, pr, powers, getHits, cancel } = makeRail()
    pr.sync(0.6)
    rail.dispatchEvent(pointer("pointerdown", { clientY: 300 }))
    expect(powers[powers.length - 1]).toBeCloseTo(0.5 / 0.93, 5)
    // 撤销按钮：x = 316 − 12 − 96 = 208..304，y 跟随手指 278..322
    window.dispatchEvent(pointer("pointermove", { clientX: 250, clientY: 300 }))
    expect(cancel().classList.contains("is-armed")).toBe(true)
    expect(cancel().style.transform).toBe("translate(208px, 278px)")
    window.dispatchEvent(pointer("pointerup", { clientX: 250, clientY: 300 }))
    expect(getHits()).toBe(0)
    // 回退到按下前的 0.6
    expect(powers[powers.length - 1]).toBeCloseTo(0.6, 5)
    expect(cancel().classList.contains("is-armed")).toBe(false)
  })

  test("按钮跟随手指 Y 并夹在槽高范围内；pointercancel 回退且不出杆", () => {
    const { rail, pr, powers, getHits, cancel } = makeRail()
    pr.sync(0.35)
    rail.dispatchEvent(pointer("pointerdown", { clientY: 300 }))
    window.dispatchEvent(pointer("pointermove", { clientY: 620 }))
    // 手指越过槽底：按钮中心夹在槽底 − 半个按钮高（500 − 22 = 478）
    expect(cancel().style.transform).toBe("translate(208px, 456px)")
    window.dispatchEvent(pointer("pointercancel", { clientY: 620 }))
    expect(getHits()).toBe(0)
    expect(powers[powers.length - 1]).toBeCloseTo(0.35, 5)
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

  test("从运镜机位切回俯视时平滑推回，不一帧硬跳", () => {
    const cam = new Camera(16 / 9)
    const aim = new AimEvent()
    aim.angle = 0
    aim.pos.set(0, 0, 0)
    cam.enterShotView()
    for (let i = 0; i < 180; i++) cam.update(1 / 60, aim)
    const from = cam.camera.position.clone()
    cam.exitShotView()
    cam.forceMode(cam.topView)
    // 再跑 240 帧到俯视稳态
    const positions: { x: number; y: number; z: number }[] = []
    for (let i = 0; i < 240; i++) {
      cam.update(1 / 60, aim)
      positions.push({ ...cam.camera.position })
    }
    const final = positions[positions.length - 1]
    const total = Math.hypot(final.x - from.x, final.y - from.y, final.z - from.z)
    const firstStep = Math.hypot(
      positions[0].x - from.x,
      positions[0].y - from.y,
      positions[0].z - from.z
    )
    // 第一帧不得瞬间到位（旧 0.9 lerp 会一帧走掉 90%）
    expect(firstStep).toBeLessThan(total * 0.3)
    expect(total).toBeGreaterThan(1)
    // 0.5s 左右应基本到位，不会一直飘着
    const at60 = positions[59]
    const rest = Math.hypot(final.x - at60.x, final.y - at60.y, final.z - at60.z)
    expect(rest).toBeLessThan(total * 0.08)
  })

  test("释放视角智能机位：近机位跳全局预设，远机位只后退一档", () => {
    const cam = new Camera(16 / 9)
    const aim = new AimEvent()
    aim.angle = 0
    aim.pos.set(0, 0, 0)
    // 近机位（瞄准视角，dist < FAR_DIST*0.95）：应跳全局预设 3/4 俯视
    ;(cam as any).camera.position.set(0.8, -0.6, 0.5)
    ;(cam as any).lookTarget.set(0, 0, 0)
    cam.enterLookView()
    expect(cam.isLookView()).toBe(true)
    expect(cam.lookCam.dist).toBeCloseTo(FAR_DIST, 1)
    expect(cam.lookCam.yaw).toBeCloseTo(FAR_YAW, 3)
    expect(cam.lookCam.pitch).toBeCloseTo(FAR_PITCH, 3)
    cam.exitLookView()
    // 远机位且俯角足够：保留角度，只后退一档（距离 ×1.45）
    const d = FAR_DIST * 1.1
    const px = d * Math.cos(FAR_PITCH) * Math.cos(FAR_YAW)
    const py = d * Math.cos(FAR_PITCH) * Math.sin(FAR_YAW)
    const pz = d * Math.sin(FAR_PITCH)
    ;(cam as any).camera.position.set(px, py, pz)
    ;(cam as any).lookTarget.set(0, 0, 0)
    cam.enterLookView()
    expect(cam.lookCam.dist).toBeCloseTo(d * 1.45, 1)
    expect(cam.lookCam.yaw).toBeCloseTo(FAR_YAW, 3)
    expect(cam.lookCam.pitch).toBeCloseTo(FAR_PITCH, 3)
  })

  test("回放模式不允许被击球运镜检查覆盖", () => {
    const cam = new Camera(16 / 9)
    cam.setReplayMode(true)
    cam.enterShotView()
    expect(cam.isShotView()).toBe(false)
  })
})
