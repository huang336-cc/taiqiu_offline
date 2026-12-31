import { R } from "../model/physics/constants"
import { up } from "../utils/three-utils"
import { Settings, getCueTheme, getSkin, getTableSkin } from "../utils/settings"
import { getCueTexture, getCueButtTexture } from "./cuetexturefactory"
import { loadPoolCue } from "./poolassets"
import { scheduleCuePortrait } from "./cueportrait"

/**
 * 按权重把 `a` 往 `b` 混合，返回 0xRRGGBB。
 *
 * `t = 0` → 完全是 `a`；`t = 1` → 完全是 `b`。
 * 用于「经典原木素杆（natural）」主题向台面色靠拢的历史权重 —— 权重必须小
 * （见调用处的 0.12），否则就把玩家选的皮肤色吃掉了。v1.22.1 起该权重恒为 0。
 */
function mixHex(a: number, b: number, t: number): number {
  const k = Math.max(0, Math.min(1, t))
  const ch = (shift: number) => {
    const ca = (a >> shift) & 0xff
    const cb = (b >> shift) & 0xff
    return Math.max(0, Math.min(255, Math.round(ca + (cb - ca) * k)))
  }
  return (ch(16) << 16) | (ch(8) << 8) | ch(0)
}
import {
  Matrix4,
  Mesh,
  CylinderGeometry,
  MeshPhongMaterial,
  MeshStandardMaterial,
  Vector3,
  ShaderMaterial,
  Group,
  Object3D,
  PlaneGeometry,
  MeshBasicMaterial,
  ConeGeometry,
  AdditiveBlending,
  SphereGeometry,
  LatheGeometry,
  Vector2,
  BufferGeometry,
  Float32BufferAttribute,
} from "three"

/**
 * v1.22.7 球杆凹凸参数表（配置驱动）。
 *
 * 每款主题用一种 `kind` 描述杆身的立体凹凸，`amp` 是半径起伏幅度（占半径比例）。
 * 几何由 reliefTube() 逐顶点按 (轴向 u, 周向 θ) 调制半径生成，
 * 局内（本文件）与首页预览（cue-preview-3d.js）共用同一份配置，保证同步。
 *
 * kind：
 *   facet  多面棱（冰晶/星核）—— cos(nθ) 起伏形成 n 条棱
 *   scale  鳞片（龙/麒麟）—— 周向 + 轴向双周期棋盘鼓包
 *   crack  裂隙（虚空）—— 纵向窄凹槽
 *   flame  火焰（烬火）—— 轴向波浪
 *   stripe 光带（霓虹）—— 纵向棱条
 *   spike  尖刺（幽刺）—— 周向尖峰
 *   wave   云浪（云糖）—— 缓波浪
 *   stud   铆点（权杖）—— 棋盘圆凸点
 *   soft   轻浮雕（IP 卡通）—— 极浅缓起伏
 */
/**
 * v1.22.8：true=局内用资源包 GLB 球杆；false=用程序化杆（承载每款凹凸、与预览同步）。
 *
 * v1.22.8 发布取舍：凹凸框架已建好，但冰晶棱面 / 虚空裂隙 / 幽刺等款效果未达标，
 * 本版**只发斯登/击球点改进**，故暂时恢复 GLB 球杆、关闭凹凸（见 RELIEF_ENABLED）。
 * 下一版把凹凸调到位后再打开这两处开关即可。
 */
const USE_GLB_CUE = true
/** v1.22.8：凹凸总开关。false = 程序化杆与预览都不加专属凹凸，保持 v1.22.7 外观 */
const RELIEF_ENABLED = false

type ReliefCfg = { kind: string; n?: number; amp: number; freq?: number }
const CUE_RELIEF: Record<string, ReliefCfg> = {
  bingjingxuepo: { kind: "facet", n: 7, amp: 0.13 },
  xinghedanmang: { kind: "facet", n: 5, amp: 0.12 },
  azure: { kind: "scale", n: 10, amp: 0.05, freq: 30 },
  dragon: { kind: "scale", n: 9, amp: 0.055, freq: 28 },
  qilin: { kind: "scale", n: 9, amp: 0.05, freq: 30 },
  xukonglilie: { kind: "crack", n: 4, amp: 0.16 },
  jinhuofengfeng: { kind: "flame", amp: 0.05, freq: 7 },
  nihongsuguang: { kind: "stripe", n: 8, amp: 0.035 },
  youciyeying: { kind: "spike", n: 6, amp: 0.15 },
  yuntianghuanmeng: { kind: "wave", amp: 0.04, freq: 5 },
  wanxiangquanzhang: { kind: "stud", n: 8, amp: 0.05 },
  minions: { kind: "soft", amp: 0.02 },
  peppa: { kind: "soft", amp: 0.02 },
  ultraman: { kind: "soft", amp: 0.02 },
}

