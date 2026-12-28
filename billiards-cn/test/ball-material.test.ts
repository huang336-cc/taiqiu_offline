import { Color } from "three"
import { createPoolBallMaterial } from "../src/view/pool/ball"

/** v2.11.0：球材质按酚醛树脂标定，避免回退成糊高光的塑料珠。 */
describe("台球 PBR 材质（v2.11.0）", () => {
  test("母球与花色球均启用清漆、IOR 1.55 与足够的环境反射", () => {
    for (const label of [0, 1, 8, 15]) {
      const m = createPoolBallMaterial(label, new Color(0xcccccc)) as any
      expect(m.ior).toBeCloseTo(1.55, 2)
      expect(m.clearcoat).toBe(1)
      expect(m.clearcoatRoughness).toBeLessThanOrEqual(0.03)
      expect(m.roughness).toBeLessThanOrEqual(0.04)
      expect(m.envMapIntensity).toBeGreaterThanOrEqual(1.7)
      expect(m.specularIntensity).toBe(1)
    }
  })

  test("母球保持纯白、不带球号贴图", () => {
    const cue = createPoolBallMaterial(0, new Color(0xffffff)) as any
    expect(cue.map).toBeNull()
    expect(cue.color.getHex()).not.toBe(0xffffff)
  })
})
