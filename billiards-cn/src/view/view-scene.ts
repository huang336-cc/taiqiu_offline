import {
  AmbientLight,
  BasicShadowMap,
  Color,
  DirectionalLight,
  Fog,
  HemisphereLight,
  NoToneMapping,
  Object3D,
  PCFShadowMap,
  SpotLight,
} from "three"
import {
  getBilliardHallEnvironment,
  getOutdoorSkyEnvironment,
} from "./environmentmap"
import { getEnvScene, Settings } from "../utils/settings"
import {
  getEnvSpec,
  INDOOR_CEIL_Z,
  CAMERA_CEILING_Z,
  setEnvFogEnabled,
  isSceneEnvironmentReady,
} from "./sceneenvironment"
import { Session } from "../network/client/session"
import { anisotropyForLod } from "../utils/webgl"
import { TableGeometry } from "./tablegeometry"
import { buildTableLegs } from "./tablelegs"
import {
  INDOOR_AMB_I,
  INDOOR_DIR_I,
  INDOOR_HEMI_I,
  INDOOR_SPOT_I,
  INDOOR_SPOT_ANGLE,
  INDOOR_SPOT_PENUMBRA,
} from "./view-lights"
import { ViewRenderBase } from "./view-render"

/** 光源初始化与环境场景切换（v2.6.3 从 view.ts 拆出）。 */
export abstract class ViewSceneBase extends ViewRenderBase {
  protected initialiseScene() {
    this.ambient = new AmbientLight(0x009922, 0.3)
    this.scene.add(this.ambient)

    // Req 3：户外平行太阳光 + 天空天光。默认隐藏，仅 spec.outdoor 场景启用
    // （v1.21.1 起已无户外场景，二者恒隐藏，保留以便重新引入）。
    // 太阳光 Z-up（z=26 高位仰角，xy=±9 略偏东南），阴影锥只覆盖台呢与母球区域。
    this.sun = new DirectionalLight(0xfff4e0, 1.8)
    this.sun.position.set(9, -6, 26)
    this.sun.castShadow = true
    // 阴影贴图 2048²→1024²：多球阴影下，2048² 会显著增加显存与
    // 填充率压力，在中低端 GPU 上易触发 WebGL 上下文丢失（表现为黑屏）。
    // 1024² 对台球桌尺度已足够清晰，显存占用降为 1/4。
    this.sun.shadow.mapSize.set(1024, 1024)
    const sc = this.sun.shadow.camera
    sc.near = 0.1
    // v1.3.95：地面由 -0.203 下沉到 -0.80，光线到达地面的路程变长，
    // far 相应放宽，否则桌子的投影会在半空中被裁掉。
    sc.far = 16
    sc.left = -4
    sc.right = 4
    sc.top = 4
    sc.bottom = -4
    this.sun.shadow.bias = -0.0006
    this.sun.target.position.set(0, 0, -0.18)
    this.sun.visible = false
    this.scene.add(this.sun)
    this.scene.add(this.sun.target)

    // v1.1.6：hemi 颜色偏冷亮（天空浅蓝 / 雪地反光白），强度微调到 0.55
    this.hemi = new HemisphereLight(0xb8d8f5, 0xfafdff, 0.55)
    this.hemi.visible = false
    this.scene.add(this.hemi)

    // v1.3.85：室内三件套的真实光源（配合 PBR 化的环境材质）。
    // v1.3.86：改为「环境光 58% + 方向光 29% + 半球光 13%」三灯组合 ——
    //          原先 90% 环境光主导的配比必然平涂，是「画面像 2D」的根因。
    // 强度与朝向的推导见文件头 INDOOR_AMB_I / INDOOR_DIR_I / INDOOR_HEMI_I 注释。
    // 三盏都先建成隐藏，由 applyScene 按 spec.indoor 显式开关。
    this.indoorAmb = new AmbientLight(0xffffff, INDOOR_AMB_I)
    this.indoorAmb.visible = false
    this.scene.add(this.indoorAmb)

    // 半球光：朝上亮、朝下暗的基础梯度，立体感的第一层来源。
    this.indoorHemi = new HemisphereLight(0xffffff, 0xcfc4ab, INDOOR_HEMI_I) // v1.3.97: 地色暖化
    this.indoorHemi.visible = false
    this.scene.add(this.indoorHemi)

    // 方向光：低仰角斜射（z 分量仅 0.351），负责制造可见的明暗对比。
    this.indoorDir = new DirectionalLight(0xffffff, INDOOR_DIR_I)
    // v1.3.98：z 0.42→0.55 —— 仰角 17.5°太掠射，地板自阴影 acne 沿阴影贴图
    // 纹素网格出「波浪状明暗带」（关灯 A/B 探针实锤）；抬高到 23°明显缓解，
    // 桌影长度仍有 ~1.8m（参考图的大软阴影）。
    this.indoorDir.position.set(0.75, -0.85, 0.55)
    this.indoorDir.target.position.set(0, 0, 0)
    this.indoorDir.visible = false
    // v1.3.86：开启阴影 —— 球桌投影到地面是「接地感」的关键，
    // 环境物体全部关闭投影时，桌子看起来是「飘」在地面上的。
    this.indoorDir.castShadow = true
    // 阴影贴图 1024²（不用 2048²）：本项目历史上出现过 WebGL 上下文丢失导致的
    // 闪退（v1.3.84f），2048² 的显存与填充率压力在中低端 GPU 上会放大该风险。
    this.indoorDir.shadow.mapSize.set(1024, 1024)
    const dsc = this.indoorDir.shadow.camera
    dsc.near = 0.1
    dsc.far = 18
    // v1.3.97：±3 → ±6.5 —— 参考图要求「落地灯产生柔和弥散阴影」，即沙发/
    // 落地灯也要投影。旧 ±3 只覆盖球桌，家具（|x|≈4.4~5.5）全在锥外。
    dsc.left = -6.5
    dsc.right = 6.5
    dsc.top = 6.5
    dsc.bottom = -6.5
    this.indoorDir.shadow.bias = -0.0008
    // 斜射光下自阴影（shadow acne）更明显，normalBias 沿法线推移采样点，
    // 对「桌面投影到地面」这种大面积平铺阴影尤其有效。
    // v1.3.98：normalBias 0.02→0.06 —— 掠射自阴影 acne 的主修复（配合抬高
    // 光仰角）。沿法线把采样点推离表面 6cm，桌影边缘仍锐利（桌高 0.8m）。
    this.indoorDir.shadow.normalBias = 0.06
    /**
     * v1.3.97：柔和阴影边缘。
     * 室内 shadowMap 是 PCFShadowMap（见 applyScene），`radius` 对它生效：
     * 4 = 采样核扩大 4 个纹素，桌面/家具投影边缘从硬切边变成参考图那种
     * 「柔和弥散」过渡。13m 视锥下 1024² 的纹元 ≈1.3cm，radius 4 不会露噪。
     */
    this.indoorDir.shadow.radius = 4
    this.scene.add(this.indoorDir)
    this.scene.add(this.indoorDir.target)

    /**
     * v1.6.0（3D 美化 P3）：吊灯聚光灯 —— 垂直向下照球桌，给球短促的
     * 接触阴影（「球被压在台呢上」的关键线索）。位置与 sceneenvironment
     * 的三头吊灯一致（罩口 z≈2.17，取 z=2.35 作为等效光源中心）。
     * 衰减用物理模式（decay=2，distance=0 无限）—— 灯光强度按
     * 照度反解：桌面距光源 ~2.35m，intensity ≈ 2.35² × 目标照度。
     */
    // 强度 14（实测：与 env 0.35 叠加后，台呢明度落在「比改造前亮 20%」档）：只负责「把球压出台呢 + 桌心一小片暖光池」，
    // 不改变房间整体曝光。76 曾把墨绿台呢洗成灰绿（实测）。
    this.indoorTable = new SpotLight(0xfff3dd, INDOOR_SPOT_I)
    this.indoorTable.position.set(0, 0, 2.35)
    this.indoorTable.target.position.set(0, 0, 0)
    this.indoorTable.angle = INDOOR_SPOT_ANGLE
    this.indoorTable.penumbra = INDOOR_SPOT_PENUMBRA
    this.indoorTable.decay = 2
    this.indoorTable.distance = 0
    this.indoorTable.visible = false
    this.indoorTable.castShadow = true
    // v2.11.0：中高画质档用 2048² 顶灯阴影图，球与球杆在台呢上的投影更细腻；
    // 低档仍 1024² 保帧率。
    const spotShadowSize = Session.getLod() >= 3 ? 2048 : 1024
    this.indoorTable.shadow.mapSize.set(spotShadowSize, spotShadowSize)
    // 聚光灯的阴影相机是透视相机，视锥由 angle + focus 决定（没有
    // left/right/top/bottom）；focus 0.92 把阴影贴图的采样集中在光锥
    // 中轴附近 → 球桌区域的纹素密度最高，球的接触阴影最锐利。
    const tsc = this.indoorTable.shadow.camera
    tsc.near = 0.8
    tsc.far = 4.2
    this.indoorTable.shadow.focus = 0.92
    this.indoorTable.shadow.bias = -0.0006
    this.indoorTable.shadow.normalBias = 0.02
    // v2.11.4：球影重做配套。顶灯近乎垂直照射，真实阴影会绕球底一圈；旧参数
    // radius 2.5 + 全黑（intensity 1）与程序化圆盘叠加成硬黑描边，正是用户
    // 截图里「阴影投射很假」的来源。这里只让真实阴影做一层很浅的柔化底：
    // 半强度 + 大核（8）把边缘摊开，方向性拖尾交给程序化贴片。
    this.indoorTable.shadow.radius = 8
    this.indoorTable.shadow.intensity = 0.5
    this.scene.add(this.indoorTable)
    this.scene.add(this.indoorTable.target)

    // Request D-v2：3D 房间（天空盒）作为环境，台球桌置于房间中央，
    // 得到「台球桌放在真实场景里的 3D 效果」。
    if (this.assets.background) {
      this.scene.add(this.assets.background)
      this.freezeStaticTransforms(this.assets.background)
    }
    this.scene.add(this.assets.table)
    this.table.mesh = this.assets.table
    // v2.11.2：合入上游 `opt transforms` —— 桌体与房间挂载后不再移动，
    // 烘焙一次矩阵并关闭逐帧矩阵重算（多网格场景下省掉每帧大量矩阵更新）。
    this.freezeStaticTransforms(this.assets.table)
    // v1.3.95：真实高度的桌腿 —— 物理台面保持 z=0、地面已下沉到 GROUND_Z，
    // 桌子会悬空，这里把 0.597m 的支撑补出来。
    this.rebuildTableLegs()
    // v1.3.46：删除桌面网格线（用户要求桌面不显示网格）。
    // const isSnooker = this.assets.rules.asset === Snooker.tablemodel
    // this.scene.add(new Grid().generateLineSegments(isSnooker))
    // v1.2.11 #F7：删除台面上的奥特曼 LOGO 圆盘（用户要求删除台球桌面上的图标）。
    // this.applyCushionLogos()
    // 初始应用环境场景
    this.applyScene(Settings.get().scene)
  }

