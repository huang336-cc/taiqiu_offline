import { Table } from "../../../model/table"
import { Ball } from "../../../model/ball"
import { Cue } from "../../../view/cue"
import { AimEvent } from "../../../events/aimevent"
import { OutcomeType } from "../../../model/outcome"

/**
 * v1.19.2：在**克隆台**上试打一杆，返回母球第一颗撞到的球的 label。
 *
 * 用途：低档策略在出杆前做最后一道自检 —— 「这一杆打出去，母球最先碰到谁」。
 * 几何判据（净空、射线）算不出来的情况，物理引擎一次就能给出确定答案：
 * 母球贴着某颗球、球堆里球互相挤压、库里侧的空隙 —— 这些几何近似都会失真。
 *
 * 实测动机：激进档 `path=safe` 的犯规样本里，几何净空显示「线路干净」，
 * 实际母球却先撞上了另一颗球。继续修几何判据是在跟浮点较劲，直接试打
 * 一次反而是最便宜、最不会出错的做法。
 *
 * 与 `Professional.probeFirstHitLabel` 同源，但提取成公共函数：
 *   · 只克隆**在桌上**的球（已落袋球的 pos 是袋内坐标，克隆过来会变成
 *     一圈「幽灵球」，物理与真实桌完全不同）；
 *   · 任何异常（物理引擎深度保护等）都返回 null，绝不向上抛。
 *
 * @returns 首撞球 label；母球全程零接触返回 null
 */
export function probeFirstHit(table: Table, aim: AimEvent): number | null {
  try {
    const cueBall = table.cueball
    const live = table.balls.filter((b: Ball) => b.onTable())
    if (!live.includes(cueBall)) return null

    const clones = live.map((b: Ball) => {
      const nb = new Ball(b.pos.clone(), undefined, b.label)
      nb.setStationary()
      return nb
    })
    const probe = new Table(clones)
    probe.cue = new Cue()
    probe.cueball = clones[live.indexOf(cueBall)]
    probe.cue!.aim = aim
    probe.cue!.hit(probe.cueball)
    let guard = 0
    // 步长与真实模拟一致（1/512 s）
    while (!probe.allStationary() && guard++ < 200000) {
      probe.advance(0.001953125)
    }
    const cueCollisions = probe.outcome.filter(
      (o) =>
        o.type === OutcomeType.Collision &&
        (o.ballA === probe.cueball || o.ballB === probe.cueball)
    )
    if (cueCollisions.length === 0) return null
    const firstOther =
      cueCollisions[0].ballA === probe.cueball
        ? cueCollisions[0].ballB
        : cueCollisions[0].ballA
    return firstOther?.label ?? null
  } catch {
    return null
  }
}
