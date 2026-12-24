/** 库边贴图：绒面橡胶颗粒（中性明度、wrap-safe）。 */

import { getTableSkin } from "../../utils/settings"
import { textureAnisotropy } from "../../utils/webgl"
import { CanvasTexture, RepeatWrapping, SRGBColorSpace, Texture } from "three"
import { hash2d } from "./kit"

/**
 * 【v1.4.5 P5】库边贴图（绒面橡胶颗粒）。
 *
 * 为什么要单独一张：库边（CushionBlue）此前只有纯色 + 粗糙度/金属度分级
 * （v1.4.4），光影上正确，但表面是「一块均匀的色块」—— 真实库边橡胶上有
 * 细密的绒毛颗粒，掠射光下会呈现细微的明暗闪烁。而且 GLTF 的库边 mesh
 * 连 TEXCOORD_0 都没有（见 assets.fixCushionUVs），此前挂任何贴图都恒采样
 * (0,0)，从未真正显示过。
 *
 * 设计约束：
 *  · **中性明度**（灰白底 + 明暗颗粒），色相全部交给 mat.color(cushionColor)
 *    —— 贴图若自带主题色再与 color 相乘会「色彩平方」，越乘越脏；
 *  · **上下均匀、无分带**：UV 是三平面米制投影（u 周期 0.75m、v 周期
 *    0.05m），顶面窄条与侧面全程采样的是贴图的不同小条 —— 只有上下
 *    均匀，两个面才不会出现明暗断层；
 *  · 颗粒沿 u 拉长（绒毛顺长度方向），用整数格点哈希做伪随机 ——
 *    v1.3.87 的教训：任何「规则函数」都会变成可见的周期 = 假。
 */
export const CW = 1024

export const CH = 64

export const cushionCache = new Map<string, Texture>()

/** 库边贴图专用的 wrap-safe 绘制（画布是 1024×64，与台呢的 W/H=512 不同） */
export function wrapCushion(
  ctx: CanvasRenderingContext2D,
  draw: () => void
): void {
  for (const ox of [-CW, 0, CW]) {
    for (const oy of [-CH, 0, CH]) {
      ctx.save()
      ctx.translate(ox, oy)
      draw()
      ctx.restore()
    }
  }
}

export function getCushionTexture(tableSkinId: string): Texture | null {
  if (cushionCache.has(tableSkinId)) return cushionCache.get(tableSkinId)!
  const def = getTableSkin(tableSkinId)
  // 发光主题的库边更「光洁」（亮颗粒更明显、暗颗粒收敛），呼应整体质感分级
  const glow = def.frameGlow || def.edgeGlow

  const cv = document.createElement("canvas")
  cv.width = CW
  cv.height = CH
  const ctx = cv.getContext("2d")!

  // 底色：接近白的浅灰（明度纹理，色相交给材质色相乘）
  ctx.fillStyle = "#f2f2f2"
  ctx.fillRect(0, 0, CW, CH)

  // 绒毛颗粒：沿 u 拉长的细颗粒（约 1~2px 高 × 3~7px 长），明暗成对 ——
  // 只画暗点在浅底上是「脏点」，明暗相间才是绒面纤维的反光。
  const N = 2600
  for (let i = 0; i < N; i++) {
    const x = hash2d(i, 1, 71) * CW
    const y = hash2d(i, 2, 73) * CH
    const len = 2.5 + hash2d(i, 3, 79) * 5
    const hgt = 0.8 + hash2d(i, 4, 83) * 1.4
    const bright = hash2d(i, 5, 89) > 0.5
    const a0 = 0.03 + hash2d(i, 6, 97) * 0.06
    const a = bright ? a0 * (glow ? 1.4 : 1) : a0 * (glow ? 0.5 : 0.8)
    ctx.fillStyle = bright
      ? "rgba(255,255,255," + a.toFixed(3) + ")"
      : "rgba(60,60,64," + a.toFixed(3) + ")"
    wrapCushion(ctx, () => {
      ctx.fillRect(x, y, len, hgt)
    })
  }

  // 大颗粒暗斑：少量、更淡的柔边暗斑，打破「均匀噪点」的塑料感
  for (let i = 0; i < 90; i++) {
    const x = hash2d(i, 11, 101) * CW
    const y = hash2d(i, 12, 103) * CH
    const r = 1.5 + hash2d(i, 13, 107) * 3.5
    const a = (0.02 + hash2d(i, 14, 109) * 0.03) * (glow ? 0.6 : 1)
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, "rgba(70,70,76," + a.toFixed(3) + ")")
    g.addColorStop(1, "rgba(70,70,76,0)")
    ctx.fillStyle = g
    wrapCushion(ctx, () => {
      ctx.fillRect(x - r, y - r, r * 2, r * 2)
    })
  }

  const tex = new CanvasTexture(cv)
  tex.wrapS = tex.wrapT = RepeatWrapping
  tex.colorSpace = SRGBColorSpace
  tex.anisotropy = textureAnisotropy()
  tex.needsUpdate = true
  cushionCache.set(tableSkinId, tex)
  return tex
}