/** 按配置生成 thetaMod(u, θ) → 半径增量比例（可负）。u 沿杆长 0→1。 */
function makeReliefMod(cfg: ReliefCfg): (u: number, th: number) => number {
  const amp = cfg.amp
  const n = cfg.n || 8
  const freq = cfg.freq || 8
  switch (cfg.kind) {
    case "facet":
      // n 条棱：cos(nθ) 起伏，轻微沿轴扭转增强切割感
      return (u, th) => amp * Math.cos(n * th + u * 1.5)
    case "scale": {
      // 鳞片：周向 n 列 × 轴向 freq 行，棋盘错位鼓包
      return (u, th) => {
        const col = th * (n / (Math.PI * 2))
        const row = u * freq
        const bump = Math.sin(Math.PI * (col + (Math.floor(row) % 2) * 0.5))
        const rowBump = Math.sin(Math.PI * (row - Math.floor(row)))
        return amp * Math.max(0, bump * bump) * (0.4 + 0.6 * Math.max(0, rowBump))
      }
    }
    case "crack": {
      // 纵向裂隙：n 条窄凹槽
      return (u, th) => {
        let v = 0
        for (let k = 0; k < n; k++) {
          const c = (k / n) * Math.PI * 2 + u * 0.6
          const d = Math.atan2(Math.sin(th - c), Math.cos(th - c))
          v -= Math.exp(-(d * d) / 0.02)
        }
        return amp * v
      }
    }
    case "flame":
      // 火焰：轴向行进波浪（环状起伏），叠加细颤
      return (u, th) => amp * (0.6 + 0.4 * Math.sin(u * freq * Math.PI * 2 + Math.cos(th) * 2))
    case "stripe":
      // 纵向棱条
      return (_u, th) => amp * Math.cos(n * th)
    case "spike":
      // 周向尖峰：cos^n 变尖
      return (_u, th) => amp * Math.pow(Math.max(0, Math.cos((n * th) / 2)), 6)
    case "wave":
      return (u, th) => amp * Math.sin(u * freq * Math.PI * 2) * 0.7 + amp * 0.3 * Math.cos(n * th)
    case "stud": {
      return (u, th) => {
        const col = th * (n / (Math.PI * 2))
        const row = u * 26
        const du = col - Math.round(col)
        const dv = row - Math.round(row)
        return amp * Math.exp(-(du * du + dv * dv) * 3)
      }
    }
    case "soft":
    default:
      return (u, _th) => amp * Math.sin(u * freq * Math.PI * 2) * 0.5
  }
}

export type CueMeshes = {
  mesh: Group
  tiltMesh: Group
  cueBody: Group
}

export class CueMesh {
  static mesh: Mesh
  static readonly baseTilt = 0.17

  static readonly placermaterial = new MeshPhongMaterial({
    color: 0xffffff,
    wireframe: false,
    flatShading: false,
    transparent: false,
  })

  static indicateValid(valid: boolean) {
    CueMesh.placermaterial.color.setHex(valid ? 0xccffcc : 0xff0000)
  }

  private static readonly helpermaterial = new ShaderMaterial({
    uniforms: {
      lightDirection: { value: new Vector3(0, 0, 1) },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormal;  
      void main() {
        vNormal = normal;
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0);
      }
    `,
    /**
     * 瞄准参考管（v1.3.85 重写）。
     *
     * 这是「方向提示」而非实体，所以它必须**几乎看不见、只留一层轮廓**，
     * 绝不能盖住台呢和母球。旧版有两个致命问题：
     *
     * 1) **正视叠加**：这是一个开口圆柱，从侧面看会同时穿过近壁和远壁，
     *    两层片元各自按 alpha 混合 → 视觉浓度翻倍。所以要按**边缘**加重、
     *    正面几乎全透，才对得上"管壁反光"的观感。
     * 2) **轴向 UV 用错**：`vUv.y` 沿圆柱长度（约 2m），而玩家只在
     *    白球附近看得到几十毫米，于是 `fade` 几乎恒等于 1，渐变形同虚设。
     *    改成沿**轴向绝对距离**淡出，才真的"离球越远越淡"。
     *
     * 用 `facing`（法线与视线夹角）做边缘增强：正对镜头时淡到接近 0，
     * 掠射（管壁边缘）时略亮，得到干净的两条侧影线 —— 这是唯一既能
     * 指示方向、又不糊住画面的做法。
     */
    fragmentShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      uniform vec3 lightDirection;
      void main() {
        // 视觉上：正对相机的管壁要透，掠射的边缘要留一点。
        vec3 n = normalize(vNormal);
        // viewDir 在本着色器里没有相机信息，用与光源方向的夹角近似"朝向"
        float rim = 1.0 - abs(dot(n, normalize(lightDirection)));
        float edge = smoothstep(0.55, 1.0, rim);
        // 沿轴向淡出：vUv.y 在 0~1，靠近白球一端（y≈0）最实
        float fade = 1.0 - clamp(vUv.y, 0.0, 1.0);
        vec3 tube = vec3(0.72, 0.92, 0.78);
        gl_FragColor = vec4(tube, 0.055 * edge * fade);
      }
    `,
    wireframe: false,
    transparent: true,
    blending: AdditiveBlending,
  })

