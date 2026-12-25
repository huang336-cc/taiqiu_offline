import { Camera } from "../src/view/camera"
import { AimEvent } from "../src/events/aimevent"
import { R } from "../src/model/physics/constants"

/** v2.9.1：相机钻进球杆、杆尾撑满画面（用户录屏）的避让回归。 */
describe("相机与球杆重合避让（v2.9.1）", () => {
  const TILT = 0.17
  const L = 1.41

  test("相机落在杆身范围内且高度过低时抬到安全高度", () => {
    const cam = new Camera(16 / 9)
    const aim = new AimEvent()
    aim.angle = 0
    aim.pos.set(-0.7, 0, 0)
    const s = L * 0.95
    cam.camera.position.set(aim.pos.x - s, 0, 0.24)
    const cueZ = (s + R) * Math.sin(TILT) + R * 0.12
    expect(cam.avoidCueOverlap(aim, L, TILT)).toBe(true)
    expect(cam.camera.position.z).toBeGreaterThanOrEqual(cueZ + 4.2 * R - 1e-6)
    expect(cam.camera.position.z).toBeGreaterThan(0.24)
  })

  test("默认瞄准机位无需调整", () => {
    const cam = new Camera(16 / 9)
    const aim = new AimEvent()
    aim.angle = 0
    aim.pos.set(-0.7, 0, 0)
    const z = R * 13
    cam.camera.position.set(aim.pos.x - R * 37, 0, z)
    expect(cam.avoidCueOverlap(aim, L, TILT)).toBe(false)
    expect(cam.camera.position.z).toBe(z)
  })

  test("相机在杆轴侧向远处不受影响", () => {
    const cam = new Camera(16 / 9)
    const aim = new AimEvent()
    aim.angle = 0
    aim.pos.set(-0.7, 0, 0)
    cam.camera.position.set(aim.pos.x - L * 0.8, R * 5, 0.22)
    expect(cam.avoidCueOverlap(aim, L, TILT)).toBe(false)
    expect(cam.camera.position.z).toBe(0.22)
  })
})
