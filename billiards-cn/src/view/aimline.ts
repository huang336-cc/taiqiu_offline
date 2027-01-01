import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  Mesh,
  MeshBasicMaterial,
  Vector3,
} from "three"
import {
  R,
  g,
  slidingFriction,
  rollingDecelFor,
  spinDecel,
} from "../model/physics/constants"
import { cueStrike } from "../model/physics/physics"
import { upCross } from "../utils/three-utils"
import { TableGeometry } from "./tablegeometry"
import { PocketGeometry } from "./pocketgeometry"
import { cornerPocketPotEntry, middleMouthPotEntry } from "./pocketreach"
import type { Ball } from "../model/ball"
import type { Table } from "../model/table"
import {
  capAfterBounce,
  capPolyline,
  polylineLength,
  predictAim,
  type AimPrediction,
} from "./aimpredict"
import type { AimLineMode } from "../utils/settings"

/**
 * 进球辅助线（纯 3D 场景内渲染）。
 *
 * 结构固定两段：
 *   ① 实线：母球球心 → 目标球碰撞接触点
 *   ② 虚线：碰撞接触点 → 球袋进球中心点
 * 另外在母球撞击瞬间所处的位置画一个「幽灵球」圆环，直观表示接触姿态。
 *
 * 实现要点（对应需求约束）：
 * - 不用 LineBasicMaterial：WebGL 下 linewidth 恒为 1px，无法「粗细固定」，
 *   且远近粗细不一致。这里把每一段线做成贴着台呢平面的三角形带（ribbon），
 *   线宽是真实的物理宽度，任何视角、任何距离都稳定。
 * - 全部顶点的 z 固定在台呢平面（z = -R + 微小抬升），绝不悬空。
 * - depthTest 打开、depthWrite 关闭：台球、库边会正常遮挡辅助线，
 *   辅助线自身不会互相打架，也不会盖住球模型。
 * - 顶点缓冲一次性预分配，靠 drawRange 控制实际绘制量，逐帧刷新零 GC。
 */

/**
 * ribbon 最多容纳的四边形数量（每个四边形 = 2 三角形 = 6 顶点）。
 *
 * v1.3.85：软边渐变把每段线拆成 **3 个横向条带**，所以容量要按 3 倍留。
 * 原 192 是按「一段线 = 1 个 quad」估的；实线+虚线（虚线按 42mm 节奏切）
 * 的段数上限约 60，乘 3 后 192 仍然够用，但留到 384 更稳妥。
 *
 * v1.3.93：384 实测**不够**，提高到 640。逐项算一遍容量账（每段按 3 条带计）：
 *
 *   - 幽灵球圆环  RING_SEGMENTS=32 段 × 3 = **96 quads**
 *   - 袋口指示圈  同 32 段 × 3        = **96 quads**
 *   - 母球行进线  Ribbon.trace 内部再拆 4 小段 × 3 = 12 quads
 *   - 虚线        段数 = total / 70mm。白球贴库、目标球紧邻远端袋口时，
 *                 虚线可长达整个台面对角线（≈3.2m）→ 45 段 × 3 = **135 quads**
 *
 * 合计峰值 ≈ 96 + 96 + 12 + 135 = 339，已经逼近 384；一旦牌面更密
 * （多球堆、袋口区多颗球同时被标出），就会触发静默截断 —— 用户看到的
 * 「辅助线该有的部分没有 / 画一半断掉」正是这里。
 *
 * 提到 640 留出约 1.9 倍余量，同时保留溢出计数（见 Ribbon.overflowed）
 * 供开发期断言，不再让超限无声无息。
 *
 * v2.18.11：预测线改为真实物理仿真轨迹（会多次撞库反弹、折角分段画虚线），
 * 单条预测线的段数从几十涨到几百，容量再提到 2048（约 60KB 顶点缓冲）。
 */
const MAX_QUADS = 2048
const FLOATS_PER_QUAD = 6 * 3
/** 每顶点额外带 1 个 alpha 分量（v1.3.85：软边渐变） */
const FLOATS_PER_QUAD_ALPHA = 6 * 1

/** 线宽（米）。球直径 2R≈65.5mm，7mm 的线既看得清又不糊住球 */
const LINE_WIDTH = 0.007
/**
 * v1.3.94（顶杆 / 母球走位预测）：青色母球预测线的标定。
 *   CUE_TRAVEL_BASE：自然切线分离行程系数。切球越薄(切线越大)母球分得越远，
 *                     乘以该系数得到预测长度（满切 ≈ 1.0m）。
 *   CUE_TRAVEL_SPIN：高低杆增量系数。顶/缩杆沿连心线再增减一段行程。
 */
const CUE_TRAVEL_BASE = 1.0
const CUE_TRAVEL_SPIN = 0.7
/** 台呢平面：球心在 z=0，球半径 R，故台面在 z=-R。抬 1.5mm 防止 z-fighting */
const PLANE_Z = -R + 0.0015
/** 虚线节奏（米） */
const DASH_LEN = 0.042
const DASH_GAP = 0.028
/** 幽灵球圆环的分段数 */
const RING_SEGMENTS = 32

class Ribbon {
  readonly mesh: Mesh
  private readonly positions: Float32Array
  private readonly attribute: BufferAttribute
  /**
   * v1.3.85：逐顶点透明度。
   *
   * 此前整条 ribbon 是**纯白不透明**的一个色块（`MeshBasicMaterial` 单一
   * opacity），在画面里像一片硬纸片 —— 两侧是刀切一样的直角边，没有柔化，
   * 也没有"光带"的感觉。
   *
   * 改为：中心线两端不透明、两侧边缘完全透明，形成横向渐变。
   * 视觉上从"白纸片"变成"柔和的光带"，这是低成本高回报的一处观感提升。
   */
  private readonly alphas: Float32Array
  private readonly alphaAttr: BufferAttribute
  private quads = 0
  /**
   * v1.3.93：本次重建中被容量丢弃的四边形数。
   *
   * 原先超限是 `if (this.quads >= MAX_QUADS) return` —— **静默截断**，
   * 辅助线画一半就没了，且没有任何信号说明「这是被截断而不是本该如此」。
   * 现在计数暴露出来，`AimLine.update` 每次 begin 时清零，
   * 开发期可通过 `AimLine.lastOverflow` 断言；玩家侧不产生额外噪音。
   */
  overflowed = 0

