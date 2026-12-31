/** @jest-environment node */
import { Vector3 } from "three"
import { Ball, State } from "../src/model/ball"
import { TableConfig } from "../src/view/tableconfig"
import { PocketGeometry } from "../src/view/pocketgeometry"
import {
  R,
  setR,
  setcushionNoseRatio,
} from "../src/model/physics/constants"
import { bounceHanBlend } from "../src/model/physics/physics"

const STEP = 1 / 512

function resetPool() {
  setR(0.03275)
  setcushionNoseRatio(0.635)
  TableConfig.apply("eightball", 10)
}

/** 袋口宽度（两库边鼻尖间距）= 角袋 √2·(inset + b) − 2b；中袋 2·inset */
function cornerMouth() {
  const b = PocketGeometry.knuckleRadius
  return Math.SQRT2 * (PocketGeometry.knuckleInset + b) - 2 * b
}
function sideMouth() {
  return 2 * PocketGeometry.middleKnuckleInset
}

describe("库边鼻高 / 袋口规范（v2.15.0 合入 feat/cloth-model-v2 物理部分）", () => {
  beforeEach(resetPool)

  afterAll(resetPool)

  test("八球袋口宽度按 WPA 下限：角袋 4.0R / 中袋 4.444R", () => {
    expect(cornerMouth() / R).toBeCloseTo(4.0, 5)
    expect(sideMouth() / R).toBeCloseTo(4.444, 3)
  })

  test("斯诺克袋口宽度按 WPBSA 模板：角袋 84.15mm / 中袋 99.21mm", () => {
    setR(0.02625)
    TableConfig.apply("snooker", 12)
    const cornerMM = (cornerMouth() * 1000)
    const sideMM = sideMouth() * 1000
    expect(cornerMM).toBeCloseTo(84.15, 1)
    expect(sideMM).toBeCloseTo(99.21, 1)
    // 球径 52.5mm：角袋约 1.6 球径、中袋约 1.89 球径
    expect(cornerMM / 52.5).toBeCloseTo(1.603, 2)
    expect(sideMM / 52.5).toBeCloseTo(1.89, 2)
  })

  test("库边鼻高按玩法分档（池球 0.635 / 斯诺克 0.705 / 开伦 0.602）", () => {
    resetPool()
    // 用 Han 模型输出对鼻高敏感来间接确认
    const shoe = (ratio: number) => {
      setcushionNoseRatio(ratio)
      const v = new Vector3(1.5, 1.5, 0)
      const w = new Vector3(-v.y / R, v.x / R, 0) // 纯滚动
      const out = v.clone().add(bounceHanBlend(v, w).v)
      return out
    }
    const pool = shoe(0.635)
    const snk = shoe(0.705)
    const carom = shoe(0.602)
    // 更低的鼻高（开伦）→ 接触点更靠下，法向反弹更强
    expect(carom.x).toBeLessThan(pool.x)
    expect(pool.x).toBeLessThan(snk.x)
    // 无论哪档鼻高：反弹后离开库（x<0）且平动动能不放大
    for (const out of [pool, snk, carom]) {
      expect(out.x).toBeLessThan(0)
      expect(out.length()).toBeLessThanOrEqual(Math.hypot(1.5, 1.5) + 1e-9)
    }
  })
})

