import {
  BoxGeometry,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  Vector3,
} from "three"
import { BallShadows } from "../src/view/ballshadows"
import { BallMesh } from "../src/view/ballmesh"
import { R } from "../src/model/physics/constants"

function makeShadows(count = 4) {
  return new BallShadows(
    new BoxGeometry(1, 1, 1),
    new MeshBasicMaterial(),
    count
  )
}

function matrixAt(mesh: InstancedMesh, slot: number): Matrix4 {
  const m = new Matrix4()
  mesh.getMatrixAt(slot, m)
  return m
}

describe("BallShadows（实例化接触阴影）", () => {
  it("所有槽位初始隐藏，且 allocate 依次分配", () => {
    const bs = makeShadows(3)
    const a = bs.allocate()
    const b = bs.allocate()
    const c = bs.allocate()
    expect(a).toBe(2)
    expect(b).toBe(1)
    expect(c).toBe(0)
    expect(bs.allocate()).toBe(-1)
  })

  it("setSlot 写入平移矩阵，hideSlot 缩放归零", () => {
    const bs = makeShadows(2)
    const slot = bs.allocate()
    bs.setSlot(slot, new Vector3(1, 2, 3))
    const m = matrixAt(bs.mesh, slot)
    expect(m.elements[12]).toBeCloseTo(1)
    expect(m.elements[13]).toBeCloseTo(2)
    expect(m.elements[14]).toBeCloseTo(3)
    expect(m.elements[0]).toBeCloseTo(1)

    bs.hideSlot(slot)
    const hidden = matrixAt(bs.mesh, slot)
    expect(hidden.elements[0]).toBeCloseTo(0)
    expect(hidden.elements[11]).toBe(0)
  })

  it("setSlot / hideSlot 直接标脏实例缓冲（回放旁路不经过 commit 也能上传）", () => {
    const bs = makeShadows(2)
    const slot = bs.allocate()
    const v0 = bs.mesh.instanceMatrix.version
    bs.setSlot(slot, new Vector3(1, 0, 0))
    expect(bs.mesh.instanceMatrix.version).toBeGreaterThan(v0)
    const v1 = bs.mesh.instanceMatrix.version
    bs.hideSlot(slot)
    expect(bs.mesh.instanceMatrix.version).toBeGreaterThan(v1)
  })

  it("release 后槽位可复用，且旧矩阵清零", () => {
    const bs = makeShadows(1)
    const first = bs.allocate()
    bs.setSlot(first, new Vector3(0.5, 0, 0))
    bs.release(first)
    const released = matrixAt(bs.mesh, first)
    expect(released.elements[0]).toBeCloseTo(0)
    expect(bs.allocate()).toBe(first)
    // 重复 release 不应把槽位重复放进空闲表
    bs.release(first)
    bs.release(first)
    expect(bs.allocate()).toBe(first)
    expect(bs.allocate()).toBe(-1)
  })
})


/** v2.11.4：球影从各向同性圆盘改为朝背光侧拖尾的方向性软投影贴片。 */
describe("台呢球影贴片（v2.11.4）", () => {
  it("贴片沿背光方向拉长，受光侧收紧，四边无硬切", () => {
    const g = BallMesh.shadowGeometry()
    expect(g.type).toBe("PlaneGeometry")
    const pos = g.attributes.position
    // 与 indoorDir 一致：光子 +x/-y 来，影子朝 -x/+y 拖
    const len = Math.hypot(0.75, 0.85)
    const dx = -0.75 / len
    const dy = 0.85 / len
    let minProj = Infinity
    let maxProj = -Infinity
    let minZ = Infinity
    let maxZ = -Infinity
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i)
      const y = pos.getY(i)
      const z = pos.getZ(i)
      const proj = x * dx + y * dy
      minProj = Math.min(minProj, proj)
      maxProj = Math.max(maxProj, proj)
      minZ = Math.min(minZ, z)
      maxZ = Math.max(maxZ, z)
    }
    // 受光侧 1.1R / 背光拖尾侧 1.9R
    expect(minProj).toBeCloseTo(-1.1 * R, 4)
    expect(maxProj).toBeCloseTo(1.9 * R, 4)
    // 贴片贴在台呢表面（略高于台呢 0.015R），不随球心高度漂浮
    expect(maxZ).toBeCloseTo(-0.985 * R, 4)
    expect(minZ).toBeCloseTo(-0.985 * R, 4)
  })
})
