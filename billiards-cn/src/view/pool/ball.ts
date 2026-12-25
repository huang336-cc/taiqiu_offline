import { textureAnisotropy } from "../../utils/webgl"
import {
  Color,
  MeshPhysicalMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
  TextureLoader,
} from "three"
import { BASE } from "./gltf-kit"

export const ballTexCache = new Map<number, Texture>()

/** 球号贴图（0 = 母球，1..15 彩色球）。 */
export function getBallTexture(label: number): Texture {
  const key = Math.max(0, Math.min(15, label))
  const hit = ballTexCache.get(key)
  if (hit) return hit
  const tex = new TextureLoader().load(
    `${BASE}textures/ball_${String(key).padStart(2, "0")}.png`
  )
  tex.colorSpace = SRGBColorSpace
  tex.wrapS = RepeatWrapping
  tex.wrapT = RepeatWrapping
  tex.anisotropy = textureAnisotropy()
  tex.needsUpdate = true
  ballTexCache.set(key, tex)
  return tex
}

/** 新球材质：号码贴图 + 清漆。母球（label 0）保持纯白，不用带红点贴图。 */
export function createPoolBallMaterial(label: number, fallback: Color) {
  if (label === 0) {
    return new MeshPhysicalMaterial({
      color: 0xf7f6f2,
      roughness: 0.06,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.03,
      reflectivity: 0.3,
      envMapIntensity: 1.7,
    })
  }
  const m = new MeshPhysicalMaterial({
    map: getBallTexture(label),
    // 贴图自带颜色；基色留白避免二次乘暗
    color: 0xffffff,
    roughness: 0.05,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
    reflectivity: 0.3,
    envMapIntensity: 1.7,
  })
  m.userData.fallbackColor = fallback.getHex()
  return m
}
