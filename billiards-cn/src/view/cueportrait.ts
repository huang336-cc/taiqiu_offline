import {
  AmbientLight,
  Box3,
  Color,
  DirectionalLight,
  Mesh,
  Object3D,
  OrthographicCamera,
  Scene,
  SRGBColorSpace,
  Texture,
  Vector3,
  WebGLRenderTarget,
  WebGLRenderer,
} from "three"
import { getSkin } from "../utils/settings"

/**
 * v2.18.3：把局内真实球杆模型（pool_cue.glb，经典原木 natural + classic 皮肤）
 * 离屏渲染成一张竖长透明 PNG，供沉浸模式右侧力度条做「滑窗」底图。
 *
 * 为什么这样做：真实球杆按真实比例（长:粗 ≈ 48:1）在手机屏幕上根本放不下，
 * 所以不能进 CSS 手画 —— 直接把 3D 球杆本身渲染出来，槽体只当一扇窗口，
 * 0% 时窗口对着球杆前端（皮头/先角/前节），随力度沿杆身向下滑，
 * 100% 时滑到杆尾。
 *
 * 渲染只需要一次（GLB 就绪后再补一次），结果以 dataURL 写到
 * `--cue-portrait`，CSS 用 background-position 百分比做滑窗。
 */

type PortraitSource = {
  renderer: WebGLRenderer | undefined
  cueBody: Object3D | undefined
  environment?: Texture | null
  backgroundColor?: number | null
}

let sourceProvider: (() => PortraitSource) | null = null
let scheduled = false
let disposed = false

/** 由 View 注册：随时能拿到主渲染器和真实球杆节点 */
export function setCuePortraitSource(fn: (() => PortraitSource) | null) {
  sourceProvider = fn
}

/** 请求重绘（合并同帧多次请求）；GLB 替换完成 / 首次进入对局时调用 */
export function scheduleCuePortrait(delay = 0) {
  if (scheduled || disposed) return
  scheduled = true
  const run = () => {
    scheduled = false
    try {
      renderCuePortraitNow()
    } catch (e) {
      console.warn("[cue-portrait] 渲染失败:", (e as Error)?.message)
    }
  }
  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(() => {
      if (delay > 0) setTimeout(run, delay)
      else setTimeout(run, 0)
    })
  } else {
    setTimeout(run, delay)
  }
}

/** 测试用：关闭渲染（不触碰 WebGL） */
export function __disableCuePortrait() {
  disposed = true
}

const IMG_W = 96
/** 球杆长度方向留 6% 余量，横向留 55% 余量（直径占画面约 2/3，匹配槽宽） */
const LEN_PAD = 1.06
const DIA_PAD = 1.55