  static createHelper() {
    const geometry = new CylinderGeometry(R, R, (R * 30) / 0.5, 12, 1, true)
    const mesh = new Mesh(geometry, this.helpermaterial)
    mesh.geometry
      .applyMatrix4(new Matrix4().identity().makeRotationAxis(up, -Math.PI / 2))
      .applyMatrix4(
        new Matrix4()
          .identity()
          .makeTranslation((R * 15) / 0.5, 0, (-R * 0.01) / 0.5)
      )
    mesh.visible = false
    /**
     * ⚠️ v1.3.85：`renderOrder = -1` + `depthTest = false` 的组合导致
     * 辅助管**绘制在母球和台面之上**，把白球糊成一片绿雾。
     * 改回正常深度测试，并让它在球之后绘制，球会正确遮挡它。
     */
    mesh.renderOrder = 4
    mesh.material.depthTest = true
    mesh.material.depthWrite = false
    return mesh
  }

  static createPlacer() {
    const group = new Group()
    const pyramidGeo = new ConeGeometry(0.75 * R, 1.6 * R, 4)
    const n = 4
    for (let i = 0; i < n; i++) {
      const pyramid = new Mesh(pyramidGeo, CueMesh.placermaterial)
      const angle = (i * 2 * Math.PI) / n

      // Distribute around the ball
      pyramid.position.x = Math.cos(angle) * 2 * R
      pyramid.position.y = Math.sin(angle) * 2 * R
      pyramid.position.z = 1 * R // Hover height

      // Point toward the center
      pyramid.lookAt(0, 0, R)
      // Adjust rotation because ConeGeometry points up its Y axis
      pyramid.rotateX(Math.PI / 2)

      group.add(pyramid)
    }
    group.visible = false
    return group
  }

  static createShadow(length: number) {
    const geometry = new PlaneGeometry(length, R * 0.4)
    geometry.applyMatrix4(
      new Matrix4().identity().makeTranslation(-length / 2 - R, 0, 0)
    )
    const material = new MeshBasicMaterial({
      color: 0x000000,
      opacity: 0.25,
      transparent: true,
      depthWrite: false,
    })
    const mesh = new Mesh(geometry, material)
    mesh.visible = true
    return mesh
  }

