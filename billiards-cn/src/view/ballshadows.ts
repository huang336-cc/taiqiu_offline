import {
  BufferGeometry,
  DynamicDrawUsage,
  InstancedMesh,
  Material,
  Matrix4,
  Vector3,
} from "three"

/**
 * 所有球的接触阴影合并为一次实例化绘制（合入上游 2026-12-13 `shadow mesh`）。
 *
 * 此前每颗球各自持有一个 Mesh 阴影：16 颗球 = 16 次 draw call，占满场
 * 绘制调用（约 50 次）的三成。实例化后全部阴影只用 1 次 draw call，
 * 槽位矩阵由每颗球的 BallMesh 在移动时写入，每帧由 Table 统一提交一次。
 *
 * 仍复用 BallMesh 的共享几何体 / 软边径向渐变材质，视觉与此前一致；
 * 隐藏的球把对应槽位缩放到 0（不渲染），不改变球的显隐逻辑。
 */
export class BallShadows {
  readonly mesh: InstancedMesh
  private readonly matrix = new Matrix4()
  private readonly zero = new Matrix4().makeScale(0, 0, 0)
  private readonly freeSlots: number[] = []
  private readonly total: number

  constructor(geometry: BufferGeometry, material: Material, count: number) {
    this.total = count
    this.mesh = new InstancedMesh(geometry, material, count)
    // 整桌共用一个包围球，逐实例视锥裁剪反而更贵
    this.mesh.frustumCulled = false
    this.mesh.name = "ballShadows"
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    for (let i = 0; i < count; i++) {
      this.mesh.setMatrixAt(i, this.zero)
      this.freeSlots.push(i)
    }
    this.mesh.instanceMatrix.needsUpdate = true
  }

  /** 申请一个槽位；容量用尽返回 -1（调用方回退到单球阴影 Mesh）。 */
  allocate(): number {
    return this.freeSlots.pop() ?? -1
  }

  /** 归还槽位并隐藏对应实例（自由训练删球 / 换局重建时调用）。 */
  release(slot: number): void {
    if (slot < 0 || slot >= this.total) return
    this.mesh.setMatrixAt(slot, this.zero)
    if (!this.freeSlots.includes(slot)) this.freeSlots.push(slot)
    this.mesh.instanceMatrix.needsUpdate = true
  }

  setSlot(slot: number, pos: Vector3): void {
    if (slot < 0 || slot >= this.total) return
    this.mesh.setMatrixAt(
      slot,
      this.matrix.makeTranslation(pos.x, pos.y, pos.z)
    )
    // v2.11.3：回放模式走 replayFrameDriver 旁路，不经过 Table.updateBallMesh，
    // 以前只在 commit() 里置 needsUpdate，导致回放里隐藏/移动后的槽位没有
    // 上传，GPU 仍显示进入回放前（开球前球堆）的旧阴影。这里写入即标脏。
    this.mesh.instanceMatrix.needsUpdate = true
  }

  hideSlot(slot: number): void {
    if (slot < 0 || slot >= this.total) return
    this.mesh.setMatrixAt(slot, this.zero)
    this.mesh.instanceMatrix.needsUpdate = true
  }

  /** 每帧在所有球更新完位置后提交一次矩阵缓冲。 */
  commit(): void {
    this.mesh.instanceMatrix.needsUpdate = true
  }
}