  /** 应用环境场景（item 4 / Request D-v3）：3D 几何场景或立方体房间 + 环境光 + 兜底色 */
  /**
   * v1.3.95：重建真实高度的桌腿。
   *
   * 为什么不只建一次：`TableGeometry.configureForRule()` 会按规则改写
   * tableX/tableY（三库 / 沙狐是不同的 UMB 桌型），桌腿必须跟着挪，否则换
   * 规则后会出现「桌腿悬在桌角外」或「缩进桌底」的错位。
   * 以 tableX|tableY 为 key，尺寸没变就不做无用功。
   */
  protected rebuildTableLegs() {
    const key = `${TableGeometry.tableX}|${TableGeometry.tableY}`
    if (this.tableLegs && this.tableLegsKey === key) return
    if (this.tableLegs) this.scene.remove(this.tableLegs)
    this.tableLegs = buildTableLegs()
    this.tableLegsKey = key
    this.scene.add(this.tableLegs)
    this.freezeStaticTransforms(this.tableLegs)
  }

  /**
   * 把不再移动的静态布景的局部/世界矩阵烘焙一次，并关闭 matrixAutoUpdate /
   * matrixWorldAutoUpdate，避免 three 每帧递归重算它们的矩阵（桌体、房间、
   * 桌腿都是纯静态）。仅可在物体已加入场景且变换就绪后调用。
   */
  private freezeStaticTransforms(root: Object3D | null): void {
    if (!root) return
    root.traverse((o) => o.updateMatrix())
    root.updateMatrixWorld(true)
    root.traverse((o) => {
      o.matrixAutoUpdate = false
      o.matrixWorldAutoUpdate = false
    })
  }