  static createCue(tip: number, but: number, length: number): CueMeshes {
    /**
     * v1.7.0：接入外部资源包的球杆模型（pool_cue.glb）。
     *
     * 结构沿用旧约定：cueBody 是一个「沿 +Y 居中、杆头在 +Y」的组，
     * 外面再整体绕 Z 转 −90° 让杆身沿 +X、杆头指向白球；位置与抬杆
     * 逻辑一行都不用改。
     *
     * 异步替换：GLB 到达前先挂程序化杆（占位），到达后整组换掉 ——
     * 否则开局头两百毫秒会「没有球杆」。
     */
    const cueBody = this.cueGeometry(tip, but, length)
    // v2.1.8：把杆长记在 cueBody 上，供主题专属立体件（小黄人）按真实尺度构建
    cueBody.userData.cueLength = length
    const tiltGroup = new Group()
    const mesh = new Group()

    cueBody.applyMatrix4(
      new Matrix4().identity().makeRotationAxis(up, -Math.PI / 2)
    )
    cueBody.position.set(-length / 2 - R, 0, R * 0.12)
    tiltGroup.add(cueBody)
    mesh.add(tiltGroup)
    // 初始套用球杆主题（item 2）：natural 素杆用皮肤色，具体主题套程序化贴图
    this.applyCueTheme(cueBody, Settings.get().cueTheme, Settings.get().skin)

    loadPoolCue()
      .then((source) => {
        if (!cueBody.parent) return // 已被销毁
        /**
         * v1.22.8：局内球杆改用程序化杆（本方法开头的 cueGeometry），不再用
         * 资源包 GLB 替换。
         *
         * 原因：GLB 是固定几何，无法承载"每款专属凹凸"（棱面/鳞片/裂隙等），
         * 只能靠贴图明暗模拟，且它的贴图 UV 与程序化杆不一致（v1.22.7 只是把
         * UV 归一化打了补丁）。改用程序化杆后，局内与首页预览共用同一套几何
         * + 凹凸配置 + 贴图，彻底同步，且每款都能有真实立体起伏。
         *
         * GLB 加载链路保留（不删），置 true 即可切回。
         */
        if (!USE_GLB_CUE) return
        /**
         * v1.8.4：**必须 clone**。
         *
         * loadPoolCue() 缓存并返回同一个 gltf.scene。旧代码直接
         * `cueBody.add(glb)` —— three 的 add 会把节点从原父级摘走，于是
         * **第二根球杆创建时，第一根的杆身被整个掏空**（cueBody.children=0，
         * 屏幕上再也看不到球杆）。
         *
         * 触发点很隐蔽：回放的 precomputeAllShots() 会用 rules.table() 新建
         * 一张模拟桌，那张桌也带 Cue，也走这段加载 —— 结果真实画面的杆被
         * 模拟桌的杆抢走。用户看到的「回放模式不显示球杆」就是这么来的，
         * 而且它跟视角、加塞、击球动画都无关。
         *
         * clone(true) 深拷贝节点树（材质共享，不额外占显存）。
         */
        const glb = source.clone(true) as Group
        // clone 会继承「上一根杆」被改过的变换，先复位再按本杆长度归一化。
        glb.position.set(0, 0, 0)
        glb.rotation.set(0, 0, 0)
        glb.scale.setScalar(1)
        // 资源包：杆尾 x=0 → 杆头 x=1.455（米制）。归一化到本工程长度，
        // 平移使杆身沿 X 居中，再绕 Z 转 +90° 变成「沿 +Y、杆头朝上」。
        const SRC_LEN = 1.455
        const k = length / SRC_LEN
        glb.scale.setScalar(k)
        /**
         * ⚠️ 平移轴是 **Y** 不是 X。
         *
         * 子节点的局部矩阵是 T·R·S —— 先旋转再平移，且平移量写在**父级**
         * 坐标系里。杆身绕 Z 转 +90° 后，几何的 +X 已经变成 +Y；此时若按
         * X 平移 −L/2，杆会被整体推到侧面（实机表现：瞄准视角里球杆消失）。
         * 正确做法是按旋转后的轴（Y）把杆身居中。
         */
        glb.rotation.z = Math.PI / 2
        glb.position.y = -length / 2
        /**
         * 按材质名把六段映射回旧名字 —— 工程里的换肤（applySkin）、
         * 主题（applyCueTheme）以及探针都靠这些名字定位。
         * GLTF 每个 primitive 是一个独立 Mesh，正好一段一个。
         */
        const NAME_MAP: Record<string, string> = {
          cue_shaft: "cueShaft",
          cue_butt: "cueButt",
          cue_ferrule: "cueFerrule",
          cue_tip: "cueTip",
          cue_wrap: "cueWrap",
          brass: "cueBrass",
        }
        glb.traverse((o: any) => {
          if (!o.isMesh) return
          const mn = o.material && o.material.name
          if (mn && NAME_MAP[mn]) o.name = NAME_MAP[mn]
          // v1.22.7：GLB 的 cueWrap 是叠加在握把上的缠线筒，贴 buttTex 但 UV
          // 平铺，显示为突兀的深色块、挡住 butt 的握把主题贴图。隐藏它，让
          // butt 完整显示握把设计（竹根/编织等），与首页预览一致。
          if (o.name === "cueWrap") o.visible = false
          // v1.23.48：关闭球杆本体的方向光投影。室内低仰角方向光会把悬空的
          // 杆身拉出一条又长又宽的深色斜线投在台呢上，且与杆身不平行、位置偏移，
          // 看起来像清不掉的残留脏影（用户多版反馈）。球杆不需要投影，关掉即可。
          o.castShadow = false
          o.receiveShadow = true
        })
        // v1.22.7：GLB 的贴图 UV 是平铺且 v 方向与首页程序化杆相反，
        // 直接套贴图会「翻转 + 重复」，导致局内与预览不同步。这里按顶点
        // 沿杆长位置重算 uv.y，让每段整段铺满一张、方向与预览一致。
        CueMesh.normalizeCueUV(glb)
        // 先清掉占位几何，再挂新杆
        cueBody.clear()
        cueBody.add(glb)
        CueMesh.applyCueTheme(
          cueBody,
          Settings.get().cueTheme,
          Settings.get().skin
        )
        // v2.18.3：GLB 就绪后重渲染一次力度条球杆底图（此前是程序化占位杆）
        scheduleCuePortrait()
      })
      .catch((e) => {
        console.warn("[cue] 新球杆加载失败，保留程序化杆:", (e as Error)?.message)
      })

    return { mesh, tiltMesh: tiltGroup, cueBody }
  }

