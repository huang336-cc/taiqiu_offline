import { BufferAttribute, Color, Group, Mesh } from "three"
import {
  BASE,
  loader,
  mergeByMaterial,
  mergeSolidToVertexColors,
} from "./gltf-kit"

export let roomPromise: Promise<Group> | null = null

/**
 * 房间与家具（不含桌）。
 *
 * ⚠️ 224 个 primitive / 143 种材质：按材质合并后 draw call ≈ 材质数。
 * 这是静态场景，合并已把顶点数降到最低；若低端机吃紧，后续可在
 * 「同材质但小件很多」的分组（书脊 / 植物）上再做一级实例化。
 */
export function loadPoolRoom(): Promise<Group> {
  if (roomPromise) return roomPromise
  roomPromise = loader()
    .loadAsync(BASE + "pool_room.glb")
    .then((gltf) => {
      const src = gltf.scene
      src.scale.setScalar(1)
      /**
       * 顶棚与吊灯必须单独成组并命名为 CeilingGroup。
       *
       * view.ts 每帧按相机高度开关该组：俯视相机在层高（2.63）之上，
       * 不藏起来的话 —— 顶棚会把整个房间看穿，**吊灯会正对镜头糊成一团
       * 白光**（实机首测就是满屏白斑，三头吊灯的灯罩正好在球桌正上方）。
       *
       * 分类依据是**节点名**（Pendant_Shade / Pendant_Bulb…）与材质名
       * （ceiling）：这两类都挂在天上，俯视一律不该出现。
       */
      const isOverhead = (m: Mesh) => {
        const mats = Array.isArray(m.material) ? m.material : [m.material]
        const matHit = mats.some((mm: any) =>
          /ceiling|pendant_/i.test(mm?.name || "")
        )
        return /^Pendant/i.test(m.name || "") || matHit
      }
      /**
       * 纯色件单独走「顶点色批处理」：先按材质分组，再把**没有贴图**的
       * 那些组的几何烘上颜色、合成一个网格。
       */
      const hasAnyMap = (mat: any) =>
        !!(
          mat &&
          (mat.map || mat.normalMap || mat.roughnessMap || mat.metalnessMap)
        )
      const solidGeos: any[] = []
      src.updateMatrixWorld(true)
      src.traverse((o) => {
        const m = o as Mesh
        if (!(m as any).isMesh || isOverhead(m)) return
        const mat = Array.isArray(m.material) ? m.material[0] : m.material
        if (!mat || hasAnyMap(mat)) return
        const g = m.geometry.clone()
        for (const attr of Object.keys(g.attributes)) {
          if (attr !== "position" && attr !== "normal" && attr !== "uv") {
            g.deleteAttribute(attr)
          }
        }
        if (!g.attributes.normal) g.computeVertexNormals()
        if (!g.attributes.uv) {
          const n = g.attributes.position.count
          g.setAttribute("uv", new BufferAttribute(new Float32Array(n * 2), 2))
        }
        const n = g.attributes.position.count
        const col = new Float32Array(n * 3)
        const c = (mat as any).color ?? new Color(0xffffff)
        for (let i = 0; i < n; i++) {
          col[i * 3] = c.r
          col[i * 3 + 1] = c.g
          col[i * 3 + 2] = c.b
        }
        g.setAttribute("color", new BufferAttribute(col, 3))
        g.applyMatrix4(m.matrixWorld)
        solidGeos.push(g)
      })

      const isSolid = (m: Mesh) => {
        const mat = Array.isArray(m.material) ? m.material[0] : m.material
        return !!mat && !hasAnyMap(mat)
      }
      const room = mergeByMaterial(src, (m) => !isOverhead(m) && !isSolid(m))
      room.name = "PoolRoom"
      const solid = mergeSolidToVertexColors(solidGeos)
      if (solid) room.add(solid)
      const overhead = mergeByMaterial(src, isOverhead)
      const ceilGroup = new Group()
      ceilGroup.name = "CeilingGroup"
      while (overhead.children.length) ceilGroup.add(overhead.children[0])
      room.add(ceilGroup)
      return room
    })
    .catch((e) => {
      roomPromise = null
      throw e
    })
  return roomPromise
}
