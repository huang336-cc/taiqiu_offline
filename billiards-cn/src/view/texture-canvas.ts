/**
 * 纹理工厂共用的 Canvas 工具（去重抽取，行为零改动）。
 *
 * 原先 newCanvas / toTexture 在 5 个 texturefactory 里各写一份，实现完全相同，
 * 属于典型的复制粘贴变异（改一处漏其余）。这里收敛为单一实现：
 *   - makeCanvas(w, h)：按指定像素尺寸创建 2D canvas；
 *   - toTexture(cv)：把 canvas 包成 CanvasTexture。
 *
 * 各工厂保留一行薄封装（无参版传各自的 W/H），调用点零改动。
 */

import { CanvasTexture } from "three"

export interface Canvas2D {
  cv: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
}

/** 创建指定尺寸的 2D canvas（含非空断言，与抽取前各工厂实现一致）。 */
export function makeCanvas(w: number, h: number): Canvas2D {
  const cv = document.createElement("canvas")
  cv.width = w
  cv.height = h
  const ctx = cv.getContext("2d")!
  return { cv, ctx }
}

/** 把 canvas 包装为 CanvasTexture（与抽取前各工厂实现一致）。 */
export function toTexture(cv: HTMLCanvasElement): CanvasTexture {
  return new CanvasTexture(cv)
}
