import { Vector3 } from "three"
import { Ball } from "../src/model/ball"
import { Table } from "../src/model/table"
import { TableConfig } from "../src/view/tableconfig"
import { TableGeometry } from "../src/view/tablegeometry"
import { AimLine } from "../src/view/aimline"
import { predictAim } from "../src/view/aimpredict"

function makeTable(points: [number, number][]): Table {
  const balls = points.map(([x, y], i) => {
    const b = new Ball(new Vector3(x, y, 0), undefined, i)
    b.setStationary()
    return b
  })
  return new Table(balls, true)
}

function pathFlat(pred: NonNullable<ReturnType<typeof predictAim>>): number[] {
  return pred.cueAfter.concat(pred.target)
}

function insideTable(flat: number[]): boolean {
  for (let i = 0; i < flat.length; i += 2) {
    if (Math.abs(flat[i]) > TableGeometry.tableX + 1e-3) return false
    if (Math.abs(flat[i + 1]) > TableGeometry.tableY + 1e-3) return false
  }
  return true
}

function length(flat: number[]): number {
  let l = 0
  for (let i = 2; i < flat.length; i += 2) {
    l += Math.hypot(flat[i] - flat[i - 2], flat[i + 1] - flat[i - 1])
  }
  return l
}

describe("瞄准预测线物理仿真（v2.18.11）", () => {
  beforeEach(() => {
    TableConfig.apply("eightball", 10)
  })

  test("撞击目标球后，轨迹全程被库边约束在球桌内（不穿模）", () => {
    // 白球朝上库方向大力击打目标球附近，让白球撞球后继续撞库反弹
    const table = makeTable([
      [-0.5, -0.1],
      [0.4, 0.2],
      [0.8, -0.3],
    ])
    const pred = predictAim(table, Math.atan2(0.3, 0.9), 4.2, { x: 0, y: 0.3 }, 0)
    expect(pred).not.toBeNull()
    expect(pred!.hitOccurred).toBe(true)
    expect(pred!.cueAfter.length).toBeGreaterThanOrEqual(4)
    expect(pred!.cueBounce.length).toBeGreaterThanOrEqual(4)
    expect(pred!.target.length).toBeGreaterThanOrEqual(4)
    expect(insideTable(pathFlat(pred!))).toBe(true)
  })

  test("空台瞄准库边会反弹（折回台内且轨迹长于直线到库边）", () => {
    const table = makeTable([[-0.2, -0.25]])
    const angle = Math.PI / 2 // 垂直向上打
    const pred = predictAim(table, angle, 3.2, { x: 0, y: 0 }, 0)
    expect(pred).not.toBeNull()
    expect(pred!.hitOccurred).toBe(false)
    const path = pred!.cueBounce
    expect(path.length).toBeGreaterThanOrEqual(4)
    expect(insideTable(path)).toBe(true)
    // 反弹后应朝下走：终点的 y 明显小于起点 y
    const startY = path[1]
    const endY = path[path.length - 1]
    expect(endY).toBeLessThan(startY)
    // 反弹后仍有一段可观行程（不是撞库就停）
    expect(length(path)).toBeGreaterThan(0.2)
  })

  test("高低杆（自旋）会改变母球撞后轨迹", () => {
    const table = makeTable([
      [0, 0],
      [0.55, 0.12],
    ])
    // 小角度薄切，顶杆与缩杆的母球分离方向/行程差异显著
    const top = predictAim(table, 0.2, 3.0, { x: 0, y: 0.42 }, 0)
    const back = predictAim(table, 0.2, 3.0, { x: 0, y: -0.42 }, 0)
    expect(top).not.toBeNull()
    expect(back).not.toBeNull()
    expect(top!.cueAfter.length).toBeGreaterThanOrEqual(2)
    expect(back!.cueAfter.length).toBeGreaterThanOrEqual(2)
    const topEnd = top!.cueAfter.slice(-2)
    const backEnd = back!.cueAfter.slice(-2)
    const diff = Math.hypot(topEnd[0] - backEnd[0], topEnd[1] - backEnd[1])
    expect(diff).toBeGreaterThan(0.1)
  })

  test("辅助线档位决定显示哪些线（v2.19.0）", () => {
    const table = makeTable([
      [-0.5, 0],
      [0.3, 0.1],
    ])
    const angle = Math.atan2(0.1, 0.8)
    function vis(mode: string) {
      const line = new AimLine()
      line.update(table, angle, Infinity, { x: 0, y: 0 }, 0, 3.0, mode as any)
      return {
        solid: (line as any).solid.mesh.visible,
        dashed: (line as any).dashed.mesh.visible,
        cue: (line as any).cuePred.mesh.visible,
      }
    }
    expect(vis("off")).toEqual({ solid: false, dashed: false, cue: false })
    expect(vis("aim")).toEqual({ solid: true, dashed: false, cue: false })
    expect(vis("pot")).toEqual({ solid: true, dashed: true, cue: false })
    expect(vis("walk").cue).toBe(true)
    expect(vis("walk").dashed).toBe(true)
    expect(vis("full").cue).toBe(true)
  })

  test("球速（力度）越大，母球滚动轨迹越长", () => {
    const table = makeTable([[-0.3, 0]])
    const slow = predictAim(table, 0.6, 1.2, { x: 0, y: 0 }, 0)
    const fast = predictAim(table, 0.6, 4.5, { x: 0, y: 0 }, 0)
    expect(slow).not.toBeNull()
    expect(fast).not.toBeNull()
    expect(length(fast!.cueBounce)).toBeGreaterThan(length(slow!.cueBounce))
  })
})
