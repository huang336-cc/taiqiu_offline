import { R } from "../../model/physics/constants"
import { Group, Matrix4, Mesh } from "three"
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
      merged.traverse((o) => {
        const m = o as Mesh
        if (!(m as any).isMesh) return
        const mats = Array.isArray(m.material) ? m.material : [m.material]
        for (const mat of mats as any[]) {
          if (!mat) continue
          const n = String(mat.name || "")
          // 原 FBX 可能把不透明台呢误标成 BLEND，兜底修正避免桌腿透到台面
          mat.transparent = false
          mat.depthWrite = true
          mat.envMapIntensity = 0.55
          if (n === "Snooker12_Cloth" && "roughness" in mat) {
            mat.roughness = Math.max(mat.roughness ?? 0, 0.62)
          }
          // FBX 残留自发光把台呢洗亮，统一关掉
          if (mat.emissive) mat.emissive.setHex(0x000000)
          mat.emissiveIntensity = 1
          mat.emissiveMap = null
          mat.needsUpdate = true
        }
        m.castShadow = true
        m.receiveShadow = true
      })
      return merged
    })
    .catch((e) => {
      snookerTablePromise = null
      throw e
    })
  return snookerTablePromise
}
