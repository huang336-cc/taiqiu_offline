import { Vector3 } from "three"
import { Table } from "../src/model/table"
import { TableGeometry } from "../src/view/tablegeometry"

/**
 * 回归：v2.6.3 中袋袋口不再用「袋唇反射」把横向滚过袋口的球弹回。
 * 用户实录（eightball 回放）：母球沿下库滚向中袋口，被反向弹回后落进左底袋。
 */
describe("中袋袋口横向通过（v2.6.3）", () => {
  beforeAll(() => {
    TableGeometry.configureForRule("eightball", 10)
  })

  const action = (vel: Vector3, fp: Vector3) =>
    (
      Table as unknown as {
        middleMouthAction: (
          a: { vel: Vector3 },
          p: Vector3
        ) => { kind: string; pocket?: unknown } | undefined
      }
    ).middleMouthAction({ vel }, fp)

  test("贴库横向滚过中袋口：不判落袋，也不反弹（返回 undefined 放行）", () => {
    // 母球沿下库 +x 运动，进入下中袋袋口带（|x| < 2.6R 且 |y| > tableY - 0.5R）
    const res = action(
      new Vector3(2.3, -0.02, 0),
      new Vector3(-0.04, -0.674, 0)
    )
    expect(res).toBeUndefined()
  })

  test("朝袋内（库外）有明显分量的球仍正常判落袋", () => {
    const res = action(new Vector3(0.2, -1.2, 0), new Vector3(0.02, -0.68, 0))
    expect(res?.kind).toBe("pot")
  })

  test("朝台内滚回的球不拦截", () => {
    const res = action(new Vector3(0.1, 1.2, 0), new Vector3(0.02, -0.68, 0))
    expect(res).toBeUndefined()
  })
})