describe("落袋动力学（重力积分 + 袋内衬约束）", () => {
  beforeEach(resetPool)
  afterAll(resetPool)

  test("撞袋内壁：朝外的径向速度按恢复系数反弹回袋心（回归：符号写反）", () => {
    const pocket = PocketGeometry.pockets.pocketN.pocket
    const b = new Ball(new Vector3(), 0xffffff, 1)
    // 球已越过袋壁（dist > radius），仍朝袋外运动，z 已低于袋口斜面区
    b.pos.set(pocket.pos.x, pocket.pos.y + pocket.radius + 0.05 * R, -2 * R)
    b.vel.set(0, 0.3, 0)
    b.rvel.set(0, 0, 0)
    b.state = State.Falling
    b.pocket = pocket

    pocket.updateFall(b, STEP)

    const dist = Math.hypot(b.pos.x - pocket.pos.x, b.pos.y - pocket.pos.y)
    const ux = (pocket.pos.x - b.pos.x) / dist
    const uy = (pocket.pos.y - b.pos.y) / dist
    const radialIn = b.vel.x * ux + b.vel.y * uy // 朝袋心为正

    // 反弹回袋心，且大小为入射径向速度 × 阻尼 × 恢复系数
    const damp = 1 - 6 * STEP
    expect(radialIn).toBeGreaterThan(0)
    expect(radialIn).toBeCloseTo(0.3 * damp * 0.25, 3)
    // 位置被夹回袋壁
    expect(dist).toBeCloseTo(pocket.radius, 5)
  })

  test("袋内落袋全过程被约束在袋口半径内并最终静止在袋底", () => {
    const cases: { pocket: any; radial: number; tangent: number; speed: number }[] = [
      { pocket: PocketGeometry.pockets.pocketN.pocket, radial: 0.6, tangent: 0, speed: 1.2 },
      { pocket: PocketGeometry.pockets.pocketN.pocket, radial: 0.8, tangent: 0.7, speed: 2.0 },
      { pocket: PocketGeometry.pockets.pocketNW.pocket, radial: 0.6, tangent: 0, speed: 1.5 },
      { pocket: PocketGeometry.pockets.pocketNW.pocket, radial: 0.5, tangent: 0.8, speed: 3.0 },
    ]
    for (const c of cases) {
      const pocket = c.pocket
      const b = new Ball(new Vector3(), 0xffffff, 1)
      // 从袋心朝台内偏移一点作为起点，速度朝袋心（可带切向）
      const inward = new Vector3(-pocket.pos.x, -pocket.pos.y, 0).normalize()
      const tang = new Vector3(-inward.y, inward.x, 0)
      b.pos.copy(pocket.pos).addScaledVector(inward, pocket.radius * c.radial)
      b.vel
        .copy(inward)
        .multiplyScalar(-c.speed)
        .addScaledVector(tang, c.speed * c.tangent)
      b.state = State.Falling
      b.pocket = pocket

      let maxDist = 0
      let steps = 0
      for (; steps < 512 * 4; steps++) {
        b.update(STEP)
        const d = Math.hypot(b.pos.x - pocket.pos.x, b.pos.y - pocket.pos.y)
        maxDist = Math.max(maxDist, d)
        if (b.state === State.InPocket || b.state === State.Stationary) break
      }
      expect(b.state).toBe(State.InPocket)
      expect(steps).toBeLessThan(512 * 4)
      expect(maxDist).toBeLessThanOrEqual(pocket.radius + 1e-6)
      expect(Number.isFinite(b.pos.x + b.pos.y + b.pos.z)).toBe(true)
      expect(b.pos.z).toBeLessThan(-R)
    }
  })
})

describe("袋角（knuckle）碰撞改用库边模型", () => {
  beforeEach(resetPool)
  afterAll(resetPool)

  test("无旋撞袋角：法向速度反向离开袋角、能量不放大", () => {
    const k = PocketGeometry.knuckles[0]
    const b = new Ball(new Vector3(), 0xffffff, 1)
    const n = new Vector3(1, -1, 0).normalize() // 袋角圆心 → 球心
    b.pos.copy(k.pos).addScaledVector(n, R + k.radius)
    b.vel.copy(n).multiplyScalar(-1.0) // 朝袋角
    b.rvel.set(0, 0, 0)

    k.bounce(b)

    expect(b.vel.dot(n)).toBeGreaterThan(0) // 离开袋角
    expect(b.vel.length()).toBeLessThanOrEqual(1.0 + 1e-9)
  })

  test("带侧旋撞袋角：法向同样反向，侧旋参与摩擦改变出射方向", () => {
    const k = PocketGeometry.knuckles[0]
    const n = new Vector3(1, -1, 0).normalize()
    const run = (wz: number) => {
      const b = new Ball(new Vector3(), 0xffffff, 1)
      b.pos.copy(k.pos).addScaledVector(n, R + k.radius)
      b.vel.copy(n).multiplyScalar(-1.0)
      b.rvel.set(0, 0, wz)
      k.bounce(b)
      return b.vel.clone()
    }
    const plain = run(0)
    const side = run(60)
    expect(plain.dot(n)).toBeGreaterThan(0)
    expect(side.dot(n)).toBeGreaterThan(0)
    // 侧旋通过库边摩擦改变切向分量（旧实现直接把自旋减半、方向失真）
    expect(side.length()).toBeGreaterThan(0)
    expect(Math.abs(side.angleTo(plain))).toBeGreaterThan(0.02)
  })
})
