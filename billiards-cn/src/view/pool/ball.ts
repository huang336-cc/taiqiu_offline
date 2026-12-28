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

/**
 * v2.11.0：按真实酚醛树脂台球标定 PBR 参数。
 *
 * 旧值 roughness=0.05 / clearcoatRoughness=0.03 / envMapIntensity=1.7
 * 会让球面高光发糊、底部缺少台呢反射，近看仍偏「塑料珠」。
 * 现在补上 ior=1.55（酚醛树脂折射率）与 specularIntensity=1.0，
 * 清漆更锐利、底色更光亮，并把环境反射抬到 2.0，让三头吊灯与台呢
 * 在球面上形成清晰的高光和底部绿色反光。
 */
const BALL_PHYSICAL = {
  roughness: 0.035,
  metalness: 0,
  ior: 1.55,
  specularIntensity: 1.0,
  clearcoat: 1,
  clearcoatRoughness: 0.024,
  envMapIntensity: 1.8,
} as const

/** 新球材质：号码贴图 + 清漆。母球（label 0）保持纯白，不用带红点贴图。 */
export function createPoolBallMaterial(label: number, fallback: Color) {
  if (label === 0) {
    return new MeshPhysicalMaterial({
      ...BALL_PHYSICAL,
      color: 0xfaf9f5,
    })
  }
  const m = new MeshPhysicalMaterial({
    ...BALL_PHYSICAL,
    map: getBallTexture(label),
    // 贴图自带颜色；基色留白避免二次乘暗
    color: 0xffffff,
  })
  m.userData.fallbackColor = fallback.getHex()
  return m
}