export function renderCuePortraitNow(): string | null {
  if (typeof document === "undefined") return null
  const src = sourceProvider?.()
  const renderer = src?.renderer
  const cueBody = src?.cueBody
  if (!renderer || !cueBody) return null
  // ---- 1. 克隆一支「经典原木」球杆：独立材质，绝不影响局内球杆 ----
  const holder = new Object3D()
  const clone = cueBody.clone(true)
  // cueBody 自身在局内被转过 -90°（沿 +X 指向白球）；这里复位回「沿 +Y、杆头朝上」
  clone.position.set(0, 0, 0)
  clone.rotation.set(0, 0, 0)
  clone.scale.set(1, 1, 1)
  clone.traverse((o) => {
    const mesh = o as Mesh
    if (!(mesh as unknown as { isMesh?: boolean }).isMesh) return
    const mat: any = mesh.material
    if (mat) {
      mesh.material = Array.isArray(mat) ? mat.map((m: any) => m.clone()) : mat.clone()
    }
    // GLB 的 cueWrap 是压在握把上的缠线筒（局内隐藏），保持隐藏
    if (mesh.name === "cueWrap") mesh.visible = false
  })
  applyNaturalSkin(clone)
  holder.add(clone)

  // ---- 2. 量尺寸并架正交相机（侧视，+Z 方向看） ----
  holder.updateMatrixWorld(true)
  const box = new Box3().setFromObject(clone)
  const size = box.getSize(new Vector3())
  const center = box.getCenter(new Vector3())
  const length = Math.max(size.y, 1e-4)
  const diameter = Math.max(size.x, size.z, 1e-4)

  const halfH = (length * LEN_PAD) / 2
  const halfW = (diameter * DIA_PAD) / 2
  const imgH = Math.max(256, Math.min(4096, Math.round((IMG_W * halfH) / halfW)))

  const camera = new OrthographicCamera(-halfW, halfW, halfH, -halfH, 0.01, 10)
  camera.position.set(center.x, center.y, box.max.z + 1)
  camera.lookAt(center.x, center.y, center.z)
  camera.updateProjectionMatrix()

  // ---- 3. 小场景 + 灯光（暖白主光自左上，低强度环境补光） ----
  const scene = new Scene()
  scene.background = null
  if (src?.environment) scene.environment = src.environment
  scene.add(holder)
  const amb = new AmbientLight(0xffffff, 0.85)
  scene.add(amb)
  const key = new DirectionalLight(0xfff6e6, 2.4)
  key.position.set(-1.2, center.y + length * 0.4, box.max.z + 1.4)
  key.target.position.set(center.x, center.y, center.z)
  scene.add(key)
  scene.add(key.target)
  const rim = new DirectionalLight(0xdfe8ff, 0.7)
  rim.position.set(1.2, center.y - length * 0.25, box.max.z + 0.8)
  rim.target.position.set(center.x, center.y, center.z)
  scene.add(rim)
  scene.add(rim.target)

  // ---- 4. 渲染到离屏 RT，读回像素 ----
  const rt = new WebGLRenderTarget(IMG_W, imgH, {
    depthBuffer: true,
    stencilBuffer: false,
  })
  rt.texture.colorSpace = SRGBColorSpace
  rt.texture.generateMipmaps = false

  const prevTarget = renderer.getRenderTarget()
  const prevAutoClear = renderer.autoClear
  const prevClearColor = new Color()
  renderer.getClearColor(prevClearColor)
  const prevClearAlpha = renderer.getClearAlpha()

  let dataUrl: string | null
  try {
    renderer.setRenderTarget(rt)
    renderer.autoClear = true
    renderer.setClearColor(0x000000, 0)
    renderer.clear()
    renderer.render(scene, camera)

    const buf = new Uint8Array(IMG_W * imgH * 4)
    renderer.readRenderTargetPixels(rt, 0, 0, IMG_W, imgH, buf)
    dataUrl = pixelsToDataUrl(buf, IMG_W, imgH)
  } finally {
    renderer.setRenderTarget(prevTarget)
    renderer.autoClear = prevAutoClear
    renderer.setClearColor(prevClearColor, prevClearAlpha)
    rt.dispose()
  }

  if (dataUrl) {
    document.documentElement.style.setProperty("--cue-portrait", `url("${dataUrl}")`)
  }
  return dataUrl
}

/** 把 RT 读回的 RGBA 缓冲（GL 自下而上）翻成 2D canvas 的 PNG dataURL */
function pixelsToDataUrl(buf: Uint8Array, w: number, h: number): string | null {
  const canvas = document.createElement("canvas")
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext("2d")
  if (!ctx) return null
  const img = ctx.createImageData(w, h)
  const row = w * 4
  for (let y = 0; y < h; y++) {
    const src = (h - 1 - y) * row
    img.data.set(buf.subarray(src, src + row), y * row)
  }
  ctx.putImageData(img, 0, 0)
  try {
    return canvas.toDataURL("image/png")
  } catch {
    return null
  }
}

/**
 * 经典原木（natural 主题 + classic 皮肤）：无贴图，颜色取 SKINS.classic。
 * 与 CueMesh.applySkin / applyCueTheme 的 natural 分支保持同一组数值。
 */
function applyNaturalSkin(root: Object3D) {
  const skin = getSkin("classic")
  // natural 主题无 finish，沿用几何默认光泽换算（CueMesh.applyCueTheme）
  const toRough = (s: number) => Math.min(0.95, Math.max(0.08, 1 - s / 105))
  root.traverse((o) => {
    const mesh = o as Mesh
    if (!(mesh as unknown as { isMesh?: boolean }).isMesh) return
    const mat: any = mesh.material
    if (!mat) return
    if (mesh.name === "cueShaft") {
      mat.map = null
      mat.color.setHex(skin.shaftColor)
      mat.roughness = toRough(50)
    } else if (mesh.name === "cueButt") {
      mat.map = null
      mat.color.setHex(skin.buttColor)
      mat.roughness = toRough(80)
    } else if (mesh.name === "cueTip") {
      mat.color.setHex(skin.tipColor)
    }
    if (mat.map === null && "needsUpdate" in mat) mat.needsUpdate = true
  })
}