  static cueGeometry(tipRadius: number, buttRadius: number, length: number, segments = 28) {
    const group = new Group()

    // Material Definitions - 根据皮肤选择颜色
    //
    // v1.6.0（3D 美化 P2）：Phong → Standard。
    //
    // 9 面圆柱的折线棱 + Phong 的「均匀塑料高光」是球杆廉价感的来源。
    // Standard 材质吃 scene.environment（台球厅环境贴图），漆面杆身
    // 能映出吊灯光带；分段数 9 → 28 消除侧面轮廓棱线。
    // shininess → roughness 的映射在 applyCueTheme 统一处理。
    const skin = getSkin(Settings.get().skin)
    // v1.22.8：球杆主题的凹凸配置（须在材质/几何使用前定义，避免 TDZ）
    const cueThemeId = Settings.get().cueTheme
    const isBamboo = cueThemeId === "qingzhutingfeng"
    const relief = RELIEF_ENABLED ? CUE_RELIEF[cueThemeId] : undefined
    const reliefMod = relief ? makeReliefMod(relief) : null
    const ashWoodMat = new MeshStandardMaterial({
      color: skin.shaftColor,
      roughness: 0.42,
      metalness: 0.0,
    })
    // v1.22.8：棱面款用 flatShading，每个切面独立着色，棱线才硬朗（否则
    // 白亮/高光材质会把几何棱面的明暗淹没，看不出切割感）。
    if (relief && relief.kind === "facet") (ashWoodMat as any).flatShading = true
    const ebonyMat = new MeshStandardMaterial({
      color: skin.buttColor,
      roughness: 0.3,
      metalness: 0.0,
    })
    // 先角：浅米白色硬质材质（v1.3.51，原银白 0xe5e5e5）
    const ferruleMat = new MeshStandardMaterial({
      color: 0xf0e8d6,
      roughness: 0.22,
      metalness: 0.05,
    })
    const tipMat = new MeshStandardMaterial({
      color: skin.tipColor,
      roughness: 0.92,
      metalness: 0.0,
    })

    // Ratios for a standard snooker cue
    const buttLength = length * 0.28
    const shaftLength = length * 0.71
    const ferruleLength = length * 0.007
    const tipHeight = 0.0055
    const jr = buttRadius * 0.9 // 接口处半径

    /**
     * v1.22.1 精细建模：程序化杆（GLB 加载前的占位 / 加载失败回退）从
     * 4 段直圆柱升级为 LatheGeometry 旋转成型的平滑锥度杆体：
     *   · 前节按幂律从接口粗端渐变到杆头细端（真实球杆捷线）；
     *   · 接口黄铜环 + 握把缠线 + 先角金属边 + 皮头圆顶分层。
     * LatheGeometry 的 UV.v 沿轮廓 0→1（底→顶），与原 Cylinder 一致，
     * applyCueTheme 的分区贴图不会错位。装饰件用独立名字，不参与换肤
     * （applySkin / applyCueTheme 只认 cueButt / cueShaft / cueTip）。
     */
    const segN = Math.max(segments, 40)
    const lathe = (
      rfn: (u: number) => number,
      y0: number,
      y1: number,
      mat: any,
      name: string,
      n: number,
      opts?: {
        capStart?: boolean
        capEnd?: boolean
        thetaMod?: (u: number, th: number) => number
        radial?: number
      }
    ) => {
      // v1.22.7 凹凸几何：有 thetaMod 时用逐顶点半径调制（支持棱面/鳞片/裂隙等
      // 非轴对称起伏），LatheGeometry 只能是轴对称，做不到。
      if (opts?.thetaMod && opts.radial) {
        const rows = n
        const cols = opts.radial
        const pos: number[] = []
        const uvs: number[] = []
        const idx: number[] = []
        for (let i = 0; i <= rows; i++) {
          const u = i / rows
          const y = y0 + (y1 - y0) * u
          const br = Math.max(0.0001, rfn(u))
          for (let j = 0; j <= cols; j++) {
            const th = (j / cols) * Math.PI * 2
            const r = Math.max(0.0001, br * (1 + opts.thetaMod!(u, th)))
            pos.push(r * Math.cos(th), y, r * Math.sin(th))
            uvs.push(j / cols, u)
          }
        }
        for (let i = 0; i < rows; i++) {
          for (let j = 0; j < cols; j++) {
            const a = i * (cols + 1) + j
            const b = a + 1
            const c2 = a + cols + 1
            const d = c2 + 1
            idx.push(a, c2, b, b, c2, d)
          }
        }
        const g = new BufferGeometry()
        g.setAttribute("position", new Float32BufferAttribute(pos, 3))
        g.setAttribute("uv", new Float32BufferAttribute(uvs, 2))
        g.setIndex(idx)
        g.computeVertexNormals()
        const m = new Mesh(g, mat)
        m.name = name
        group.add(m)
        return m
      }
      const pts: Vector2[] = []
      // v1.22.3：LatheGeometry 不自动封口。自由端需在轮廓首尾补半径≈0 的点，
      // 旋转后收成平盖，否则是空心圆筒、能看穿内壁。与其它段接合的端口无需封。
      if (opts?.capStart) pts.push(new Vector2(0.0001, y0))
      for (let i = 0; i <= n; i++) {
        const u = i / n
        pts.push(new Vector2(Math.max(0.0001, rfn(u)), y0 + (y1 - y0) * u))
      }
      if (opts?.capEnd) pts.push(new Vector2(0.0001, y1))
      const m = new Mesh(new LatheGeometry(pts, segN), mat)
      m.name = name
      group.add(m)
      return m
    }

    const buttY = -length / 2
    const shaftY = buttY + buttLength
    const ferruleY = shaftY + shaftLength
    const tipY = ferruleY + ferruleLength

    // 1. Butt：buttRadius → jr，中部轻微收腰
    // v1.22.3：LatheGeometry 不自动封口，杆尾底部补半径≈0 收口点，
    // 否则是空心圆筒、从尾部能看穿内壁（用户反馈的「底部镂空」）。
    lathe(
      (u) => buttRadius + (jr - buttRadius) * u - buttRadius * 0.035 * Math.sin(Math.PI * u),
      buttY, shaftY, ebonyMat, "cueButt", 16,
      { capStart: true }
    )
    // v1.22.4：杆尾端盖环 —— 封盖上方一道薄金属环，
    // 让杆尾从"一截平木头"变成有收口工艺的端面
    const endCapMat = new MeshStandardMaterial({ color: 0xb98a3a, roughness: 0.35, metalness: 0.65 })
    lathe(() => buttRadius * 0.99, buttY + tipHeight * 0.2, buttY + tipHeight * 1.6, endCapMat, "cueEndCap", 1)

    // 2. Shaft：接口 jr → 杆头 tipRadius，幂律捷线
    // v1.22.6 青竹听风：叠加 7 个写实竹节凸环（鼓形主峰 + 节下收腰），
    // 轴向分段 20→200 才能表现起伏；贴图 UV.v 仍按点数归一化，不受影响。
    // 注意：游戏内正式杆是 GLB（几何固定、无法加竹节），本程序化杆仅作
    // GLB 加载占位/回退；青竹的竹节立体感主要在首页 3D 预览体现，
    // GLB 上由贴图明暗补偿。竹节中心 u=0.1~0.88 与贴图对齐。
    // v1.22.6：凸起幅度 13%→20%，收腰同步加深，与首页预览保持一致。
    const NODE_N = 7
    const NODE_A = 0.1
    const NODE_B = 0.88
    const bambooFactor = (u: number) => {
      let bump = 0
      for (let i = 0; i < NODE_N; i++) {
        const c = NODE_A + (NODE_B - NODE_A) * (i / (NODE_N - 1))
        const d = (u - c) / 0.02
        if (Math.abs(d) < 1.8) {
          const peak = Math.exp(-d * d * 2.0)
          const waist = d < 0 ? -0.38 * Math.exp(-Math.pow((d + 0.95) / 0.45, 2)) : 0
          bump += (peak + waist) * 0.20
        }
      }
      return 1 + bump
    }
    lathe(
      (u) => {
        const base = tipRadius + (jr - tipRadius) * Math.pow(1 - u, 0.78)
        return isBamboo ? base * bambooFactor(u) : base
      },
      shaftY, ferruleY, ashWoodMat, "cueShaft",
      isBamboo ? 200 : relief ? 150 : 20,
      relief
        ? { thetaMod: reliefMod!, radial: relief.kind === "facet" ? (relief.n || 8) * 2 : 72 }
        : undefined
    )

    // 接口黄铜环（上下两道暗边）
    const brassMat = new MeshStandardMaterial({ color: 0xc9a24a, roughness: 0.25, metalness: 0.85 })
    const edgeMat = new MeshStandardMaterial({ color: 0x6b4a12, roughness: 0.5, metalness: 0.6 })
    const jrW = ferruleLength * 0.9
    lathe(() => jr * 1.045, shaftY - jrW, shaftY + jrW, brassMat, "cueJointRing", 1)
    lathe(() => jr * 1.02, shaftY - jrW * 1.5, shaftY - jrW, edgeMat, "cueJointEdgeA", 1)
    lathe(() => jr * 1.02, shaftY + jrW, shaftY + jrW * 1.5, edgeMat, "cueJointEdgeB", 1)
    // v1.22.4：亮金双线 —— 主铜环上下各一道更亮的细金线，接口层次更分明
    const brightGold = new MeshStandardMaterial({ color: 0xe8c878, roughness: 0.22, metalness: 0.8 })
    lathe(() => jr * 1.05, shaftY - jrW * 0.7, shaftY - jrW * 0.45, brightGold, "cueJointGoldA", 1)
    lathe(() => jr * 1.05, shaftY + jrW * 0.45, shaftY + jrW * 0.7, brightGold, "cueJointGoldB", 1)

    // 握把缠线：v1.22.4 加密到 10 道 + 深浅交替，模拟真实线缠握把的
    // 螺旋层次 —— 远景是细密纹理，近景能看出一圈圈缠绕的体积。
    const wrapMat = new MeshStandardMaterial({ color: 0x2a2018, roughness: 0.85, metalness: 0 })
    const wrapHi = new MeshStandardMaterial({ color: 0x4a3a28, roughness: 0.8, metalness: 0 })
    for (let wi = 1; wi <= 10; wi++) {
      const wy = buttY + buttLength * (0.10 + wi * 0.038)
      const wr = buttRadius + (jr - buttRadius) * ((wy - buttY) / buttLength) + buttRadius * 0.012
      lathe(() => wr, wy, wy + tipHeight * 0.42, wi % 2 ? wrapMat : wrapHi, "cueWrap" + wi, 1)
    }

    // 3. Ferrule：象牙主体 + 底端金属边
    lathe(() => tipRadius, ferruleY, ferruleY + ferruleLength, ferruleMat, "cueFerrule", 1)
    lathe(() => tipRadius * 1.02, ferruleY, ferruleY + ferruleLength * 0.16, brassMat, "cueFerruleEdge", 1)

    // 4. Tip：顶端微凸圆顶（顶端补封盖）
    lathe(
      (u) => {
        let r = tipRadius + (tipRadius * 0.93 - tipRadius) * u
        if (u > 0.75) r *= 1 - 0.28 * ((u - 0.75) / 0.25)
        return r
      },
      tipY, tipY + tipHeight, tipMat, "cueTip", 8,
      { capEnd: true }
    )

    return group
  }

