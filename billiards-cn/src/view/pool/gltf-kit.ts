import { BufferAttribute, Group, Mesh, MeshPhysicalMaterial } from "three"
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js"
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js"
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js"

export const BASE = "models/pool/"

/**
 * v2.4.6：把量化属性（KHR_mesh_quantization 解出的 Int16/Uint16 normalized）
 * 统一成 Float32 非归一化。
 *
 * 为什么必须做：压缩后的模型经 MeshoptDecoder 解码，position/normal/uv 可能
 * 是归一化整型（如按材质合并时不同 mesh 混有 Float32 → mergeAttributes 报
 * "BufferAttribute.array must be of consistent array types" 导致整组合并失败，
 * 回退成逐件 draw call）。统一转 Float32 后 mergeGeometries 与后续逐顶点
 * 颜色写入都拿到同一数组类型。getX/getY/getZ 已按 normalized 规则还原数值。
 */
export function toFloat32Attribute(attr: BufferAttribute): BufferAttribute {
  if (attr.array instanceof Float32Array && !attr.normalized) return attr
  const n = attr.itemSize
  const count = attr.count
  const out = new Float32Array(count * n)
  for (let i = 0; i < count; i++) {
    out[i * n] = attr.getX(i)
    if (n > 1) out[i * n + 1] = attr.getY(i)
    if (n > 2) out[i * n + 2] = attr.getZ(i)
    if (n > 3) out[i * n + 3] = attr.getW(i)
  }
  return new BufferAttribute(out, n)
}

export function normalizeGeometryAttributes(scene: any): void {
  scene?.traverse?.((o: any) => {
    if (!o.isMesh || !o.geometry?.attributes) return
    const g = o.geometry
    for (const name of ["position", "normal", "uv"]) {
      const a = g.attributes[name]
      if (!a) continue
      if (a instanceof BufferAttribute || typeof a.getX === "function") {
        const f = toFloat32Attribute(a as BufferAttribute)
        if (f !== a) g.setAttribute(name, f)
      }
    }
  })
}

export function loader(): GLTFLoader {
  const l = new GLTFLoader()
  // v2.4.6：pool/*.glb 已用 gltf-transform meshopt 压缩（几何 25.6MB → 11.8MB）。
  // EXT_meshopt_compression 必须挂解码器；GLTFLoader 内部会等待 ready 再解析。
  l.setMeshoptDecoder(MeshoptDecoder)
  const loadAsync = l.loadAsync.bind(l)
  l.loadAsync = ((url: string, onProgress?: any) =>
    loadAsync(url, onProgress).then((gltf: any) => {
      normalizeGeometryAttributes(gltf.scene)
      return gltf
    })) as any
  return l
}

/**
 * 把一棵 GLTF 树里**同材质**的网格合并成一个 Mesh。
 *
 * - 逐网格 clone 几何并烘入 world 矩阵（保证位置/旋转/缩放不丢）；
 * - 只保留 position / normal / uv —— 合并要求属性集合一致，
 *   多余属性（tangent 等）会让 mergeGeometries 返回 null；
 * - 合并后 Mesh 名称取材质名，方便后续按名字找（cloth / wood …）。
 */
export function mergeByMaterial(
  root: Group,
  filter?: (m: Mesh) => boolean
): Group {
  root.updateMatrixWorld(true)
  const buckets = new Map<
    string,
    { material: any; geos: any[]; name: string }
  >()
  const singles: Mesh[] = []

  root.traverse((o) => {
    const m = o as Mesh
    if (!(m as any).isMesh) return
    if (filter && !filter(m)) return
    if (Array.isArray(m.material) && m.material.length > 1) {
      // 多材质网格（GLTF primitive 分组）不参与合并，原样保留
      singles.push(m)
      return
    }
    const mat = Array.isArray(m.material) ? m.material[0] : m.material
    if (!mat) return
    const key = mat.uuid
    let b = buckets.get(key)
    if (!b) {
      b = { material: mat, geos: [], name: String(mat.name || "mesh") }
      buckets.set(key, b)
    }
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
    g.applyMatrix4(m.matrixWorld)
    b.geos.push(g)
  })

  const out = new Group()
  out.name = root.name || "PoolModel"
  for (const b of buckets.values()) {
    const merged =
      b.geos.length === 1 ? b.geos[0] : mergeGeometries(b.geos, false)
    if (!merged) {
      // 合并失败（属性不一致）→ 退回逐个挂载，宁可多 draw call 也不丢件
      b.geos.forEach((g, i) => {
        const m = new Mesh(g, b.material)
        m.name = b.name + "_" + i
        out.add(m)
      })
      continue
    }
    if (b.geos.length > 1) b.geos.forEach((g) => g.dispose())
    const mesh = new Mesh(merged, b.material)
    mesh.name = b.name
    mesh.castShadow = true
    mesh.receiveShadow = true
    out.add(mesh)
  }
  /**
   * v1.8.0：多材质网格也必须把世界矩阵烘进几何再挂到新 Group。
   *
   * 原先这里直接 `out.add(m)` —— 新 Group 没有原父节点的变换，遇到
   * 「整桌挂在一层带旋转/缩放的 holder 下」的写实中8桌（Y-up→Z-up 校准
   * 就挂在外层），这些件会留在原始坐标系里飞出去。与单材质分支保持
   * 同一套属性归一化 + 烘矩阵流程。
   */
  for (const m of singles) {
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
    g.applyMatrix4(m.matrixWorld)
    const nm = new Mesh(g, m.material)
    nm.name = m.name || "multi_material"
    nm.castShadow = true
    nm.receiveShadow = true
    out.add(nm)
  }
  return out
}

/**
 * v1.7.0：把「无贴图的纯色网格」烘成顶点色并合并成**一个** draw call。
 *
 * 房间有 143 种材质，其中绝大多数是书脊、花盆、把手这类纯色小件 ——
 * 按材质合并只能到「材质数」个 draw call（实测房间 + 球桌 + 球共 256），
 * 移动端偏高。纯色件不需要各自独立的材质：把 `material.color` 写进
 * 顶点色、统一用一个 vertexColors 的 Standard 材质，一百多个 draw call
 * 塌缩成 1 个。
 *
 * 只处理**完全没有贴图**的件（map / normalMap / roughnessMap 任一存在
 * 就跳过），保证贴图件（地板、墙面、地毯、窗景、皮革）不受影响。
 */
export function mergeSolidToVertexColors(geos: any[]): Mesh | null {
  if (!geos.length) return null
  for (const g of geos) {
    if (!g.attributes.color) {
      const n = g.attributes.position.count
      g.setAttribute("color", new BufferAttribute(new Float32Array(n * 3), 3))
    }
  }
  const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false)
  if (!merged) return null
  if (geos.length > 1) geos.forEach((g) => g.dispose())
  const mat = new MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.02,
  })
  mat.name = "solid_batch"
  const mesh = new Mesh(merged, mat)
  mesh.name = "solid_batch"
  mesh.castShadow = true
  mesh.receiveShadow = true
  return mesh
}
