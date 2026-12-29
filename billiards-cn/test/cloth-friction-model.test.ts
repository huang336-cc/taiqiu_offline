/** @jest-environment node */
import { Vector3 } from "three"
import { Ball, State } from "../src/model/ball"
import { TableGeometry } from "../src/view/tablegeometry"
import {
  R,
  g,
  setR,
  rollingDecel,
  rollingDecelFor,
  slidingFriction,
} from "../src/model/physics/constants"

const STEP = 1 / 512

function runUntilStill(ball: Ball, maxSeconds = 20) {
  let t = 0
  for (let i = 0; i < 512 * maxSeconds && ball.inMotion(); i++) {
    ball.update(STEP)
    t += STEP
  }
  return t
}

describe("台呢摩擦模型（物理标定）", () => {
  beforeEach(() => {
    setR(0.03275)
    TableGeometry.configureForRule("eightball", 10)
  })

  afterAll(() => {
    setR(0.03275)
    TableGeometry.configureForRule("eightball", 10)
  })

  test("滚动阻力系数 μr=(5/7)·D/R，池球减速度≈0.118 m/s²", () => {
    const a = rollingDecel()
    expect(a / g).toBeCloseTo((5 / 7) * (0.00055 / 0.03275), 5)
    expect(a).toBeCloseTo(0.1176, 3)
  })

  test("滑动摩擦随滑移速度平滑衰减（μs=0.20 → μr）", () => {
    expect(slidingFriction(2)).toBeGreaterThan(0.19)
    expect(slidingFriction(0.001)).toBeLessThan(0.03)
    expect(slidingFriction(0.05)).toBeGreaterThan(slidingFriction(0.001))
  })

  test("池球纯滚动 1 m/s 滚距约 4.25m", () => {
    const b = new Ball(new Vector3(), 0xffffff, 0)
    b.setStationary()
    b.state = State.Rolling
    b.vel.set(1, 0, 0)
    b.rvel.set(0, 1 / 0.03275, 0)
    runUntilStill(b, 20)
    expect(b.pos.x).toBeGreaterThan(4.2)
    expect(b.pos.x).toBeLessThan(4.3)
  })

  test("滑动→纯滚动在滑移过零切换，滚动初速=5/7·v0", () => {
    const b = new Ball(new Vector3(), 0xffffff, 0)
    b.setStationary()
    b.state = State.Sliding
    b.vel.set(2, 0, 0)
    let rolled = false
    let vRoll = 0
    for (let i = 0; i < 512 * 2; i++) {
      b.update(STEP)
      if (b.state === State.Rolling) {
        rolled = true
        vRoll = b.vel.x
        break
      }
    }
    expect(rolled).toBe(true)
    expect(vRoll).toBeCloseTo((5 / 7) * 2, 2)
  })

  test("侧旋 30 rad/s 以 10 rad/s² 线性衰减（1s 后为 20）", () => {
    const b = new Ball(new Vector3(), 0xffffff, 0)
    b.setStationary()
    b.state = State.Rolling
    b.vel.set(1, 0, 0)
    b.rvel.set(0, 1 / R, 30)
    for (let i = 0; i < 512; i++) b.update(STEP)
    expect(b.rvel.z).toBeCloseTo(20, 0)
  })

  test("斯诺克 nap：慢球顺毛更快/逆毛更慢，快球趋近各向同性", () => {
    setR(0.02625)
    TableGeometry.configureForRule("snooker", 10)
    const base = rollingDecel()
    const withNapSlow = rollingDecelFor(0.2, 0)
    const againstSlow = rollingDecelFor(-0.2, 0)
    const perpSlow = rollingDecelFor(0, 0.2)
    expect(withNapSlow).toBeLessThan(perpSlow)
    expect(againstSlow).toBeGreaterThan(perpSlow)
    expect(perpSlow).toBeCloseTo(base, 8)
    const slowDelta = Math.abs(againstSlow - withNapSlow) / base
    const fastDelta =
      Math.abs(rollingDecelFor(-3, 0) - rollingDecelFor(3, 0)) / base
    expect(fastDelta).toBeLessThan(slowDelta)
  })
})
