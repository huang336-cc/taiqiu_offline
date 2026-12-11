/**
 * 自由训练预设球型（v2.0.0）
 * ----------------------------------------------------------------------------
 * 只算**坐标**，不创建 Ball 实例 —— 恢复时由 LayoutEditor 按球号取/建球。
 * 这样预设不会额外创建 BallMesh，也不会带随机抖动（布局可复现）。
 */

import { Vector3 } from "three"
import { R } from "../model/physics/constants"
import { TableGeometry } from "../view/tablegeometry"
import type { LayoutBall } from "./layoutstore"

/** 相邻球心间距：略大于直径，避免开局即被判重叠。 */
const GAP = 2 * R * 1.002

export interface LayoutPreset {
  id: string
  /** 中文名（英文名由 UI 层按 id 取）。 */
  name: string
  build(): LayoutBall[]
}

function cueBall(): LayoutBall {
  return { label: 0, x: -TableGeometry.X / 2, y: 0 }
}

function ball(label: number, p: Vector3): LayoutBall {
  return { label, x: p.x, y: p.y }
}

/** 九球菱形：1 号在前、9 号居中。 */
function nineBallDiamond(): LayoutBall[] {
  const across = new Vector3(0, GAP, 0)
  const diagonal = across
    .clone()
    .applyAxisAngle(new Vector3(0, 0, -1), Math.PI / 3)
  const pos = new Vector3(TableGeometry.tableX / 2, 0, 0)
  const pts: Vector3[] = [pos.clone()]

  pos.add(diagonal)
  pts.push(pos.clone())
  pos.sub(across)
  pts.push(pos.clone())
  pos.add(diagonal)
  pts.push(pos.clone())
  pos.sub(across)
  pts.push(pos.clone())
  pos.addScaledVector(across, 2)
  pts.push(pos.clone())
  pos.add(diagonal).sub(across)
  pts.push(pos.clone())
  pos.sub(across)
  pts.push(pos.clone())
  pos.add(diagonal)
  pts.push(pos.clone())

  // 9 号球换到菱形中心（与第 5 颗交换位置，球号不变）
  const tmp = pts[4].clone()
  pts[4].copy(pts[8])
  pts[8].copy(tmp)

  return [cueBall(), ...pts.map((p, i) => ball(i + 1, p))]
}

/** 十五球三角：1~15 号。 */
function fifteenTriangle(): LayoutBall[] {
  const across = new Vector3(0, GAP, 0)
  const diagonal = across
    .clone()
    .applyAxisAngle(new Vector3(0, 0, -1), Math.PI / 3)
  const pos = new Vector3(TableGeometry.X / 2, 0, 0)
  const pts: Vector3[] = [pos.clone()]

  for (let row = 2; row <= 5; row++) {
    pos.add(diagonal)
    // 每行先回到该行最上端，再逐个往下排
    pos.sub(across.clone().multiplyScalar(row - 1))
    for (let i = 0; i < row; i++) {
      pts.push(pos.clone())
      pos.add(across)
    }
    // 循环结束后 pos 已越过该行末尾，回退一格供下一行使用
    pos.sub(across)
  }

  return [cueBall(), ...pts.slice(0, 15).map((p, i) => ball(i + 1, p))]
}

/** 单球：母球 + 一颗目标球，练基本功。 */
function singleBall(): LayoutBall[] {
  return [
    cueBall(),
    ball(1, new Vector3(TableGeometry.tableX / 2, 0, 0)),
  ]
}

/** 三球：母球 + 两颗目标球。 */
function threeBalls(): LayoutBall[] {
  return [
    cueBall(),
    ball(1, new Vector3(TableGeometry.tableX / 2, GAP * 0.5, 0)),
    ball(2, new Vector3(TableGeometry.tableX / 2, -GAP * 0.5, 0)),
  ]
}

/** 只留母球（等同「清空」）。 */
function cueOnly(): LayoutBall[] {
  return [cueBall()]
}

export const LAYOUT_PRESETS: LayoutPreset[] = [
  { id: "nineball", name: "九球菱形", build: nineBallDiamond },
  { id: "triangle15", name: "十五球三角", build: fifteenTriangle },
  { id: "three", name: "三球", build: threeBalls },
  { id: "single", name: "单球", build: singleBall },
  { id: "cueonly", name: "只留母球", build: cueOnly },
]

export function presetById(id: string): LayoutPreset | undefined {
  return LAYOUT_PRESETS.find((p) => p.id === id)
}