  /**
   * v2.1.8：主题专属立体建模（试点：minions 小黄人）。
   *
   * 与 v1.22.5 青竹竹节同一条「真几何」路线，但做成独立 Group 叠加到 cueBody，
   * 随主题切换显示/隐藏 —— 不改动底层杆体几何，也不影响 GLB 异步替换链路。
   * 坐标系与 cueGeometry() 完全一致：杆身沿 +Y 居中，杆尾 −length/2、杆头 +length/2。
   *
   * v2.1.9：端盖（底部）的立体眼睛 / 猪鼻子观感瘆人，已移除；
   * 杆身改为印完整角色贴图，故杆身立体环一并移除以免遮挡贴图。
   * 仅在握把保留贴合角色的小点缀（不在底部、不遮挡杆身主体）。
   */
  static buildThemeExtras(themeId: string, length: number): Group {
    const g = new Group()
    g.name = "cueThemeExtras"
    if (themeId !== "minions" && themeId !== "peppa") return g

    const buttR = (R * 0.23) / 0.5
    const buttLength = length * 0.28
    const buttY = -length / 2

    const mat = (color: number, roughness = 0.4, metalness = 0) =>
      new MeshStandardMaterial({ color, roughness, metalness })
    const blue = mat(0x1f6fb2, 0.5, 0)
    const yellow = mat(0xf4d000, 0.45, 0.1)
    const white = mat(0xffffff, 0.2, 0)

    if (themeId === "peppa") {
      const buttonY = buttY + buttLength * 0.5
      for (const s of [-1, 1]) {
        const heartDot = new Mesh(new SphereGeometry(buttR * 0.13, 12, 8), white)
        heartDot.position.set(s * buttR * 0.5, buttonY, buttR * 0.8)
        g.add(heartDot)
      }
      return g
    }

    // 小黄人：握把背带裤背带 + 黄色钮扣
    const strapY0 = buttY + buttLength * 0.12
    const strapLen = buttLength * 0.5
    const strapR = buttR * 1.02
    for (const s of [-1, 1]) {
      const strap = new Mesh(
        new CylinderGeometry(buttR * 0.1, buttR * 0.1, strapLen, 12),
        blue
      )
      strap.position.set(s * strapR * 0.55, strapY0 + strapLen / 2, strapR * 0.72)
      g.add(strap)
      const button = new Mesh(new SphereGeometry(buttR * 0.13, 12, 8), yellow)
      button.position.set(s * strapR * 0.55, strapY0 + strapLen * 0.86, strapR * 0.78)
      g.add(button)
    }

    return g
  }

