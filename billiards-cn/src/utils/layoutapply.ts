/**
 * 自由训练布局的捕获与应用（v2.0.0）
 * ----------------------------------------------------------------------------
 * 「保存 / 恢复 / 复位 / 预设 / 撤销重做」共用这一套：
 *   captureLayout  —— 把当前台面拍成「球号 + 坐标」快照
 *   applyLayout    —— 按快照增删球并摆位（不在快照里的球删掉，缺的球补上）
 *
 * 快照只存球号与坐标，不存 Ball 实例，因此跨增删也能正确还原。
 */

import { Vector3 } from "three"
import { Container } from "../container/container"
import { Ball } from "../model/ball"
import { Table } from "../model/table"
import { Rack } from "./rack"
import { TableGeometry } from "../view/tablegeometry"
import { R } from "../model/physics/constants"
import type { LayoutBall } from "./layoutstore"

/** 号码球可用范围（1~15）。 */
export const MIN_LABEL = 1
export const MAX_LABEL = 15

/** 母球落袋/出界时的安全复位点（开球点）。 */
function cueHome(): { x: number; y: number } {
  return { x: -TableGeometry.X / 2, y: 0 }
}

/**
 * 把当前台面拍成快照。
 * 落袋或出界的目标球不记录（恢复时视为「不在布局里」）；
 * 母球若不在台面，记到开球点，避免恢复到袋口里。
 */
export function captureLayout(table: Table): LayoutBall[] {
  const out: LayoutBall[] = []
  table.balls.forEach((b) => {
    const usable = b.onTable() && !b.offTable
    if (b === table.cueball) {
      const home = cueHome()
      out.push({
        label: 0,
        x: usable ? b.pos.x : home.x,
        y: usable ? b.pos.y : home.y,
      })
      return
    }
    if (!usable) return
    out.push({ label: b.label ?? 0, x: b.pos.x, y: b.pos.y })
  })
  return out
}

/**
 * 按快照重建台面：不在快照里的球删掉，缺的球补上，其余按坐标摆位。
 * 结束后所有球静止、可见，球杆回到母球。
 */
export function applyLayout(container: Container, target: LayoutBall[]): void {
  const table = container.table
  const cueball = table.cueball

  const want = new Map<number, LayoutBall>()
  target.forEach((b) => want.set(b.label, b))
  // 母球必须在
  if (!want.has(0)) {
    const home = cueHome()
    want.set(0, { label: 0, x: home.x, y: home.y })
  }

  // ① 删掉快照里没有的球（母球永不删）
  table.balls.slice().forEach((b) => {
    if (b === cueball) return
    if (!want.has(b.label ?? -1)) {
      table.removeBall(b)
    }
  })

  // ② 摆位 / 补球
  want.forEach((tb, label) => {
    let ball: Ball | undefined
    if (label === 0) {
      ball = cueball
    } else {
      ball = table.balls.find((b) => b.label === label)
    }
    if (!ball) {
      const color = Rack.BALL_COLORS[label] ?? "#ffffff"
      ball = new Ball(new Vector3(tb.x, tb.y, 0), color, label)
      table.addBall(ball)
    }
    ball.pos.set(tb.x, tb.y, 0)
    ball.setStationary()
    ball.offTable = false
    ball.wasAirborne = false
    ball.updateMesh(0)
  })

  table.cue?.moveTo(cueball.pos)
  container.lastEventTime = performance.now()
}

/** 1~15 里第一个还没用的球号；全满返回 undefined。 */
export function nextFreeLabel(table: Table): number | undefined {
  const used = new Set(table.balls.map((b) => b.label ?? 0))
  for (let label = MIN_LABEL; label <= MAX_LABEL; label++) {
    if (!used.has(label)) return label
  }
  return undefined
}

/**
 * 从 near 出发找一个不与现有球重叠的落点（螺旋外扩）。
 * 找不到时返回 near 本身（调用方需自行处理重叠）。
 */
export function findFreeSpot(table: Table, near: Vector3): Vector3 {
  const clamped = near
    .clone()
    .clamp(
      new Vector3(-TableGeometry.tableX, -TableGeometry.tableY),
      new Vector3(TableGeometry.tableX, TableGeometry.tableY)
    )
  const clear = (p: Vector3) =>
    !table.balls.some(
      (b) => b.onTable() && b.pos.distanceTo(p) < 2 * R * 1.02
    )
  if (clear(clamped)) return clamped

  const step = 2 * R * 1.1
  for (let ring = 1; ring <= 12; ring++) {
    const samples = ring * 8
    for (let i = 0; i < samples; i++) {
      const a = (i / samples) * Math.PI * 2
      const p = new Vector3(
        clamped.x + Math.cos(a) * step * ring,
        clamped.y + Math.sin(a) * step * ring,
        0
      )
      p.clamp(
        new Vector3(-TableGeometry.tableX, -TableGeometry.tableY),
        new Vector3(TableGeometry.tableX, TableGeometry.tableY)
      )
      if (clear(p)) return p
    }
  }
  return clamped
}
