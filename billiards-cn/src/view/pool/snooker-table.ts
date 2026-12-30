import { R } from "../../model/physics/constants"
import { Color, Group, Matrix4, Mesh, MeshPhysicalMaterial } from "three"
import { BASE, loader, mergeByMaterial } from "./gltf-kit"

/* ══════════════════════════════════════════════════════════════════════
 * v1.22.0 · 真实 12 尺斯诺克球桌 snooker_table_12ft.glb
 *
 * 来自 cheesestudio / VRChat-Pool-table 仓库（MIT，作者 Sacchan-VRC /
 * NekoMabel），资源包已做 FBX→GLB、清夹带图案、四材质槽拆分。
 * 与中8 桌同为 Y-up 米制真尺寸，但：
 *   1. **不能再乘旧的 R/0.5 缩放** —— scale 必须是 1（模型已是米制）。
 *   2. 台呢顶面在局部 y = 0.8665（桌腿底 y = 0），绕 X +90° 后变成 z。
 *      要落到物理约定的 z = −R（球心 z=0、球底贴台呢），平移
 *      z −= (0.8665 + R)。
 *   3. 玩区 3.569×1.778m 已与 TableGeometry.configureForSnooker() 的物理
 *      边界逐毫米一致，故 scale=1，无需运行时量测缩放。
 *   4. 材质名固定为 Snooker12_Frame / Cloth / Cushion / Pocket，
 *      斯诺克桌固定深绿台呢 + 深胡桃木框，不套 13 款换肤。
 * ══════════════════════════════════════════════════════════════════════ */

export const SNOOKER = {
  FILE: "snooker_table_12ft.glb",
  CLOTH_TOP_Y: 0.8665, // 模型原始 Y-up 局部坐标：台呢顶面高度
}

export let snookerTablePromise: Promise<Group> | null = null

/** 把 GLB 自带的标准材质升级为物理材质（保留原有贴图/颜色/法线等全部属性） */
function toPhysical(mat: any): MeshPhysicalMaterial {
  if (!mat) return mat
  if (mat.isMeshPhysicalMaterial) return mat
  const pm = new MeshPhysicalMaterial()
  pm.copy(mat)
  pm.name = mat.name
  return pm
}

/**
 * 参考 ShootersPool 的台面质感标定：
 *   - 台呢 / 库边：有绒毛织物 → 加 sheen（掠射角绒面泛光），粗糙度不低于 0.68，
 *     去掉塑料高光；
 *   - 木框：上漆实木 → clearcoat 清漆 + 较低粗糙度，增强环境反射；
 *   - 袋口：哑光黑色。
 */
function tuneSnookerMaterial(mat: any): any {
  if (!mat) return mat
  const n = String(mat.name || "")
  const pm = toPhysical(mat)
  pm.transparent = false
  pm.depthWrite = true
  pm.envMapIntensity = 0.55
  pm.emissive?.setHex(0x000000)
  pm.emissiveIntensity = 1
  pm.emissiveMap = null

  if (/Cloth/i.test(n)) {
    pm.roughness = Math.max(pm.roughness ?? 0, 0.78)
    pm.metalness = 0
    pm.sheen = 0.34
    pm.sheenRoughness = 0.58
    pm.sheenColor = new Color(0xbfd8c2)
    pm.clearcoat = 0
    pm.envMapIntensity = 0.5
  } else if (/Cushion/i.test(n)) {
    pm.roughness = Math.max(pm.roughness ?? 0, 0.7)
    pm.metalness = 0
    pm.sheen = 0.22
    pm.sheenRoughness = 0.62
    pm.sheenColor = new Color(0xbfd8c2)
    pm.clearcoat = 0
    pm.envMapIntensity = 0.5
  } else if (/Frame/i.test(n)) {
    pm.roughness = Math.min(pm.roughness ?? 1, 0.42)
    pm.clearcoat = 0.85
    pm.clearcoatRoughness = 0.28
    pm.envMapIntensity = 0.9
  } else if (/Pocket/i.test(n)) {
    pm.roughness = Math.max(pm.roughness ?? 0, 0.9)
    pm.metalness = 0.05
    pm.clearcoat = 0
  }
  pm.needsUpdate = true
  return pm
}

/** 真实 12 尺斯诺克桌（米制 Y-up → 工程 Z-up，scale=1）。 */
export function loadSnookerTable(): Promise<Group> {
  if (snookerTablePromise) return snookerTablePromise
  snookerTablePromise = loader()
    .loadAsync(BASE + SNOOKER.FILE)
    .then((gltf) => {
      const src = gltf.scene
      // Y-up → Z-up（(x,y,z)→(x,−z,y)），台呢顶面 z=0.8665，桌腿底 z=0
      // 再沿 Z 平移 −(0.8665+R) 让台呢顶面落到物理 z=−R（球底贴台呢）。
      // mergeByMaterial 会把 matrixWorld 烘进几何，直接把变换放到根节点。
      const M = new Matrix4()
        .makeTranslation(0, 0, -(SNOOKER.CLOTH_TOP_Y + R))
        .multiply(new Matrix4().makeRotationX(Math.PI / 2))
      src.matrixAutoUpdate = false
      src.matrix.copy(M)
      src.updateMatrixWorld(true)

      const merged = mergeByMaterial(src)
      merged.name = "SnookerTable12ft"
      const oldMats = new Set<any>()
      merged.traverse((o) => {
        const m = o as Mesh
        if (!(m as any).isMesh) return
        const mats = Array.isArray(m.material) ? m.material : [m.material]
        const tuned = mats.map((mat: any) => {
          if (!mat) return mat
          if (!mat.isMeshPhysicalMaterial) oldMats.add(mat)
          return tuneSnookerMaterial(mat)
        })
        m.material = Array.isArray(m.material) ? tuned : tuned[0]
        m.castShadow = true
        m.receiveShadow = true
      })
      oldMats.forEach((mat) => mat.dispose?.())
      return merged
    })
    .catch((e) => {
      snookerTablePromise = null
      throw e
    })
  return snookerTablePromise
}