  /** 按主题把专属立体件同步到 cueBody（换主题 / GLB 替换后都会调用） */
  static syncThemeExtras(cueBody: Object3D, themeId: string) {
    const old = cueBody.getObjectByName("cueThemeExtras")
    if (old) {
      old.traverse((o: any) => {
        if (!o.isMesh) return
        o.geometry?.dispose?.()
        const m = o.material
        if (Array.isArray(m)) m.forEach((x: any) => x?.dispose?.())
        else m?.dispose?.()
      })
      cueBody.remove(old)
    }
    const length = (cueBody.userData && cueBody.userData.cueLength) || R * 43
    const extras = this.buildThemeExtras(themeId, length)
    if (extras.children.length) cueBody.add(extras)
  }

  /**
   * 实时更换皮肤：遍历球杆各段 mesh，按名称重设材质颜色。
   * 不需要重建几何体，避免内存泄漏。
   */
  static applySkin(group: Object3D, skinId: string) {
    const skin = getSkin(skinId)
    group.traverse((child) => {
      const mesh = child as Mesh
      if (!(mesh as any).isMesh) return
      const mat = mesh.material as MeshPhongMaterial
      if (!mat || !mat.color) return
      switch (mesh.name) {
        case "cueButt":
          mat.color.setHex(skin.buttColor)
          break
        case "cueShaft":
          mat.color.setHex(skin.shaftColor)
          break
        case "cueTip":
          mat.color.setHex(skin.tipColor)
          break
        case "cueFerrule":
          // 铜箍保持银白，不随皮肤变化
          break
        default:
          break
      }
      mat.needsUpdate = true
    })
  }

