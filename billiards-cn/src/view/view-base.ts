import {
  Scene,
  WebGLRenderer,
  Frustum,
  Matrix4,
  AmbientLight,
  DirectionalLight,
  HemisphereLight,
  SpotLight,
  ACESFilmicToneMapping,
  ToneMapping,
  Group,
  Object3D,
} from "three"
import { Camera } from "./camera"
import { Drawing } from "./drawing"
import { Table } from "../model/table"
import { Assets } from "./assets"

/** View 的字段/状态底座（v2.6.3 按职责拆分，纯搬移）。 */
export class ViewBase {
  readonly scene = new Scene()
  /**
   * v1.1.10：去掉 readonly，允许折叠屏尺寸恢复后惰性重建。
   * 旧逻辑：构造时若容器为 0（折叠瞬间）→ renderer 永久 undefined → 永久黑屏。
   * 新逻辑：renderCamera 在 renderer 缺失且尺寸>0 时主动重建。
   */
  protected renderer: WebGLRenderer | undefined
  camera!: Camera
  windowWidth = 1
  windowHeight = 1
  protected cachedWidth = 1
  protected cachedHeight = 1
  protected lastFov = 0
  element!: HTMLElement
  table!: Table
  /**
   * v1.5.4（#70）：渲染画布。回放自由视角的手势（拖动/捏合/滚轮）直接绑在
   * canvas 上，比绑容器更精确（容器常含进度条等覆盖层）。renderer 惰性重建时
   * 取到的也是最新的 domElement。
   */
  get canvas(): HTMLCanvasElement | undefined {
    return this.renderer?.domElement
  }
  /**
   * v1.3.95：真实高度的桌腿。
   * 物理台面保持 z=0、地面已下沉到 GROUND_Z，桌子会悬空 0.597m，
   * 用这组立柱把桌子接到地面。桌型尺寸可被 `configureForRule` 改写，
   * 故用 key 缓存并在尺寸变化时重建。
   */
  protected tableLegs?: Group
  protected tableLegsKey = ""
  loadAssets = true
  assets!: Assets
  drawing!: Drawing
  protected ambient?: AmbientLight
  /** Req 3：平行太阳光（仅 spec.outdoor 场景启用；v1.21.1 起已无户外场景，恒隐藏） */
  protected sun?: DirectionalLight
  /** Req 3：天空天光（半球光，仅 spec.outdoor 场景启用） */
  protected hemi?: HemisphereLight
  /**
   * v1.3.85：室内三件套专用环境光（v1.3.86 起降为辅助角色）。
   *
   * 室内环境物体是 PBR 材质（见 sceneenvironment.envMaterial 的 pbr 参数），
   * BRDF_Lambert 含 1/π 因子，因此照度总和需满足
   * `ambient + Σ dir·max(0,N·L) + hemi(N) ≈ π`，画面才不会整体变暗/变亮。
   *
   * v1.3.85 时它承担 90% 照度，理由是「不引入任何空间明暗差异 → 零变形」。
   * v1.3.86 把它降到 58% —— 那条「零变形」约束正是画面平涂像 2D 的根因，
   * 已让位给立体感。它现在的作用只剩「给暗部托底，避免死黑」。
   */
  protected indoorAmb?: AmbientLight
  /**
   * v1.3.86：室内半球光（新增）—— 立体感的第一层来源。
   *
   * 按法线 z 分量在 sky/ground 之间插值：朝上的面最亮、朝下的面最暗，
   * 天然给出「上亮下暗」的基础梯度。这模拟的是真实室内最主导的间接光：
   * 天光/顶灯从上方来，地面再反射回补。
   *
   * ⚠️ v1.3.85 的注释曾明确写着「不用 HemisphereLight，它会破坏零变形」——
   * 那句话在新目标（要立体感）下已失效，故此处显式推翻。
   *
   * 颜色取 sky=纯白、ground=0xb8bcc4（冷浅灰）：
   * 顶点色已烘焙了各场景色偏，所以这盏灯**不能带明显色相**，
   * ground 端只做极轻的冷偏，模拟地面反光的冷调。
   */
  protected indoorHemi?: HemisphereLight
  /**
   * v1.3.85：室内方向光（立体感的主要来源，v1.3.86 大幅加强）。
   *
   * v1.3.86 的两处关键改动：
   *   ① 强度 0.42066（10%）→ 3.1337（29%）
   *   ② 朝向 (0.35,-0.35,1.0)（z=0.896，近乎垂直）→
   *          (0.75,-0.85,0.42)（z=0.351，低仰角斜射）
   * 第 ② 条才是关键 —— 垂直光打在地面上各处 N·L 都接近 1，
   * 产生不了可见的明暗对比，所以旧方案虽然「有方向光」画面依然平。
   *
   * ⚠️ 颜色必须是纯白：顶点色已烘焙了各场景色偏（room 暖黄），
   * 带色光会二次染色。
   */
  protected indoorDir?: DirectionalLight
  /**
   * v1.6.0（3D 美化 P3）：台球桌吊灯的真实聚光灯。
   *
   * ## 为什么单加一盏
   *
   * 室内原有的三件套里没有一个「从正上方来」的灯（indoorDir 是 23° 低仰角
   * 斜射，负责家具的落地长影）。球桌正上方的吊灯亮着，球却投不出向上的
   * **短促接触阴影** —— 球看起来像贴纸一样「印」在台呢上，这是最后一块
   * 缺失的空间线索。这盏 SpotLight 与 sceneenvironment 的三头吊灯几何
   * 同位置，专门负责把球「压」在台面上。
   *
   * ## 与既有阴影的关系
   *
   * 与 indoorDir 的阴影**并存**（两者投影方向不同：一盏垂直、一盏斜射，
   * 物理上就是吊灯 + 环境光两个光源的真实结果）。为控制移动端开销，
   * 阴影贴图 1024²、视锥紧贴球桌，低画质档（lod 0）不投影。
   */
  protected indoorTable?: SpotLight
  /**
   * 各场景的色调映射（v1.3.63：表驱动，每次显式赋值）。
   *
   * 旧实现是「进场景存下旧值 → 出场景还原」。但 renderer 惰性重建后
   * （renderCamera 里的 ensureWebRenderer）会以当前场景再次调 applyScene，
   * 此时 prevToneMapping 被记成已修改值，切走后就会永久残留。
   * 表驱动与调用时序无关。未列出的场景一律 NoToneMapping
   * （全局默认，见 utils/webgl.ts）。
   */
  static readonly SCENE_TONE: Record<
    string,
    { mapping: ToneMapping; exposure: number }
  > = {
    // v1.6.0（3D 美化 P1）：室内场景启用 ACES。
    //
    // 原因：接入台球厅环境贴图后，球的 clearcoat / 桌框金属件开始出现
    // 真实高光，NoToneMapping 会把高光直接裁平（亮部糊成一片色块），
    // ACES 的肩部压缩能把高光层次保留下来。exposure 1.12 补偿 ACES
    // 对中间调的压暗（室内照明仍由 indoor 三件套主导，体感亮度持平）。
    // 环境物体是 toneMapped:false 的烘焙顶点色，不受此影响。
    // v2.9.0：min/room 改用 ENV_SPECS.light 的「暗房间 + 台面光池」布光后，
    // 中间调整体下压，曝光相应抬高补偿。
    room: { mapping: ACESFilmicToneMapping, exposure: 1.08 },
    // v1.8.0：三个资源包 v2 环境同为室内布景，沿用 ACES 保留高光层次。
    // 茶室是深木色调，曝光略抬；细胞舱 / 胚囊本身偏亮，保持 1.0。
    tea: { mapping: ACESFilmicToneMapping, exposure: 1.04 },
    cell: { mapping: ACESFilmicToneMapping, exposure: 1.0 },
    seed: { mapping: ACESFilmicToneMapping, exposure: 1.0 },
    // v2.9.0：min（默认布景）此前漏在表外 → 走 NoToneMapping，高光直接裁平，
    // 台呢/墙面亮部糊成一片。补上 ACES，曝光略抬补偿中间调压暗。
    min: { mapping: ACESFilmicToneMapping, exposure: 1.12 },
  }
  /** 当前 3D 场景环境；null 表示用立方体房间 */
  sceneEnv: Group | null = null
  /** 室内场景的顶棚分组（无室内环境时为 null），按相机高度逐帧显隐 */
  protected ceiling: Object3D | null = null
  /** item 6：库边木块上的奥特曼 LOGO 圆盘（一次性创建，复用） */

  // Reuse objects to reduce garbage collection pressure in high-frequency rendering
  protected readonly frustum = new Frustum()
  protected readonly projScreenMatrix = new Matrix4()
}