  applyScene(sceneId: string) {
    this.activeSceneId = sceneId
    this.envShadowSynced = false
    // v1.3.94：先告诉环境材质工厂本场景是否有雾，再建几何。
    // 环境材质在**创建时**读取该标志（见 sceneenvironment.envMaterial），
    // 因此必须在 getSceneEnvironment() 之前设置 —— 否则首次进入有雾场景
    // 时材质仍是旧标志。已缓存的环境 Group 材质不重建，仅当 LRU 淘汰后
    // 重新构建才会取到新值；由于每个场景的雾设定是固定的，切回同一场景
    // 时命中的缓存本身就是正确标志，无需失效。
    setEnvFogEnabled(!!getEnvSpec(sceneId).fog)
    // Request D-v3：有程序化几何环境的场景用它，其他场景继续用立方体房间
    // （贴图天空盒）。
    if (this.sceneEnv) {
      this.scene.remove(this.sceneEnv)
      this.sceneEnv = null
    }
    const env = this.assets.getSceneEnvironment(sceneId)
    if (env) {
      this.scene.add(env)
      this.sceneEnv = env
      // 室内顶棚：俯视相机会升到层高之上，不藏起来就直接把房间看穿。
      // 按名字抓一次引用，之后每帧只需改一个 visible。
      this.ceiling = env.getObjectByName("CeilingGroup") ?? null
      if (this.ceiling)
        this.ceiling.visible =
          this.camera.camera.position.z < INDOOR_CEIL_Z - 0.05
      if (this.assets.background) this.assets.background.visible = false
    } else {
      this.assets.recolorScene(sceneId)
      if (this.assets.background) this.assets.background.visible = true
    }
    // 不再 scene.background = null —— 这会让 canvas 透出 body 背景色，
    // 表现为桌面外一片漆黑。改为设一个与 wallA 一致的纯色背景。
    const def = getEnvScene(sceneId)
    this.scene.background = new Color(def.wallA)
    // 布景是异步挂载的（GLB 到达前场景里只有球桌），直接出画会看到房间「凭空
    // 出现」。就绪前用与背景同色的遮罩盖住画面，就绪后淡出（见 update）。
    if (env && !isSceneEnvironmentReady(sceneId)) {
      this.showSceneMask(sceneId, def.wallA)
    } else {
      this.hideSceneMask()
    }
    // 场景切换会挂上新的投影体与贴图：画质杠杆（阴影图尺寸 / 各向异性）按当前
    // 档位重新套用一次，并请求重绘。
    this.applyShadowQuality(Session.getLod())
    this.applyTextureAnisotropy(anisotropyForLod(Session.getLod()))
    this.requestRender()

    /**
     * v1.3.63：光照 / 雾 / 远裁剪面改由 ENV_SPECS 表驱动。
     *
     * 原先是按场景硬编码的 if 分支，每加一个场景就要复制一份，且参数
     * 之间的一致性只能靠注释约定。
     */
    const spec = getEnvSpec(sceneId)

    // v1.8.9：把当前场景的天花板净空注入相机，约束全桌/回放自由机位的 z 上界，
    // 防止拖动视角抬高机位时穿进天花板白屏。室内新场景 room/tea 有明确高度，
    // 其余场景（户外 / 高顶棚）为 null → 相机保持原有行为。
    this.camera.setCeilingZ(CAMERA_CEILING_Z[sceneId] ?? null)
    // v1.15.1：封闭室内场景（spec.indoor 为 true 的 room/tea/cell/seed/min）
    // 才给回放自由视角施加水平防穿墙约束；户外场景保持开阔机位不受限。
    this.camera.setIndoorRoom(spec.indoor)

    if (this.sun) this.sun.visible = spec.outdoor
    if (this.hemi) this.hemi.visible = spec.outdoor

    /**
     * v1.3.85：室内三件套的真实光源开关。
     *
     * 同样必须「显式赋值」而非「存旧值再还原」—— 本方法会被调用两次
     * （构造后一次、renderer 惰性重建后一次），保存/还原的写法在第二次
     * 调用时会把旧值记成已修改后的状态，导致残留（sun/hemi 在 v1.3.63
     * 就是为了这个坑才改成表驱动）。
     */
    if (this.indoorAmb) this.indoorAmb.visible = spec.indoor
    if (this.indoorHemi) this.indoorHemi.visible = spec.indoor
    if (this.indoorDir) this.indoorDir.visible = spec.indoor
    if (this.indoorTable) {
      this.indoorTable.visible = spec.indoor
      // 低画质档（0 极速 / 1 流畅）不投影：吊灯阴影是氛围项，
      // 低端机优先保帧率（实测软件渲染下第二张 1024² 阴影图 +11% 帧时）。
      this.indoorTable.castShadow = Session.getLod() >= 2
      const wantSize = Session.getLod() >= 3 ? 2048 : 1024
      if (this.indoorTable.shadow.mapSize.x !== wantSize) {
        this.indoorTable.shadow.mapSize.set(wantSize, wantSize)
        this.indoorTable.shadow.map?.dispose()
        this.indoorTable.shadow.map = null
      }
    }

    /**
     * v2.9.0：按场景覆写室内灯光（ENV_SPECS.light）。
     *
     * min / room 采用 ShootersPool 式布光：压低环境光/半球光，抬高方向光与
     * 吊灯聚光并收窄光锥 → 暗房间 + 台面暖光池，台呢与木框的明暗层次更立体。
     * 未覆写的场景必须显式恢复默认值（applyScene 会被多次调用，不能只改一次）。
     */
    const light = spec.light
    if (this.indoorAmb) this.indoorAmb.intensity = light?.amb ?? INDOOR_AMB_I
    if (this.indoorHemi)
      this.indoorHemi.intensity = light?.hemi ?? INDOOR_HEMI_I
    if (this.indoorDir) this.indoorDir.intensity = light?.dir ?? INDOOR_DIR_I
    if (this.indoorTable) {
      this.indoorTable.intensity = light?.spot ?? INDOOR_SPOT_I
      this.indoorTable.angle = light?.spotAngle ?? INDOOR_SPOT_ANGLE
      this.indoorTable.penumbra = light?.spotPenumbra ?? INDOOR_SPOT_PENUMBRA
    }

    /**
     * v1.3.86：阴影总开关。
     *
     * 户外场景本来就有 sun.castShadow，靠 spec.outdoor 打开；
     * 室内现在也投阴影（indoorDir.castShadow），因此两者取「或」。
     * 其余场景既无阳光也无室内方向光，
     * shadowMap 保持关闭 —— 不产生任何额外开销。
     */
    if (this.renderer) {
      const wantShadow = spec.outdoor || spec.indoor
      if (this.renderer.shadowMap.enabled !== wantShadow) {
        this.renderer.shadowMap.enabled = wantShadow
        // 切换开关后必须让所有材质重新编译着色器，否则阴影不会生效
        this.renderer.shadowMap.needsUpdate = true
      }
      this.renderer.shadowMap.type = spec.indoor ? PCFShadowMap : BasicShadowMap
      /**
       * v1.18.20：阴影图改为按需刷新。球桌、球房、灯架都是静态物件，每帧把
       * 全部投影体重画进 1024² 阴影图纯属浪费（真机上约占 1~2ms/帧）。
       * 关闭 autoUpdate 后只在球/球杆真在动时置一次 needsUpdate，
       * 静止瞄准期间整个 shadow pass 直接省掉。
       */
      this.renderer.shadowMap.autoUpdate = false
      this.renderer.shadowMap.needsUpdate = true
    }

    // 远裁剪面：必须能容纳天穹（天穹半径 + 相机最大偏心 22.2）
    this.camera.camera.far = spec.far
    this.camera.camera.updateProjectionMatrix()

    this.scene.fog = spec.fog
      ? new Fog(spec.fog.color, spec.fog.near, spec.fog.far)
      : null

    if (this.ambient) {
      const amb = spec.amb ?? { color: def.amb, intensity: def.ambI }
      this.ambient.color.setHex(amb.color)
      this.ambient.intensity = amb.intensity
    }

    // 真实太阳阴影与程序化接触阴影互斥（避免双重阴影）
    this.setBallsFakeShadow(!spec.realShadow)

    // 色调映射：表驱动显式赋值（v1.3.63，见 ViewSceneBase.SCENE_TONE）
    if (this.renderer) {
      const tone = ViewSceneBase.SCENE_TONE[sceneId]
      this.renderer.toneMapping = tone ? tone.mapping : NoToneMapping
      this.renderer.toneMappingExposure = tone ? tone.exposure : 1

      /**
       * v1.6.0（3D 美化 P1）：室内场景挂程序化台球厅环境贴图。
       *
       * PBR 材质（球的 clearcoat、桌框木纹/金属件、球杆漆面）的高光
       * 需要一个环境去反射；没有 environment 时 clearcoat 反射一片黑，
       * 球像哑光塑料珠。environmentIntensity 0.55 是「能映出吊灯长条
       * 高光、又不至于把台呢色洗掉」的实测定值。
       *
       * 户外场景的明暗全部烘焙在顶点色里，挂室内反射会穿帮，
       * 因此走 else 分支使用极简天空环境。
       * renderer 惰性重建后本方法会再跑一次，WeakMap 缓存保证不重复烘焙。
       */
      if (spec.indoor) {
        this.scene.environment = getBilliardHallEnvironment(this.renderer)
        this.scene.environmentIntensity = light?.env ?? 0.35
      } else {
        // v1.6.0（P4）：户外场景给一张极简天空环境 —— 球/球杆的 PBR 高光
        // 在户外同样需要反射出处（原先只有室内有）。强度 0.3 且户外明暗
        // 是烘焙顶点色，故不改变已标定的场景观感，只补上球的反射层。
        this.scene.environment = getOutdoorSkyEnvironment(this.renderer)
        this.scene.environmentIntensity = 0.3
      }
    }

    // 非黑兜底色
    this.renderer?.setClearColor(new Color(def.wallA), 1)

    // v1.3.95：桌腿跟着桌型尺寸走 —— 换规则 / 换场景后 configureForRule
    // 可能已经改写过 tableX/tableY。
    this.rebuildTableLegs()
  }

  /** 切换所有球的程序化接触阴影显隐（户外场景隐藏，改用真实太阳光阴影） */
  protected setBallsFakeShadow(visible: boolean): void {
    const balls = this.table?.balls
    if (!balls) return
    for (const b of balls) {
      const bm = (b as any).ballmesh
      bm?.setShadowVisible?.(visible)
    }
  }
}
