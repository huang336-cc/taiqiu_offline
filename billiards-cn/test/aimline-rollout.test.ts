import { Vector3 } from "three"
import { Ball, State } from "../src/model/ball"
import { setR } from "../src/model/physics/constants"
import { cueStrike } from "../src/model/physics/physics"
import { TableGeometry } from "../src/view/tablegeometry"
import { rolloutToDistance } from "../src/view/aimline"

const STEP = 1 / 512

/** 用真实 Ball 物理推进到沿 axis 行进 dist 处，取撞击前的 (v, ω_roll, ω_z) */
function simulateRollout(
  power: number,
  offset: { x: number; y: number },
  dist: number,
  dirX: number,
  dirY: number
) {
  const axis = new Vector3(dirX, dirY, 0).normalize()
  const rollAxis = new Vector3(0, 0, 1).cross(axis)
  const strike = cueStrike(
    Math.atan2(axis.y, axis.x),
    power,
    new Vector3(offset.x, offset.y, 0),
    0
  )
  const ball = new Ball(new Vector3(), undefined, 0)
  ball.setStationary()
  ball.state = State.Sliding
  ball.vel.copy(strike.vel)
  ball.rvel.copy(strike.rvel)
  let travelled = 0
  let prev = {
    v: ball.vel.dot(axis),
    wt: ball.rvel.dot(rollAxis),
    wz: ball.rvel.z,
  }
  for (let i = 0; i < 512 * 40 && ball.inMotion(); i++) {
    const before = ball.pos.clone()
    ball.update(STEP)
    travelled += ball.pos.clone().sub(before).dot(axis)
    if (travelled >= dist) break
    prev = {
      v: ball.vel.dot(axis),
      wt: ball.rvel.dot(rollAxis),
      wz: ball.rvel.z,
    }
  }
  return prev
}

describe("辅助线同源走位积分（v2.13.0）", () => {
  afterEach(() => {
    setR(0.03275)
    TableGeometry.configureForRule("eightball", 10)
  })

  const cases: Array<{
    name: string
    rule: string
    radius: number
    power: number
    offset: { x: number; y: number }
    dist: number
    dirX: number
    dirY: number
  }> = [
    {
      name: "八球中杆 30R 距 8R",
      rule: "eightball",
      radius: 0.03275,
      power: 30 * 0.03275,
      offset: { x: 0, y: 0 },
      dist: 8 * 0.03275,
      dirX: 1,
      dirY: 0,
    },
    {
      name: "八球低杆侧塞 60R 距 8R",
      rule: "eightball",
      radius: 0.03275,
      power: 60 * 0.03275,
      offset: { x: 0.18, y: -0.35 },
      dist: 8 * 0.03275,
      dirX: Math.SQRT1_2,
      dirY: Math.SQRT1_2,
    },
    {
      name: "八球高杆侧塞 95R 距 8R",
      rule: "eightball",
      radius: 0.03275,
      power: 95 * 0.03275,
      offset: { x: -0.24, y: 0.28 },
      dist: 8 * 0.03275,
      dirX: Math.SQRT1_2,
      dirY: Math.SQRT1_2,
    },
    {
      name: "斯诺克顺毛慢球",
      rule: "snooker",
      radius: 0.02625,
      power: 0.5,
      offset: { x: 0, y: 0 },
      dist: 0.3,
      dirX: 1,
      dirY: 0,
    },
    {
      name: "斯诺克逆毛慢球",
      rule: "snooker",
      radius: 0.02625,
      power: 0.5,
      offset: { x: 0, y: 0 },
      dist: 0.3,
      dirX: -1,
      dirY: 0,
    },
  ]

  for (const c of cases) {
    it(`${c.name}：辅助线预测与 Ball 物理一致`, () => {
      setR(c.radius)
      TableGeometry.configureForRule(c.rule, 10)
      const axis = new Vector3(c.dirX, c.dirY, 0).normalize()
      const rollAxis = new Vector3(0, 0, 1).cross(axis)
      const strike = cueStrike(
        Math.atan2(axis.y, axis.x),
        c.power,
        new Vector3(c.offset.x, c.offset.y, 0),
        0
      )
      const pred = rolloutToDistance(
        Math.hypot(strike.vel.x, strike.vel.y),
        strike.rvel.dot(rollAxis),
        strike.rvel.z,
        c.dist,
        axis.x,
        axis.y
      )
      const real = simulateRollout(
        c.power,
        c.offset,
        c.dist,
        c.dirX,
        c.dirY
      )
      expect(pred.v).toBeCloseTo(real.v, 2)
      expect(pred.wt).toBeCloseTo(real.wt, 0)
      expect(pred.wz).toBeCloseTo(real.wz, 0)
    })
  }
})