  constructor(opacity: number, color = 0xffffff) {
    this.positions = new Float32Array(MAX_QUADS * FLOATS_PER_QUAD)
    this.attribute = new BufferAttribute(this.positions, 3)
    this.attribute.setUsage(DynamicDrawUsage)

    this.alphas = new Float32Array(MAX_QUADS * FLOATS_PER_QUAD_ALPHA)
    this.alphaAttr = new BufferAttribute(this.alphas, 1)
    this.alphaAttr.setUsage(DynamicDrawUsage)

    const geometry = new BufferGeometry()
    geometry.setAttribute("position", this.attribute)
    geometry.setAttribute("aAlpha", this.alphaAttr)
    geometry.setDrawRange(0, 0)
    const material = new MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      depthTest: true,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
      fog: false,
    })
    /**
     * 用逐顶点 alpha 调制整体 opacity：`vAlpha` 由 `onBeforeCompile`
     * 注入到片元着色器，在 `diffuseColor.a` 上再乘一次。
     * 这样边缘 alpha=0（完全透明）→ 中心 alpha=1（保持原 opacity），
     * 得到横向柔边。不引入贴图，零采样开销。
     *
     * 注意：`onBeforeCompile` 不是 `MeshBasicMaterial` 构造参数的类型成员
     * （three 把它挂在实例上而非 `Parameters`），所以必须在构造之后赋值。
     */
    material.onBeforeCompile = (shader: any) => {
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          `#include <common>
             attribute float aAlpha;
             varying float vAlpha;`
        )
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
             vAlpha = aAlpha;`
        )
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
             varying float vAlpha;`
        )
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
             diffuseColor.a *= vAlpha;`
        )
    }
    this.mesh = new Mesh(geometry, material)
    this.mesh.renderOrder = 6
    // 顶点每帧改写，包围盒不可靠，直接关掉视锥剔除
    this.mesh.frustumCulled = false
    this.mesh.visible = false
  }

  begin() {
    this.quads = 0
    this.overflowed = 0
    /**
     * 每帧重置 alpha 缓冲为 0（v1.3.85 修复）。
     *
     * 病灶：`setDrawRange` 只消费**前 N 个顶点**，而上一帧写入的更远的顶点
     * 残留在缓冲里。当本帧线段数变少时，长尾区域会画出**上一帧的幽灵几何**。
     * 残留顶点的 alpha 是上一帧的旧值（含非零），所以表现为逐帧闪现的白斑。
     *
     * 归零后：任何被本次 `begin()` 之后重新写过的顶点才可能可见；
     * 未被重写的残留顶点 alpha=0，即使位置还在也被着色器丢弃。
     * 代价是每帧一次 `fill()`（384*6=2304 个 float），远小于一次上传开销。
     */
    this.alphas.fill(0)
  }

  /**
   * 带拖尾的行进线（v1.3.85 新增）。
   *
   * 结构：沿 A→B 方向切成 4 个等长台阶（每段 `seg = len/4`），
   * 宽度权重走 `1 → 1 → 1 → 0`，即**主体等宽、末端一格拉成锥尖**。
   * 相比 `segment()` 的「一根等宽棍子」，多了方向感和消隐感 —— 这是
   * 现实中「瞄准辅助线」的常见画法（激光笔/激光瞄准器的尾迹）。
   *
   * 语义澄清（踩过坑）：
   * 这里**不需要**横向前 4 格铺 `[0,1,1,1]`，因为 `half` 已经就是半宽。
   * 宽度权重 `W[u] * half` 的自然取值就是 `(1,1,1,1,0)` —— 4 格满宽 + 收尖。
   *
   * 此前误把 `W` 写成 `(0,1,2,3,4)*half`（即 `(0,1,1,1,1)` 的错解），
   * 会让 u=0 那格宽度为 0（起点处塌成一点），同时整体宽度变成 0~1 格
   * 而不是 ±half，得到一堆**朝不同方向的白色尖楔** —— 就是画面上
   * 围绕白球的那几片"白色花瓣"。修复见下方 `const k = half`。
   */
  trace(ax: number, ay: number, bx: number, by: number, half: number) {
    const dx = bx - ax
    const dy = by - ay
    const len = Math.sqrt(dx * dx + dy * dy)
    if (len < 1e-6) return
    const ux = dx / len
    const uy = dy / len
    const seg = len / 4
    // 横向单位法线（已含半宽，直接乘权重即可）
    const nx = -uy * half
    const ny = ux * half
    const p = this.positions
    const a = this.alphas
    for (let u = 0; u < 4; u++) {
      if (this.quads >= MAX_QUADS) {
        this.overflowed++
        return
      }
      // 宽度权重：u=0,1,2 满宽，u=3 收尖到 0
      const k0 = u === 0 || u === 4 ? half : half
      const k1 = u === 3 ? 0 : half
      const x0 = ax + ux * (u * seg)
      const y0 = ay + uy * (u * seg)
      const x1 = ax + ux * ((u + 1) * seg)
      const y1 = ay + uy * ((u + 1) * seg)
      const o = this.quads * FLOATS_PER_QUAD
      // 三角形 1：P0 / P1 / Q1
      p[o] = x0 + nx * (k0 / half)
      p[o + 1] = y0 + ny * (k0 / half)
      p[o + 2] = PLANE_Z
      p[o + 3] = x1 + nx * (k1 / half)
      p[o + 4] = y1 + ny * (k1 / half)
      p[o + 5] = PLANE_Z
      p[o + 6] = x1 - nx * (k1 / half)
      p[o + 7] = y1 - ny * (k1 / half)
      p[o + 8] = PLANE_Z
      // 三角形 2：P0 / Q1 / Q0
      p[o + 9] = x0 + nx * (k0 / half)
      p[o + 10] = y0 + ny * (k0 / half)
      p[o + 11] = PLANE_Z
      p[o + 12] = x1 - nx * (k1 / half)
      p[o + 13] = y1 - ny * (k1 / half)
      p[o + 14] = PLANE_Z
      p[o + 15] = x0 - nx * (k0 / half)
      p[o + 16] = y0 - ny * (k0 / half)
      p[o + 17] = PLANE_Z
      // alpha：满宽区实心，收尖段淡出
      const oa = this.quads * FLOATS_PER_QUAD_ALPHA
      const a0 = u === 3 ? 0.85 : 1
      const a1 = u === 3 ? 0 : 1
      a[oa] = a0
      a[oa + 1] = a1
      a[oa + 2] = a1
      a[oa + 3] = a0
      a[oa + 4] = a1
      a[oa + 5] = a0
      this.quads++
    }
  }

  /**
   * 定宽等宽段（v1.3.85 软边渐变）。
   *
   * 每个四边形横向拆成 3 个条带，alpha 走 `0 → 0.85 → 0.85 → 0`：
   * 两侧边缘完全透明、中间实心，视觉上从"刀切白纸片"变成"柔和光带"。
   */
  segment(ax: number, ay: number, bx: number, by: number, halfWidth: number) {
    const dx = bx - ax
    const dy = by - ay
    const len = Math.sqrt(dx * dx + dy * dy)
    if (len < 1e-6) return
    const nx = (-dy / len) * halfWidth
    const ny = (dx / len) * halfWidth
    const p = this.positions
    const a = this.alphas
    /** 横向归一化位置与对应 alpha */
    const W = [-1, -0.45, 0.45, 1]
    const A = [0, 0.85, 0.85, 0]
    const px = [ax + nx * W[0], ax + nx * W[1], ax + nx * W[2], ax + nx * W[3]]
    const py = [ay + ny * W[0], ay + ny * W[1], ay + ny * W[2], ay + ny * W[3]]
    const qx = [bx + nx * W[0], bx + nx * W[1], bx + nx * W[2], bx + nx * W[3]]
    const qy = [by + ny * W[0], by + ny * W[1], by + ny * W[2], by + ny * W[3]]
    for (let i = 0; i < 3; i++) {
      if (this.quads >= MAX_QUADS) {
        this.overflowed++
        break
      }
      const o = this.quads * FLOATS_PER_QUAD
      const oa = this.quads * FLOATS_PER_QUAD_ALPHA
      // 三角形 1: P[i] / P[i+1] / Q[i+1]
      p[o] = px[i]
      p[o + 1] = py[i]
      p[o + 2] = PLANE_Z
      p[o + 3] = px[i + 1]
      p[o + 4] = py[i + 1]
      p[o + 5] = PLANE_Z
      p[o + 6] = qx[i + 1]
      p[o + 7] = qy[i + 1]
      p[o + 8] = PLANE_Z
      a[oa] = A[i]
      a[oa + 1] = A[i + 1]
      a[oa + 2] = A[i + 1]
      // 三角形 2: P[i] / Q[i+1] / Q[i]
      p[o + 9] = px[i]
      p[o + 10] = py[i]
      p[o + 11] = PLANE_Z
      p[o + 12] = qx[i + 1]
      p[o + 13] = qy[i + 1]
      p[o + 14] = PLANE_Z
      p[o + 15] = qx[i]
      p[o + 16] = qy[i]
      p[o + 17] = PLANE_Z
      a[oa + 3] = A[i]
      a[oa + 4] = A[i + 1]
      a[oa + 5] = A[i]
      this.quads++
    }
  }

  end() {
    this.attribute.needsUpdate = true
    this.alphaAttr.needsUpdate = true
    this.mesh.geometry.setDrawRange(0, this.quads * 6)
    this.mesh.visible = this.quads > 0
  }

  hide() {
    this.quads = 0
    this.mesh.geometry.setDrawRange(0, 0)
    this.mesh.visible = false
  }
}

/** 射线沿途的截断结果 */
interface TraceResult {
  x: number
  y: number
  /** 命中的球（母球行进线用来确定目标球），没有则 null */
  ball: Ball | null
  /** 是否终止于球袋 */
  pocket: boolean
  /** 命中袋口时的「袋心」（用于在虚线尾端画一个指示点）。无袋口时为 null */
  pocketCenter: Vector3 | null
}

/**
 * v1.4.1：碰撞抛离（throw）—— 目标球被撞后的真实初始方向（模块级纯函数，
 * 便于 harness 与渲染层共用同一段公式，防止实现漂移）。
 *
 * 按**与物理完全同源**的公式重算（cueStrike 的出杆折减、cueToSpin 的
 * 打点→自旋映射、collisionthrow.ts 的动摩擦 μ(v) 与切向脉冲上限）：
 *
 *   1. 母球撞击瞬间平动 vel 与自旋 rvel（b 静止，无 b.rvel 项）；
 *   2. 接触点相对速度 vPoint = vel + (−R·ab)×rvel；
 *   3. 分解为法向 vRelN 与切向 vRelT，动摩擦 μ = 0.01 + 0.108·e^(−1.088·|vRelT|)；
 *   4. 切向脉冲 jt = min(μ·Jn, |vRelT|/7)（摩擦极限 / 粘着极限取小）；
 *   5. 目标球速度 = ab·Jn + t̂·jt（竖直分量物理里被压平，取水平方向）。
 *
 * 力度用瞄准面板当前的出杆速度 —— 与实际击球是**同一个值**（cue.strike
 * 直接读 aim.power），因此 μ 的速度依赖是准确的，不是估算。
 * 无力度信息或无切向相对速度时返回 null（不修正，画连心线）。
 */
/**
 * v2.13.0：与 Ball.updateVelocity / sliding / rollingFull 逐帧同源的一维走位积分。
 *
 * 新台呢摩擦模型下，滑动摩擦 μ(u) 随接触点滑移速度 u 连续变化（高速渐近 μs，
 * 滑移趋零回到 μr），旧的「恒定 aSlide = μs·g + dSlide = 0.245·v0²/aSlide」
 * 近似会在低速/强低杆段落错判滑→滚切换点，造成辅助线 throw 偏角误差 >1.5°。
 *
 * 这里用与物理引擎一致的 1/512 步长复现：
 *   · 滑动段：u = v − R·ω_t，du/dt = −(7/2)·μ(|u|)·g；单步内滑移过零时按
 *     ball.ts 的过零比例裁剪冲量并 forceRoll 切入纯滚动；
 *   · 滚动段：a = rollingDecelFor(vx, vy)（含斯诺克 nap 方向性），位置用与
 *     Ball.update 相同的梯形积分，最后一步按剩余距离精确求 τ；
 *   · 竖轴自旋（侧旋）按 spinDecel 独立线性衰减。
 *
 * 在平杆与常规抬杆下，ω_h 始终平行于 upCross(行进方向)，接触点滑移恒沿行进
 * 方向，因此一维标量即可精确复现三维物理的球心速度与自转。
 */
export function rolloutToDistance(
  v0: number,
  wt0: number,
  wz0: number,
  dist: number,
  dirX: number,
  dirY: number,
  dt = 1 / 512
): { v: number; wt: number; wz: number; rolling: boolean } {
  let v = v0
  let wt = wt0
  let wz = wz0
  let x = 0
  const decaySpin = (h: number) => {
    const sgn = Math.sign(wz)
    wz = sgn * Math.max(0, Math.abs(wz) - spinDecel * h)
  }
  // ① 滑动段（Ball.update 的 Sliding 分支：位置用旧速度 Euler 积分）
  for (let i = 0; i < 30000 && x < dist; i++) {
    const u = v - R * wt
    const q = Math.abs(u)
    const mu = slidingFriction(q)
    const stepSlip = 3.5 * mu * g * dt
    if (q <= stepSlip) {
      // 单步内滑移过零：按 ball.ts 的 slip0/(slip0+slip1) 裁剪并 forceRoll
      const subDt = q / (3.5 * mu * g)
      x += v * subDt
      v -= (2 / 7) * u
      wt = v / R
      decaySpin(subDt)
      break
    }
    x += v * dt
    v -= mu * g * Math.sign(u) * dt
    wt += ((2.5 * mu * g) / R) * Math.sign(u) * dt
    decaySpin(dt)
    if (x >= dist) return { v, wt, wz, rolling: false }
  }
  // ② 纯滚动段（Ball.update 的 Rolling 分支：梯形积分）
  for (let i = 0; i < 30000 && x < dist; i++) {
    if (v < 0.01) {
      v = 0
      wt = 0
      break
    }
    const a = rollingDecelFor(dirX * v, dirY * v)
    const rem = dist - x
    const dxFull = v * dt - 0.5 * a * dt * dt
    if (dxFull >= rem) {
      const tau = (v - Math.sqrt(Math.max(0, v * v - 2 * a * rem))) / a
      v = Math.max(0, v - a * tau)
      wt = v / R
      decaySpin(tau)
      break
    }
    x += dxFull
    v = Math.max(0, v - a * dt)
    wt = v / R
    decaySpin(dt)
  }
  return { v, wt, wz, rolling: true }
}

export function computeThrowDeflect(
  aimDx: number,
  aimDy: number,
  ncx: number,
  ncy: number,
  offset: { x: number; y: number } | undefined,
  elevation: number,
  power: number | undefined,
  /** 母球 → ghost 球心距离（米）：撞击瞬间速度由此反推，不能省略 */
  cueToBall = 0
): { x: number; y: number } | null {
  if (!power || power <= 0) return null
  const ox = offset?.x ?? 0
  const oy = offset?.y ?? 0
  /**
   * 撞击瞬间球心速度 + 3D 自转：与 cueStrike / sliding / rollingFull 同源积分。
   * 高低杆、侧旋、速度相关滑摩、滑→滚过零切换、斯诺克 nap 全部由
   * rolloutToDistance 按真实物理步进复现，不再用固定 μs 的两段近似。
   *
   * 实测校验（tools/harness/throwcheck.ts，28 组侧旋/切球/高低杆样本）：
   *   预测偏角与真实物理误差 < 0.5°（此前近似模型在 45°/低杆/30R 达 1.65°）。
   */
  const d = Math.max(0.01, cueToBall)
  // 台面为 XY 平面、z 为高度：2D 瞄准方向 (aimDx, aimDy) 映射到 3D 必须是 (x, y, 0)
  const axis = new Vector3(aimDx, aimDy, 0).normalize()
  const rollAxis = upCross(axis).clone()
  const strike = cueStrike(Math.atan2(aimDy, aimDx), power, new Vector3(ox, oy, 0), elevation)
  const v0h = Math.hypot(strike.vel.x, strike.vel.y)
  const roll = rolloutToDistance(
    v0h,
    strike.rvel.dot(rollAxis),
    strike.rvel.z,
    d,
    axis.x,
    axis.y
  )
  const vi = roll.v
  /** 完整 3D 自转：横轴滚动/高低杆 + 竖轴侧旋（含 spinDecel 衰减） */
  const rvel = rollAxis.multiplyScalar(roll.wt).setZ(roll.wz)

  const velI = new Vector3(
    aimDx * vi * Math.cos(elevation),
    aimDy * vi * Math.cos(elevation),
    vi * Math.sin(elevation)
  )

  // 连心线与接触点相对速度（collisionthrow.ts 同构，b 静止）
  const ab = new Vector3(ncx, ncy, 0)
  const vPoint = velI.clone().add(ab.clone().multiplyScalar(-R).cross(rvel))

  const vRelN = ab.dot(vPoint)
  if (vRelN <= 0) return null
  const vRelT = vPoint.clone().addScaledVector(ab, -vRelN)
  const vRelMag = vRelT.length()
  if (vRelMag < 1e-8) return null
  // 动摩擦与脉冲上限（单位质量归一，m 在冲量/速度换算中消去）
  const muEff = 0.01 + 0.108 * Math.exp(-1.088 * vRelMag)
  const jn = 0.9625 * vRelN // e = 0.925
  const jt = Math.min(muEff * jn, vRelMag / 7)
  // 切向脉冲沿 3D 切向方向；物理里 b.vel.z 被压平，故只取水平分量
  const vB = ab
    .clone()
    .multiplyScalar(jn)
    .addScaledVector(vRelT.normalize(), jt)
  const len = Math.hypot(vB.x, vB.y)
  if (len < 1e-9) return null
  return { x: vB.x / len, y: vB.y / len }
}

export class AimLine {
  /** 加入场景的根节点 */
  readonly group = new Group()
  private readonly solid = new Ribbon(0.6)
  private readonly dashed = new Ribbon(0.5)
  /**
   * v1.3.94（顶杆 / 母球走位预测）：青色「母球预测线」。
   *
   * 实线画「母球→碰撞接触点」，虚线画「接触点→袋心」；但这两条都只描述
   * **目标球**的命运。高低杆(顶/缩)会显著改变**母球**撞后去向，而原辅助线
   * 完全不反映 —— 玩家打了跟杆却看不到母球会滚去哪。这里补一条青色虚线：
   * 从幽灵球(母球接触瞬间位置)出发，沿「自然切线分离 + 高低杆前/后分量」
   * 预测的方向延伸，长度随切球厚薄与打点变化，直观给出母球落点。
   */
  private readonly cuePred = new Ribbon(0.5, 0x35d0ff)
  private readonly trace: TraceResult = {
    x: 0,
    y: 0,
    ball: null,
    pocket: false,
    pocketCenter: null,
  }

  /* ---------- v2.18.11：物理预测轨迹缓存（按瞄准/球位/杆法变化 + 自适应节流） ---------- */
  private predKey = ""
  private predData: AimPrediction | null = null
  private predHas = false
  private predAt = 0
  private predInterval = 0

  constructor() {
    this.group.name = "AimLine"
    this.group.add(this.solid.mesh)
    this.group.add(this.dashed.mesh)
    this.group.add(this.cuePred.mesh)
    this.group.renderOrder = 6
  }

  hide() {
    this.solid.hide()
    this.dashed.hide()
    this.cuePred.hide()
  }

  /**
   * 重建两段辅助线。
   *
   * @param table     当前牌桌（读母球、在台球、袋口）
   * @param angle     当前瞄准角（弧度）
   * @param maxLen    无袋口可指时线条的最大长度（米）
   * @param offset    v1.3.93：当前打点（x=左右塞，y=高低杆），缺省视作中杆
   * @param elevation v1.3.93：抬杆角（弧度），缺省视作平杆
   */
  update(
    table: Table,
    angle: number,
    maxLen: number,
    offset?: { x: number; y: number },
    elevation = 0,
    power?: number,
    /** v2.19.0：辅助线档位（off/aim/pot/walk/full），决定画哪些线与反弹画多长 */
    mode: AimLineMode = "full"
  ) {
    const cueball = table.cueball
    if (!cueball || !cueball.onTable() || mode === "off") {
      this.hide()
      return
    }
    const dx = Math.cos(angle)
    const dy = Math.sin(angle)
    const ox = cueball.pos.x
    const oy = cueball.pos.y
    const half = LINE_WIDTH / 2
    // v2.18.11：真实物理轨迹预测（母球/目标球撞库反弹、旋速与球速全由引擎算）
    const pred = this.getPrediction(table, angle, offset, elevation, power)

    /**
     * v1.3.93：抬杆导致的有效射程衰减。
     *
     * `cueStrike` 里水平初速是 `speed * cos(elevation)` —— 抬得越陡，白球在
     * 台面上跑得越近（那部分能量转成了回旋/扎杆效应）。原先辅助线不建模这一项，
     * 抬杆时线画到哪儿、球却停得更早，看着就是「线不准」。
     *
     * 这里不重跑物理，只做**射程缩放**：用 cos(θ) 缩放「母球行进线」的长度。
     * 方向不受影响（抬杆不改变水平方向），所以线仍然指向正确的目标，
     * 只是长度变短 —— 这恰好把「抬杆后打不了那么远」如实画出来了。
     */
    const rangeScale =
      elevation > 1e-4 ? Math.max(0.35, Math.cos(elevation)) : 1

    /**
     * v1.3.93：侧旋（左右塞）对母球撞库反弹角的偏转量。
     *
     * 物理侧（physics.ts 的 `bounceHanBlend`）在球撞库时会把「平动反弹方向」
     * 与「旋转带来的切向分量」做混合，所以加塞后反弹角相对理想镜面反射会偏。
     * 偏转方向取决于塞的符号与撞的是哪条库。
     *
     * 修正幅度用 R 作尺度、按塞量线性缩放，系数 1.35 是让「满塞 + 正向撞库」
     * 大约偏 5~7° 的量级 —— 与真实台球里「塞对反弹角的影响」感知一致，
     * 不至于夸张到把线甩到另一条库上。
     *
     * 注意：这个修正**只作用于撞库分支的反射方向**。撞球分支（母球击中
     * 目标球）的分离角主要由切角决定、受塞影响小得多，不做修正以免过度拟合。
     */
    const sideSpin = offset?.x ?? 0

    // ---- ① 母球行进线：球心 → 首个碰撞点（球 / 库边 / 袋口） ----
    const effectiveMaxLen = maxLen === Infinity ? maxLen : maxLen * rangeScale
    this.rayTrace(ox, oy, dx, dy, table.balls, cueball, null, effectiveMaxLen)
    const hitBall = this.trace.ball
    let ghostX = this.trace.x
    let ghostY = this.trace.y

    // v2.18.11：无球可撞时直接用物理仿真的真实射程终点（含球速/杆法/抬杆），
    // 不再用 cos(elevation) 近似缩放，也不再手工偏转侧旋反弹角。
    const usePredApproach = !hitBall && pred && pred.cueApproach.length >= 2
    if (usePredApproach) {
      ghostX = pred!.cueApproach[pred!.cueApproach.length - 2]
      ghostY = pred!.cueApproach[pred!.cueApproach.length - 1]
    }

    // 抬杆时把「未撞到球」的落点沿瞄准线收近，如实反映射程衰减
    if (!hitBall && !usePredApproach && rangeScale < 1) {
      const fullLen = Math.hypot(ghostX - ox, ghostY - oy)
      const shrunk = fullLen * rangeScale
      ghostX = ox + dx * shrunk
      ghostY = oy + dy * shrunk
    }

    // 撞库反射修正：仅当 terminate 在库边（既没撞球也没落袋）时生效
    if (!hitBall && !usePredApproach && !this.trace.pocket && Math.abs(sideSpin) > 1e-3) {
      const bdx = ghostX - ox
      const bdy = ghostY - oy
      const blen = Math.hypot(bdx, bdy)
      if (blen > 1e-6) {
        // 判断撞的是哪一组库：比较 |x| 与 |y| 更接近边界的一侧
        const onLongRail =
          Math.abs(Math.abs(ghostX) - TableGeometry.tableX) <
          Math.abs(Math.abs(ghostY) - TableGeometry.tableY)
        const spinSign = Math.sign(sideSpin)
        // 长库（x = ±tableX）：法线沿 x，塞把它推向 y，偏转角符号随库侧翻转
        // 短库（y = ±tableY）：法线沿 y，塞把它推向 x
        const rot = onLongRail ? spinSign * Math.sign(ghostX || 1) : -spinSign * Math.sign(ghostY || 1)
        const deflect = rot * sideSpin * 1.35 * R
        // 在落点处把方向转一个小角度，落点随之侧移
        const s = Math.sin(deflect)
        const c = Math.cos(deflect)
        const nx2 = bdx * c - bdy * s
        const ny2 = bdx * s + bdy * c
        ghostX = ox + nx2
        ghostY = oy + ny2
      }
    }

    this.solid.begin()
    this.dashed.begin()
    this.cuePred.begin()

    if (!hitBall) {
      // 前方没有球：实线画母球行进到第一落点（库边/停止），
      // 若物理预测显示会撞库反弹，则用青色虚线接上反弹后的真实轨迹（不再穿出球桌）。
      this.solid.trace(ox, oy, ghostX, ghostY, half)
      if (
        pred &&
        (mode === "walk" || mode === "full") &&
        pred.cueBounce.length >= 2
      ) {
        let poly = [ghostX, ghostY, ...pred.cueBounce]
        // walk 档：反弹后只显示半程；full 档：全程
        if (mode === "walk") poly = capPolyline(poly, polylineLength(poly) * 0.5)
        if (polylineLength(poly) > maxLen) poly = capPolyline(poly, maxLen)
        this.dashPolyline(this.cuePred, poly, half)
      }
      this.solid.end()
      this.dashed.end()
      this.cuePred.end()
      return
    }

    // 目标球被撞后的行进方向 = 幽灵球球心 → 目标球球心
    let tx = hitBall.pos.x - ghostX
    let ty = hitBall.pos.y - ghostY
    const tlen = Math.sqrt(tx * tx + ty * ty)
    if (tlen < 1e-6) {
      this.solid.trace(ox, oy, ghostX, ghostY, half)
      this.solid.end()
      this.dashed.end()
      this.cuePred.end()
      return
    }
    tx /= tlen
    ty /= tlen

    // v1.4.1：碰撞抛离（throw）修正。
    //
    // 物理侧 collisionthrow.ts 会在两球碰撞时施加**切向摩擦脉冲**：母球带
    // 侧旋（绕竖轴自旋在接触点产生纯切向表面速度）、或薄切时母球平动自身
    // 的切向分量，都会把目标球往接触点相对滑动的方向「带偏」θ ≈ μ（弧度，
    // 低速满塞可达 3~5°）—— 1 米行程偏 3~9cm，足以打丢袋口球。此前辅助线
    // 永远画纯连心线方向，玩家加塞/薄切瞄准时「线指着袋口、球却偏出去」，
    // 即用户反馈的「瞄准线歪」，且因高低杆/加塞是常用杆法而稳定复现。
    //
    // 修正只作用于**虚线的目标球初始方向**；接触几何（ghost 球、接触点）
    // 与母球分离预测线仍按连心线（throw 对母球分离方向影响小）。
    // 末参 = 母球→ghost 距离：撞击瞬间的速度与自旋衰减都依赖它。
    const cueToGhost = Math.hypot(ghostX - ox, ghostY - oy)
    const thrown = computeThrowDeflect(
      dx,
      dy,
      tx,
      ty,
      offset,
      elevation,
      power,
      cueToGhost
    )
    const ballDirX = thrown ? thrown.x : tx
    const ballDirY = thrown ? thrown.y : ty

    // 真正的两球表面接触点：幽灵球球心沿目标方向前进 R
    const contactX = ghostX + tx * R
    const contactY = ghostY + ty * R

    // 实线：母球球心 → 碰撞接触点（带拖尾）
    this.solid.trace(ox, oy, contactX, contactY, half)
    // 幽灵球圆环：撞击瞬间母球所在的位置
    this.ring(ghostX, ghostY, R, half * 0.72)
    this.solid.end()

    // 「仅对准线」档：画完实线与幽灵球环就结束，不画进球线/走位线/反弹
    if (mode === "aim") {
      this.dashed.end()
      this.cuePred.end()
      return
    }

    if (pred && (mode === "walk" || mode === "full")) {
      // v2.18.11：用真实物理仿真轨迹替换几何直线预测。
      // ① 目标球虚线：接触点 → 仿真轨迹（含库边反弹/二次碰撞/落袋），封顶 maxLen。
      // walk 档：撞库反弹后只显示半程。
      if (pred.hitOccurred && pred.target.length >= 2) {
        let poly = [contactX, contactY, ...pred.target]
        let capped = false
        if (mode === "walk") {
          poly = capAfterBounce(poly, 0.5)
        }
        if (polylineLength(poly) > maxLen) {
          poly = capPolyline(poly, maxLen)
          capped = true
        }
        this.dashPolyline(this.dashed, poly, half)
        if (pred.targetPotted && !capped && pred.targetPocket) {
          this.ring(
            pred.targetPocket.x,
            pred.targetPocket.y,
            R * 0.55,
            half * 0.6
          )
        }
      }
      // ② 母球青色走位预测线：从幽灵球出发沿仿真撞后轨迹（含旋转/速度决定的
      //    分离角与库边反弹），同样封顶 maxLen；落袋/停住即止，绝不穿出库边。
      // walk 档：反弹后只显示半程。
      if (pred.cueAfter.length >= 2) {
        let poly = [ghostX, ghostY, ...pred.cueAfter]
        if (mode === "walk") {
          poly = capAfterBounce(poly, 0.5)
        }
        if (polylineLength(poly) > maxLen) poly = capPolyline(poly, maxLen)
        this.dashPolyline(this.cuePred, poly, half)
      }
      this.solid.end()
      this.dashed.end()
      this.cuePred.end()
      return
    }

    // ---- 旧几何近似回退（物理仿真异常时保证辅助线仍可用） ----
    // v1.3.94（顶杆 / 母球走位预测）：青色母球预测线。
    // 从幽灵球(母球接触瞬间位置)出发，沿「自然切线分离 + 高低杆前/后分量」
    // 预测方向延伸，长度随切球厚薄与打点变化，直观给出母球落点。
    const incDotN = dx * tx + dy * ty // 入射沿连心线分量(≥0：母球朝目标)
    const lvX = dx - incDotN * tx // 自然切线分离方向(无自旋母球去向)
    const lvY = dy - incDotN * ty
    const lvMag = Math.hypot(lvX, lvY)
    const fwd = offset?.y ?? 0 // 高低杆：顶杆>0 / 缩杆<0
    // 预测方向 = 自然切线 + 沿连心线的高低杆分量（顶杆前向、缩杆后向）
    let pdx = lvX + tx * fwd
    let pdy = lvY + ty * fwd
    const pdMag = Math.hypot(pdx, pdy)
    if (pdMag > 1e-6) {
      pdx /= pdMag
      pdy /= pdMag
    }
    // 预测行程：切球越薄自然走得越远；高低杆再增减。封顶 maxLen 防溢出。
    // v2.19.0：pot/aim 档不画母球走位线（青色），仅 walk/full 显示。
    const travel = Math.min(maxLen, lvMag * CUE_TRAVEL_BASE + Math.abs(fwd) * CUE_TRAVEL_SPIN)
    if ((mode === "walk" || mode === "full") && travel > 0.05 && pdMag > 1e-6) {
      this.dashSegment(this.cuePred, ghostX, ghostY, ghostX + pdx * travel, ghostY + pdy * travel, half)
    }

    // ---- ② 虚线：碰撞接触点 → 球袋入袋交点 ----
    // 注意：trace.x / trace.y 现在是「轨迹与袋口圆周的入袋交点」，
    // 而不是袋心。这样在袋口探测锥内微调角度时，交点会沿袋口圆周移动，
    // 虚线终点跟着动，玩家能直观看到角度变化带来的差异。
    this.rayTrace(
      hitBall.pos.x,
      hitBall.pos.y,
      ballDirX,
      ballDirY,
      table.balls,
      cueball,
      hitBall,
      maxLen
    )
    // v1.1.8：辅助线长度档位（targetLineLength）同时约束虚线预测段的延伸长度，
    // 让 1~5 档在「前方有球 / 袋」的常见瞄准场景下也明显可见地改变线长。
    // 实线段（母球→碰撞点）保留几何准确性，虚线段按 maxLen 截断。
    let dashX = this.trace.x
    let dashY = this.trace.y
    /**
     * v2.3.9：恢复 v2.1.19 的「入袋交点」策略（终点随瞄准角沿袋口滑动）——
     * v2.3.8 把终点钉到袋心（固定点）导致滑动瞄准时末端吸附不动、所有袋口
     * 都失去偏移手感，本次回退。
     *
     * 中袋的入袋交点停在库边线内侧（y = tableY − 0.5R），与可见袋口仍隔一段
     * 空白。仅对中袋把绘制终点沿射线延伸到「中袋袋口圆」的交点：
     *   · 该点沿圆周随方向连续滑动（不吸附，保持微调手感）；
     *   · 又落进袋口内，线末端真正接入袋口，不再悬在库内。
     * 落袋判定本身（物理判据）完全不变，只改绘制终点；角袋沿用入袋交点。
     */
    const pc = this.trace.pocketCenter
    if (pc && Math.abs(pc.x) < 1e-6) {
      const bx = hitBall.pos.x
      const by = hitBall.pos.y
      const r = PocketGeometry.middleRadius
      const rx = pc.x - bx
      const ry = pc.y - by
      const along = rx * ballDirX + ry * ballDirY
      const perpSq = rx * rx + ry * ry - along * along
      if (along > 0 && perpSq < r * r) {
        const tMouth = along - Math.sqrt(r * r - perpSq)
        if (tMouth > 0) {
          dashX = bx + ballDirX * tMouth
          dashY = by + ballDirY * tMouth
        }
      } else {
        // 极斜入袋（射线擦着袋口边缘过、不穿过袋心圆）：延伸到口沿
        // （库边线或侧唇），仍是随方向滑动的边界点
        const side = Math.sign(pc.y)
        const dySide = ballDirY * side
        if (dySide > 1e-9) {
          let tEnd = (side * TableGeometry.tableY - by) / ballDirY
          if (Math.abs(ballDirX) > 1e-9) {
            const inset = PocketGeometry.middleKnuckleInset
            const tSide =
              ((ballDirX > 0 ? inset : -inset) - bx) / ballDirX
            if (tSide > 0 && tSide < tEnd) tEnd = tSide
          }
          if (tEnd > 0) {
            dashX = bx + ballDirX * tEnd
            dashY = by + ballDirY * tEnd
          }
        }
      }
    }
    const ddx = dashX - contactX
    const ddy = dashY - contactY
    const dlen = Math.sqrt(ddx * ddx + ddy * ddy)
    const capped = dlen > maxLen && dlen > 1e-6
    if (capped) {
      const k = maxLen / dlen
      dashX = contactX + ddx * k
      dashY = contactY + ddy * k
    }
    this.dashSegment(this.dashed, contactX, contactY, dashX, dashY, half)
    // 仅当虚线真正抵达袋口时才画目标点指示圈
    if (this.trace.pocketCenter && !capped) {
      this.ring(
        this.trace.pocketCenter.x,
        this.trace.pocketCenter.y,
        R * 0.55,
        half * 0.6
      )
    }
    this.solid.end()
    this.dashed.end()
    this.cuePred.end()
  }

  /**
   * 取（或按节流重建）当前瞄准状态的物理预测轨迹。
   *
   * 一次完整出杆仿真在桌面端约 5~10ms，手机端更慢；在拖拽瞄准期间若每帧都算
   * 会把帧率拖垮。这里按「瞄准状态签名」缓存，并按上次实测耗时自适应节流：
   * 间隔 = clamp(cost×2.2, 24ms, 120ms)，单帧占用始终压在 ~40% 以内；
   * 手指停住后下一拍就会补算到最终准确值。
   */
  private getPrediction(
    table: Table,
    angle: number,
    offset: { x: number; y: number } | undefined,
    elevation: number,
    power: number | undefined
  ): AimPrediction | null {
    if (!power || power <= 0) return null
    const ox = offset?.x ?? 0
    const oy = offset?.y ?? 0
    let key = `${angle.toFixed(4)}|${power.toFixed(3)}|${ox.toFixed(3)}|${oy.toFixed(3)}|${elevation.toFixed(4)}|`
    for (const b of table.balls) {
      key += `${Math.round(b.pos.x * 1000)},${Math.round(b.pos.y * 1000)},${b.onTable() ? 1 : 0};`
    }
    if (this.predHas && key === this.predKey) return this.predData
    const now =
      typeof performance !== "undefined" ? performance.now() : Date.now()
    if (this.predHas && now - this.predAt < this.predInterval) {
      return this.predData
    }
    const t0 = now
    const data = predictAim(table, angle, power, offset, elevation)
    const cost = Math.max(
      0.1,
      (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0
    )
    this.predKey = key
    this.predData = data
    this.predHas = true
    this.predAt = now
    this.predInterval = Math.min(120, Math.max(24, cost * 2.2))
    return data
  }

  /** 沿任意折线画等长虚线（跨库边折角处按段拆分，轨迹绝不穿出球桌） */
  private dashPolyline(
    ribbon: Ribbon,
    flat: number[],
    halfWidth: number
  ) {
    if (flat.length < 4) return
    const total = polylineLength(flat)
    if (total < 1e-5) return
    const stride = DASH_LEN + DASH_GAP
    const n = Math.max(1, Math.floor(total / stride) || 1)
    const pitch = total / n
    const duty = DASH_LEN / stride
    const segLen = pitch * duty
    for (let i = 0; i < n; i++) {
      this.dashArc(ribbon, flat, i * pitch, i * pitch + segLen, halfWidth)
    }
  }

  /** 在折线上画 arc 区间 [a,b] 对应的小段 */
  private dashArc(
    ribbon: Ribbon,
    flat: number[],
    a: number,
    b: number,
    halfWidth: number
  ) {
    let acc = 0
    for (let i = 2; i < flat.length; i += 2) {
      const ax = flat[i - 2]
      const ay = flat[i - 1]
      const bx = flat[i]
      const by = flat[i + 1]
      const d = Math.hypot(bx - ax, by - ay)
      if (d < 1e-9) continue
      const s0 = acc
      const s1 = acc + d
      acc = s1
      if (s1 <= a || s0 >= b) continue
      const t0 = Math.max(0, (a - s0) / d)
      const t1 = Math.min(1, (b - s0) / d)
      if (t1 <= t0) continue
      ribbon.segment(
        ax + (bx - ax) * t0,
        ay + (by - ay) * t0,
        ax + (bx - ax) * t1,
        ay + (by - ay) * t1,
        halfWidth
      )
    }
  }

  /**
   * 画一段虚线（等长实虚交替，贴台面）。
   *
   * v1.3.93：改为「按整段时长均分」而非「按固定步长累加」。
   *
   * 原实现是 `for (s = 0; s < total; s += stride) { e = min(s + DASH_LEN, total) }`。
   * 问题出在最后一段：当 `s` 恰好落在 `total - DASH_LEN` 与 `total` 之间时，
   * `e = total` 会让末段**长于标准 DASH_LEN**；而 `total` 随瞄准角连续变化，
   * 所以玩家微调角度时，末段长度会在「标准长」与「被截断的短段」之间来回跳 ——
   * 观感就是虚线末端在抖，用户报的「辅助线概率性出错」有一部分来自这里。
   *
   * 修法：先按标准 stride 算出需要几段（`n`），再令每段长度恰为
   * `total / n`，相邻段之间按比例留出间隔。这样：
   *   - 段数随 total 阶跃变化（不可避免），但**每段长度始终一致**，
   *     不会出现一根突兀的长段或短段；
   *   - total 变化时整条虚线是「均匀地伸/缩」，视觉上连续。
   */
  private dashSegment(
    ribbon: Ribbon,
    ax: number,
    ay: number,
    bx: number,
    by: number,
    halfWidth: number
  ) {
    const dx = bx - ax
    const dy = by - ay
    const total = Math.sqrt(dx * dx + dy * dy)
    if (total < 1e-5) return
    const ux = dx / total
    const uy = dy / total
    const stride = DASH_LEN + DASH_GAP
    // 段数：至少 1 段；用 floor 保证每段不短于标准 DASH_LEN 的视觉密度
    const n = Math.max(1, Math.floor(total / stride) || 1)
    const pitch = total / n
    // 实线部分占 pitch 的比例（用标准 DASH_LEN/stride 推，保证观感一致）
    const duty = DASH_LEN / stride
    const segLen = pitch * duty
    for (let i = 0; i < n; i++) {
      const s = i * pitch
      const e = s + segLen
      ribbon.segment(
        ax + ux * s,
        ay + uy * s,
        ax + ux * e,
        ay + uy * e,
        halfWidth
      )
    }
  }

  /** 幽灵球圆环（细线圆），加到实线 ribbon 上 */
  private ring(cx: number, cy: number, radius: number, halfWidth: number) {
    let px = cx + radius
    let py = cy
    for (let i = 1; i <= RING_SEGMENTS; i++) {
      const a = (i / RING_SEGMENTS) * Math.PI * 2
      const nx = cx + Math.cos(a) * radius
      const ny = cy + Math.sin(a) * radius
      this.solid.segment(px, py, nx, ny, halfWidth)
      px = nx
      py = ny
    }
  }

  /**
   * 沿射线求第一处终止点，结果写入 this.trace（避免每帧分配对象）。
   *
   * 优先级：撞球 > 落袋 > 撞库 > 长度上限。
   * 落袋判定复用游戏本身的规则（球心进入袋口半径即落袋），
   * 因为袋口中心位于库边线之外，允许它「越过」库边截断，
   * 但要求越过的距离很小，避免贴库球误判成能吃袋。
   */
  private rayTrace(
    ox: number,
    oy: number,
    dx: number,
    dy: number,
    balls: Ball[],
    cueball: Ball,
    self: Ball | null,
    maxLen: number
  ) {
    const t = this.trace
    t.ball = null
    t.pocket = false
    t.pocketCenter = null

    // --- 撞球 ---
    let tBall = Infinity
    let hit: Ball | null = null
    const diameterSq = 4 * R * R
    for (const ball of balls) {
      if (ball === self || ball === cueball) continue
      if (!ball.onTable()) continue
      const rx = ball.pos.x - ox
      const ry = ball.pos.y - oy
      const along = rx * dx + ry * dy
      if (along <= 0) continue
      const perpSq = rx * rx + ry * ry - along * along
      if (perpSq >= diameterSq) continue
      const d = along - Math.sqrt(diameterSq - perpSq)
      if (d > 1e-6 && d < tBall) {
        tBall = d
        hit = ball
      }
    }

    // --- 撞库（球心可达范围 |x|<=tableX, |y|<=tableY） ---
    let tCushion = Infinity
    if (dx > 1e-9) tCushion = Math.min(tCushion, (TableGeometry.tableX - ox) / dx)
    else if (dx < -1e-9)
      tCushion = Math.min(tCushion, (-TableGeometry.tableX - ox) / dx)
    if (dy > 1e-9) tCushion = Math.min(tCushion, (TableGeometry.tableY - oy) / dy)
    else if (dy < -1e-9)
      tCushion = Math.min(tCushion, (-TableGeometry.tableY - oy) / dy)
    if (tCushion < 0) tCushion = 0

    // --- 落袋 ---
    // v2.1.19：按实际物理几何判定可达（与 table.ts 中袋袋口带 / 库段 / 袋角一致）。
    // 旧实现用「袋心圆 + 4R 容差」近似：球路在库边线交点已超出中袋口半宽
    // （会撞长库弹回）时，仍可能被误判成进中袋。现在中袋必须真正进入袋口带，
    // 角袋必须在不先撞库/袋角的前提下进入袋心圆。
    let tPocket = Infinity
    let pocketPos: Vector3 | null = null
    if (TableGeometry.hasPockets) {
      const halfX = TableGeometry.tableX * 0.5
      for (const p of PocketGeometry.pocketCenters) {
        const isMiddle = Math.abs(p.pos.x) < halfX
        if (isMiddle) {
          // 中袋：必须真正进入袋口带（|x|<middleKnuckleInset 且 |y| 过
          // tableY-0.5R，朝袋内分量足够）；否则会撞长库/袋唇弹回。
          const entry = middleMouthPotEntry(ox, oy, dx, dy, Math.sign(p.pos.y))
          if (entry && entry.t < tPocket) {
            tPocket = entry.t
            pocketPos = p.pos
          }
          continue
        }
        // 角袋（v2.1.20）：必须在不先撞库段、不先擦袋角的前提下进入袋心圆；
        // 旧实现只看「袋心圆 + 4R 容差」，射线擦到袋角弹回也误判为进袋。
        const entry = cornerPocketPotEntry(ox, oy, dx, dy, {
          pos: { x: p.pos.x, y: p.pos.y },
          radius: p.radius,
        })
        if (entry && entry.t < tPocket) {
          tPocket = entry.t
          pocketPos = p.pos
        }
      }
    }

    if (hit && tBall <= Math.min(tPocket, tCushion)) {
      t.ball = hit
      t.x = ox + dx * tBall
      t.y = oy + dy * tBall
      t.pocketCenter = null
      return
    }
    if (pocketPos && tPocket <= tBall) {
      t.pocket = true
      t.x = ox + dx * tPocket
      t.y = oy + dy * tPocket
      t.pocketCenter = pocketPos
      return
    }
    const limit = Math.min(tCushion, Math.max(maxLen, 0.05))
    t.x = ox + dx * limit
    t.y = oy + dy * limit
    t.pocketCenter = null
  }
}