  /**
   * 应用球杆主题（item 2）。
   * - natural（经典原木素杆）：清除贴图，颜色由 applySkin 按球杆皮肤设置。
   * - 具体主题：套用程序化贴图，并把材质色设为白，让贴图本色显示。
   * 颜色恢复在 natural 分支内完成，因此单独切换主题也不会留下上一次的白色。
   */
  /**
   * 套用球杆主题。
   *
   * 两条分支：
   *   · **贴图主题**（屠龙斩 / 青龙 / 火麒麟…）：把分区贴图贴上去，
   *     底色置白（贴图自带颜色）。
   *   · **natural（经典原木素杆）**：不打贴图，用**玩家选的球杆皮肤**上色。
   *
   * ---
   *
   * ⚠️ 历史（v1.3.85 修复）「素杆架空了 skin 设置」。
   *
   * 病史：旧版素杆分支（当时的 auto）直接 `mat.color.setHex(shade(clothColor, ±))` ——
   * 从**台呢色**派生球杆色，把 `cueGeometry()` 刚按 `skin` 上的色**整个覆盖**。
   * 后果：只要选中素杆主题，设置面板里五个球杆皮肤
   * 全部失效，切 classic→emerald→gold 画面毫无变化。
   *
   * 佐证：本方法签名原本是 `_skinId`（下划线 = 未使用），等于自认 skin
   * 在这条路径上没作用。
   *
   * 更糟的是观感：`classic` 台面墨绿 `0x1f6b34`，`+0.12` 提亮后得
   * `0x3a7d4c` —— 默认机位正对杆轴看，就是一根绿锥。
   *
   * 修复（方案 A）：素杆 **尊重 skin**。台面偏色权重取 0（见 CLOTH_TINT），
   * 球杆颜色完全由玩家选的皮肤决定，不再受台呢色影响。
   */
  static applyCueTheme(group: Object3D, themeId: string, skinId: string) {
    const theme = getCueTheme(themeId)
    // v1.3.51：杆身与杆尾使用不同的分区贴图（握把/杆尾装饰/端盖）
    const shaftTex = getCueTexture(themeId)
    const buttTex = getCueButtTexture(themeId)
    /**
     * 素杆的台面协调量 —— **已设为 0**（球杆完全独立于台面）。
     *
     * 取值含义：把球杆色往台呢色混合的权重。
     *   · `0`    → 完全用 `skin` 的原色（当前选择）
     *   · `0.12` → 轻微向台面偏色（曾用值，会让原木杆带上一点台面绿）
     *   · `>0.3` → 皮肤色被明显吃掉，等于回到"架空 skin"的老毛病
     *
     * 保留这个常量而不直接删掉 mixHex，是为了让"要不要跟台面协调"
     * 成为一个**一改即生效**的开关，而不是需要重新推导混色逻辑。
     */
    const CLOTH_TINT = 0
    const cloth = getTableSkin(Settings.get().tableSkin).clothColor
    const skin = getSkin(skinId)
    group.traverse((child) => {
      const mesh = child as Mesh
      if (!(mesh as any).isMesh) return
      if (mesh.name !== "cueShaft" && mesh.name !== "cueButt") return
      const mat = mesh.material as MeshPhongMaterial
      if (!mat) return
      const isButt = mesh.name === "cueButt"
      const tex = isButt ? buttTex : shaftTex
      if (tex) {
        mat.map = tex
        mat.color.setHex(0xffffff)
      } else {
        // natural 素杆：完全使用玩家选的皮肤色（CLOTH_TINT 为 0 时无台面偏色）
        mat.map = null
        const base = isButt ? skin.buttColor : skin.shaftColor
        mat.color.setHex(
          CLOTH_TINT === 0 ? base : mixHex(base, cloth, CLOTH_TINT)
        )
      }
      // 材质光泽：主题自带 finish 优先（哑光石砚 vs 玻璃/冰晶）；
      // 无 finish 且为 natural 素杆时恢复几何默认，避免残留上一次主题的光泽。
      //
      // v1.6.0：材质已升级为 MeshStandardMaterial，主题的 finish 仍以
      // Phong shininess 语义书写（0~100，越大越亮），这里换算成
      // roughness（越小越亮）：roughness ≈ 1 − shininess/105，下限 0.08
      // 保住玻璃/冰晶主题的镜面感，上限 0.95 保住哑光石砚。
      const toRough = (s: number) =>
        Math.min(0.95, Math.max(0.08, 1 - s / 105))
      if (theme.finish) {
        const s = isButt ? theme.finish.butt : theme.finish.shaft
        mat.shininess = s
        ;(mat as any).roughness = toRough(s)
      } else if (!tex) {
        mat.shininess = isButt ? 80 : 50
        ;(mat as any).roughness = toRough(isButt ? 80 : 50)
      }
      mat.needsUpdate = true
    })
    // v2.1.8：同步主题专属立体件（小黄人等）；GLB 替换后调用本方法也会重建。
    this.syncThemeExtras(group, themeId)
  }

  /**
   * v1.22.7：把 GLB 球杆 cueShaft / cueButt 的纵向 UV 归一化到 [0,1]。
   *
   * 背景：资源包 pool_cue.glb 两段主贴图 UV 是「平铺」的
   * （shaft v∈[0.38,1.62]、butt v∈[0.62,1.38]，靠 RepeatWrapping 重复），
   * 且 v 增大方向朝杆尾 —— 与首页程序化杆（每段整段铺一张、v 朝杆头）
   * 完全相反。同一张纵向主题贴图（竹节、竹叶按杆长排布）套上去就会
   * 「翻转 + 重复」，这就是「局内与预览不同步」的根因。
   *
   * 修复：按顶点沿杆长的位置（GLB 原始 X 轴，杆尾 x=0 → 杆头 x=1.455）
   * 重算 uv.y = (x - xmin) / span，让每段正好铺满一张贴图、方向与程序化杆
   * 一致。纯基于 position 计算，幂等、可重复调用；u（周向）保持 GLB 原样。
   */
  static normalizeCueUV(root: Group) {
    root.traverse((o: any) => {
      if (!o.isMesh) return
      if (o.name !== "cueShaft" && o.name !== "cueButt") return
      const g = o.geometry
      const pos = g && g.attributes && g.attributes.position
      const uv = g && g.attributes && g.attributes.uv
      if (!pos || !uv) return
      let xmin = Infinity
      let xmax = -Infinity
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i)
        if (x < xmin) xmin = x
        if (x > xmax) xmax = x
      }
      const span = xmax - xmin || 1
      for (let i = 0; i < uv.count; i++) {
        uv.setY(i, (pos.getX(i) - xmin) / span)
      }
      uv.needsUpdate = true
    })
  }
}
