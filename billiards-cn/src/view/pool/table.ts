import { R } from "../../model/physics/constants"
import { getTableSkin, Settings } from "../../utils/settings"
import { getClothNormalTexture } from "../tableskinfactory"
import { Color, Group, Mesh, Object3D, RepeatWrapping } from "three"
import { BASE, loader, mergeByMaterial } from "./gltf-kit"

export let tablePromise: Promise<Group> | null = null

export let cuePromise: Promise<Group> | null = null

/** 台球桌（米制，缩放 1）。首次调用后缓存 Promise，重复调用复用同一份。 */
export function loadPoolTable(): Promise<Group> {
  if (tablePromise) return tablePromise
  tablePromise = loader()
    .loadAsync(BASE + "pool_table.glb")
    .then((gltf) => {
      const src = gltf.scene
      src.scale.setScalar(1) // ← 米制，不要乘 R/0.5
      const merged = mergeByMaterial(src)
      merged.name = "PoolTable"
      /**
       * ⚠️ 整桌下移一个球半径（−R = −32.75 mm）。
       *
       * 本工程的视觉约定是「**球心**在 z=0、台呢顶面在 z=−R」——
       * 实测旧 p8 桌的 cloth 顶面就是 −0.0328，球心 0 正好坐在台呢上；
       * 球杆抬杆高度（R*0.12）、白球落点锥、球的自转轴也都以球心 0 为基准。
       * 新资源包按「台呢顶面 = 0」建模（作者自己的文档也这么写），直接挂上去
       * 球会被切掉下半（实机首屏就是一颗白色半球）。整桌下移 R 后两套约定
       * 对齐，球/球杆/阴影一行都不用改。
       * 代价：桌腿下端会没入地面 32.75 mm（地面 z=−0.80，不透明，不可见）。
       */
      merged.position.z = -R
      applyPoolTableSkin(merged, Settings.get().tableSkin)
      return merged
    })
    .catch((e) => {
      tablePromise = null
      throw e
    })
  return tablePromise
}

/**
 * 按当前皮肤给新桌体上色。
 *
 * 只写四个「参数化」材质：cloth / cushion / wood / diamond。
 * pocket / leg / brass / black_rubber 在资源里已是烘焙色，保持不动；
 * 发光皮肤（obsidian / neon / lava …）把 emissive 交给 brass 与 diamond，
 * 让桌沿有一条与皮肤同色的光带 —— 与工程原有 frameGlow 语义一致。
 */
export function applyPoolTableSkin(root: Object3D, tableSkinId: string): void {
  const ts = getTableSkin(tableSkinId)
  const glow = ts.edgeGlow || ts.frameGlow || 0
  root.traverse((o) => {
    const m = o as Mesh
    if (!(m as any).isMesh) return
    const mats = Array.isArray(m.material) ? m.material : [m.material]
    for (const mat of mats as any[]) {
      if (!mat) continue
      const n = String(mat.name || "").toLowerCase()
      // 中性明度贴图 × 皮肤色 会整体偏暗一档；补 1.55 的亮度增益，
      // 让台呢/木框在 ACES 下回到与旧模型接近的观感（实测定标）。
      const tint = (hex: number, gain = 1.55) => {
        if (mat.color) {
          mat.color.setHex(hex)
          if (mat.map) mat.color.multiplyScalar(gain)
        }
      }
      if (n === "cloth") {
        // 资源包的台呢贴图实测是「近纯白的中性图」（1024² 全图亮度 0.97±0.02），
        // 乘色后必然是一块平色 —— 织物感必须由法线提供。这里挂工程既有的
        // 无缝绒面法线（周期噪声 + Sobel），按台面尺度给 repeat 24×12，
        // 颗粒约 1~2mm，俯视/瞄准都看得到细密起伏。
        tint(ts.clothColor, 0.46)
        const cn = getClothNormalTexture(tableSkinId)
        if (cn) {
          const nm = cn.clone()
          nm.needsUpdate = true
          nm.wrapS = nm.wrapT = RepeatWrapping
          nm.repeat.set(24, 12)
          mat.normalMap = nm
          if (mat.normalScale) mat.normalScale.set(0.22, 0.22)
        }
        mat.envMapIntensity = 0.18
        if ("sheen" in mat) {
          mat.sheen = 0.3
          mat.sheenRoughness = 0.55
          mat.sheenColor = new Color(ts.clothColor).lerp(
            new Color(0xffffff),
            0.18
          )
        }
      } else if (n === "cushion") {
        tint(ts.cushionColor, 1.35)
        mat.envMapIntensity = 0.45
        if ("emissive" in mat) {
          mat.emissive.setHex(glow || 0x000000)
          mat.emissiveIntensity = glow ? 0.25 : 0
        }
      } else if (n === "wood") {
        tint(ts.frameColor, 1.35)
        mat.envMapIntensity = 0.7
        if ("emissive" in mat) {
          mat.emissive.setHex(ts.frameGlow || 0x000000)
          mat.emissiveIntensity = ts.frameGlow ? 0.9 : 0
        }
      } else if (n === "diamond") {
        if (mat.color) mat.color.setHex(ts.diamondColor ?? 0xc9a86a)
        if ("metalness" in mat) mat.metalness = 0.55
        if ("roughness" in mat) mat.roughness = 0.42
        mat.envMapIntensity = 0.8
        if ("emissive" in mat) {
          const dg = ts.diamondGlow ?? 0
          mat.emissive.setHex(dg ? (ts.diamondColor ?? 0xc9a86a) : 0x000000)
          mat.emissiveIntensity = dg
        }
      } else if (n === "brass" && glow) {
        if ("emissive" in mat) {
          mat.emissive.setHex(glow)
          mat.emissiveIntensity = 1.8
        }
      }
      mat.needsUpdate = true
    }
  })
}

/** 球杆（1.455m，杆尾在原点、+X 朝杆头）。 */
export function loadPoolCue(): Promise<Group> {
  if (cuePromise) return cuePromise
  cuePromise = loader()
    .loadAsync(BASE + "pool_cue.glb")
    .then((gltf) => {
      const g = gltf.scene
      g.scale.setScalar(1)
      g.traverse((o) => {
        const m = o as Mesh
        if (!(m as any).isMesh) return
        m.castShadow = true
        m.receiveShadow = true
      })
      return g
    })
    .catch((e) => {
      cuePromise = null
      throw e
    })
  return cuePromise
}
