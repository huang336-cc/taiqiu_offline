import {
  IcosahedronGeometry,
  Matrix4,
  Mesh,
  MeshPhongMaterial,
  PlaneGeometry,
  MeshBasicMaterial,
  DataTexture,
  RGBAFormat,
  LinearFilter,
  ArrowHelper,
  Color,
  BufferAttribute,
  Vector3,
  MeshStandardMaterial,
  MeshPhysicalMaterial,
  Scene,
  Line,
  SphereGeometry,
} from "three"
import { State } from "../model/ball"
import { norm, up, zero } from "./../utils/three-utils"
import { R } from "../model/physics/constants"
import { Trace } from "./trace"
import { BallMaterialFactory } from "./ballmaterialfactory"
import { Session } from "../network/client/session"
import { BallAppearance } from "./ballappearance"
import type { Ball } from "../model/ball"
import { Settings } from "../utils/settings"
import { createPoolBallMaterial } from "./poolassets"
import { BallShadows } from "./ballshadows"

export class BallMesh {
  private static _ballGeometry: IcosahedronGeometry | undefined
  private static _shadowGeometry: PlaneGeometry | undefined
  private static _shadowMaterial: MeshBasicMaterial | undefined
  private static _shadowTexture: DataTexture | undefined
  private static readonly _dottedGeometryCache = new Map<
    number | string,
    IcosahedronGeometry
  >()

  private static getBallGeometry(): IcosahedronGeometry {
    let g = this._ballGeometry
    if (!g) {
      g = new IcosahedronGeometry(R, BallMesh.ballGeometryDetail())
      this._ballGeometry = g
    }
    return g
  }

  /**
   * 画质档位变更后清掉按档位缓存的几何体与材质。
   *
   * 球体细分度 / 接触阴影分段 / 材质类型都随档位变（见 ballGeometryDetail、
   * getShadowGeometry、BallMaterialFactory），而这些资源是**静态缓存**的 ——
   * 不清掉的话改档位不会生效。调用方（View.applyQuality）随后会对每颗球调
   * `applyQuality()` 原地重建，旧的 GPU 资源随 dispose 释放。
   */
  static resetQualityCaches(): void {
    BallMesh._ballGeometry?.dispose()
    BallMesh._ballGeometry = undefined
    BallMesh._poolBallGeometry?.dispose()
    BallMesh._poolBallGeometry = undefined
    BallMesh._shadowGeometry?.dispose()
    BallMesh._shadowGeometry = undefined
    BallMesh._dottedGeometryCache.forEach((g) => g.dispose())
    BallMesh._dottedGeometryCache.clear()
    BallMaterialFactory.clearCache()
  }

  /**
   * v1.7.0：带号码贴图的标准等距柱面球。
   *
   * 号码贴图是 1024×512 的 equirect（u=0.25/0.75 各一个号），必须用
   * 有标准 UV 的 SphereGeometry；原来的 IcosahedronGeometry 没有 UV，
   * 贴图只会采样到 (0,0)。细分度按画质档给（低端 32×20 ≈ 1.2k 面，
   * 默认 48×32 ≈ 3k 面），单颗比资源包的 5k 面更省。
   */
  private static _poolBallGeometry: SphereGeometry | undefined
  private static getPoolBallGeometry(): SphereGeometry {
    let g = this._poolBallGeometry
    if (!g) {
      const lod = Session.getLod()
      const ws = lod <= 1 ? 32 : 48
      const hs = lod <= 1 ? 20 : 32
      g = new SphereGeometry(R, ws, hs)
      this._poolBallGeometry = g
    }
    return g
  }

  /**
   * v1.3.93：球的几何细分度。
   *
   * 修的问题：用户反馈「锯齿太多，球的锯齿也多」。根因是这里原先直接写
   * `Math.max(1, Session.getLod())` —— 把**画质档位原样**当作二十面体的
   * 细分度 detail 用。而 `IcosahedronGeometry(R, detail)` 的三角面数是
   * `20 * 4^detail`，档位每降一级，面数直接砍到 1/4：
   *
   *   detail=1 →    80 面   ← 画质档 0/1
   *   detail=2 →   320 面
   *   detail=3 →  1280 面   ← 默认档
   *   detail=4 →  5120 面
   *   detail=5 → 20480 面
   *
   * 80 面的球，轮廓是肉眼可辨的多边形；1280 面在中远距离仍见棱角。MSAA
   * 只能抗**边缘走样**，抗不了**几何本身的多边形折线**——这就是为什么
   * 用户觉得「画质调了也没用」。
   *
   * 修法：细分度与画质档解耦，改为「保底 2，高画质档逐级加」：
   *   档 0/1 → detail 2（  320 面，低端机护栏，比原来 ×4）
   *   档 2/3 → detail 3（ 1280 面，默认档持平，但关掉了 flatShading，净收益）
   *   档 4   → detail 4（ 5120 面，比原来持平）
   *   档 5   → detail 5（20480 面，仅最高档）
   *
   * 注意 detail 不能无脑拉满：这是**静态共享几何**（`_ballGeometry` 全局
   * 一份，所有球复用），但在台 16 颗球 × 61440 顶点 ≈ 百万级顶点，手机
   * 上会明显掉帧。所以档位越高给得越保守，且**最高档才给 detail 5**——
   * 中间档直接从 1280 跳到 20480（×16）是没有意义的陡坡。
   */
  private static ballGeometryDetail(): number {
    const lod = Session.getLod()
    if (lod <= 1) return 2
    if (lod <= 3) return 3
    if (lod === 4) return 4
    return 5
  }

  /** v2.11.2：供 Table 的实例化阴影复用同一份几何体 / 材质。 */
  static shadowGeometry(): PlaneGeometry {
    return BallMesh.getShadowGeometry()
  }

  static shadowMaterial(): MeshBasicMaterial {
    return BallMesh.getShadowMaterial()
  }

  /** 投影方向：与室内方向光（indoorDir.position = 0.75,-0.85,0.55）一致，
   *  光线从 +x/-y 射向原点，影子朝 -x/+y 拖出。 */
  private static readonly SHADOW_ANGLE = Math.atan2(0.85, -0.75)

  private static getShadowGeometry(): PlaneGeometry {
    let g = this._shadowGeometry
    if (!g) {
      /**
       * v2.11.4（球影重做）：从「以球心为中心的圆盘」改成「有方向的软投影贴片」。
       *
       * 旧实现是半径 1.15R 的圆盘贴图，中心最黑、四周各向同性 —— 斜视角下
       * 球底一圈都是深色晕，看起来像球下面垫了块黑贴纸（用户反馈「阴影投射
       * 很假」）。真实台呢上的球影是：紧贴接触点最实，朝背光方向拉出短而柔的
       * 尾巴，受光侧几乎干净。
       *
       * 现用 3.0R × 2.4R 的平面贴片，接触点放在局部原点：
       *   - 贴片长轴 (+X) 对准背光方向，长 1.9R 做柔和拖尾；
       *   - 受光侧 (-X) 只留 1.1R，梯度收紧（0.42R）；
       *   - 横向 (±Y) 0.82R，保证球左右两侧仍有收口。
       * 贴图 alpha 为各向异性高斯 × 边界淡出，四边严格归零，不会有硬切边。
       */
      const W = 3.0 * R
      const H = 2.4 * R
      const offX = 0.4 * R // 接触点距贴片中心 +0.4R：受光侧 1.1R / 背光侧 1.9R
      g = new PlaneGeometry(W, H)
      g.translate(offX, 0, 0)
      g.rotateZ(BallMesh.SHADOW_ANGLE)
      g.translate(0, 0, -R * 0.985)
      this._shadowGeometry = g
    }
    return g
  }

  /**
   * 径向渐变接触阴影贴图：中心不透明 → 边缘全透明。
   *
   * 旧实现是一块 0.55 不透明的纯色圆盘，边缘是硬切边，近看像贴了一张
   * 深色圆片；换成径向衰减后，球底接触处最实、外圈自然淡出，接近真实
   * 台呢上的环境遮蔽/软投影（ShootersPool 那种「球被压在台呢上」的观感）。
   * 用 DataTexture 而非 canvas，避免离屏/无 2D canvas 环境下创建失败。
   */
  private static getShadowTexture(): DataTexture {
    let t = this._shadowTexture
    if (!t) {
      const size = 64
      const data = new Uint8Array(size * size * 4)
      const W = 3.0 * R
      const H = 2.4 * R
      const offX = 0.4 * R
      const sxLit = 0.42 * R
      const sxShadow = 1.0 * R
      const sy = 0.82 * R
      const clamp01 = (v: number) => Math.max(0, Math.min(1, v))
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const u = (x + 0.5) / size
          const v = (y + 0.5) / size
          // 贴片局部坐标：接触点在原点，+X 为背光拖尾方向
          const lx = (u - 0.5) * W + offX
          const ly = (v - 0.5) * H
          const sx = lx < 0 ? sxLit : sxShadow
          let alpha = Math.exp(
            -(lx * lx) / (2 * sx * sx) - (ly * ly) / (2 * sy * sy)
          )
          // 贴片边界淡出，保证纹理在 UV 四边严格归零（无可见直边）
          const fadeX = clamp01(
            Math.min((lx + 1.1 * R) / (0.4 * R), (1.9 * R - lx) / (0.4 * R))
          )
          const fadeY = clamp01(
            Math.min((ly + 1.2 * R) / (0.35 * R), (1.2 * R - ly) / (0.35 * R))
          )
          alpha *= fadeX * fadeY
          const i = (y * size + x) * 4
          data[i] = 0
          data[i + 1] = 0
          data[i + 2] = 0
          data[i + 3] = Math.round(clamp01(alpha) * 255)
        }
      }
      t = new DataTexture(data, size, size, RGBAFormat)
      t.magFilter = LinearFilter
      t.minFilter = LinearFilter
      t.needsUpdate = true
      this._shadowTexture = t
    }
    return t
  }

  private static getShadowMaterial(): MeshBasicMaterial {
    let m = this._shadowMaterial
    if (!m) {
      // v1.7.0：新台呢更亮，原来的不透明深蓝圆盘像一块硬色斑。
      // 改成半透明中性黑（略偏冷），保留「接地」而不抢视觉。
      // v2.9.0：叠加径向渐变贴图（alpha 通道）→ 软边接触阴影。
      // v2.11.4：带方向拖尾后不再需要靠高不透明度压边，0.50 + 贴图梯度
      // 让接触点实、拖尾柔和，斜视角下不再像一圈黑晕。
      m = new MeshBasicMaterial({
        color: 0x0b100c,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        map: this.getShadowTexture(),
      })
      this._shadowMaterial = m
    }
    return m
  }

  mesh!: Mesh
  shadow!: Mesh
  /** v2.11.2：合入上游实例化球影 —— 挂接后阴影写入共享 InstancedMesh 的槽位。 */
  shadows?: BallShadows
  shadowSlot = -1
  /** 接触阴影是否应当可见（隐藏球 / 户外真实阴影模式下为 false）。 */
  private shadowVisible = true
  spinAxisArrow!: ArrowHelper
  trace!: Trace
  color: Color
  private ghosts: Line[] = []

  freezeTrace(scene: Scene) {
    const count = this.trace.geometry.drawRange.count
    if (count > 1) {
      const ghost = this.trace.freeze()
      this.ghosts.push(ghost)
      scene.add(ghost)
    }
  }

  clearGhosts(scene: Scene) {
    this.ghosts.forEach((g) => scene.remove(g))
    this.ghosts = []
  }
  constructor(
    color: number | string | Color,
    label?: number,
    appearance?: BallAppearance
  ) {
    this.color = new Color(color)
    this.initColor = this.color
    this.initLabel = label
    this.initAppearance = appearance
    this.initialiseMesh()
  }

  /** 构造参数快照：画质档位变更后据此原地重建几何与材质（见 applyQuality）。 */
  private readonly initColor: Color
  private readonly initLabel?: number
  private readonly initAppearance?: BallAppearance

  /** 挂接共享实例化阴影，成功返回 true（容量满时返回 false 走单球 Mesh 兜底）。 */
  attachShadows(shadows: BallShadows): boolean {
    const slot = shadows.allocate()
    if (slot < 0) return false
    this.shadows = shadows
    this.shadowSlot = slot
    // 共享模式下单球 Mesh 永远不进场景，避免重复绘制
    this.shadow.visible = false
    if (this.shadowVisible) shadows.setSlot(slot, this.mesh.position)
    else shadows.hideSlot(slot)
    return true
  }

  /**
   * 切换接触阴影显隐。共享实例化模式写槽位矩阵（缩放到 0 隐藏），
   * 未挂接时回退到单球 Mesh 的 visible。
   */
  setShadowVisible(visible: boolean): void {
    this.shadowVisible = visible
    if (this.shadows && this.shadowSlot >= 0) {
      if (visible) this.shadows.setSlot(this.shadowSlot, this.mesh.position)
      else this.shadows.hideSlot(this.shadowSlot)
    } else if (this.shadow) {
      this.shadow.visible = visible
    }
  }

  updateAll(ball: Ball, t: number) {
    // v2.1.10：球进洞（State.InPocket）或刚开始下落（State.Falling）后立刻隐藏
    // mesh 与接触阴影，不再残留在袋口可见。下落过程统一交给 BallReturn 代理球
    // 做一次连续下落，避免「物理球掉一半 → 隐藏 → 代理球从袋口重新掉一次」。
    // 复位：若球被重新摆回台面，则恢复可见。
    if (ball.state === State.InPocket || ball.state === State.Falling) {
      this.mesh.visible = false
      this.setShadowVisible(false)
      return
    }
    /**
     * v1.5.4（#71 跳球「另一个白球」修复）：飞出台面的球不再渲染。
     *
     * 病灶：跳球（扎杆/大仰角）白球飞越库边的一瞬间，table.checkOffTable
     * 会把 pos **瞬移**夹回库线内侧并 z 归零停球 —— 渲染层照常画，于是
     * 用户看到「白球跳出去，马上有另一个白球放在库边」：其实是同一颗球
     * 在一帧内从空中跳到了库边，观感极其诡异。
     *
     * 现在：offTable 的球与进袋球同样处理 —— 隐藏。视觉语义变成
     * 「球飞出了台面（离开视野）」，一杆结算后由规则层重新放置
     * （自由球/respot）时恢复显示。数据层的夹回 + 停球逻辑保持不变
     * （那是防卡死的关键，见 table.checkOffTable 注释）。
     */
    if (ball.offTable) {
      this.mesh.visible = false
      this.setShadowVisible(false)
      return
    }
    /**
     * v1.14.0（「球卡在集球通道里」修复）：一旦球心沉到台布平面以下
     * （z < -0.5R），就当它已经进袋，立刻停止渲染。
     *
     * 病灶：`Pocket.updateFall` 把落袋球夹在 restingDepth（= -3R - R*id/4，
     * 恰好是球桌模型「金色集球轨道」的高度）缓慢下沉，要再掉 1 个半径才
     * 转 InPocket。这段过渡里球是**可见**的 —— 于是玩家看到几颗球明晃晃地
     * 停在集球轨道上不再动，像「卡在通道里」。
     *
     * 这里只在渲染层兜底（物理一行不动，避免影响进袋判定/规则结算）：
     * 台面上球 z 恒为 0、跳球 z > 0，只有落袋才会出现负 z，
     * 所以此判据不会误伤正常球。复位/摆自由球时 z 归零，可见性自动恢复。
     */
    if (ball.pos.z < -0.5 * R) {
      this.mesh.visible = false
      this.setShadowVisible(false)
      return
    }
    if (!this.mesh.visible) this.mesh.visible = true
    if (!this.shadowVisible) this.setShadowVisible(true)

    const isStationary = ball.state === State.Stationary
    const positionChanged = !this.mesh.position.equals(ball.pos)
    if (isStationary && !positionChanged) {
      return
    }

    this.updatePosition(ball.pos)
    if (this.spinAxisArrow.visible) {
      this.updateArrows(ball.pos, ball.rvel, ball.state)
    }
    if (ball.rvel.lengthSq() !== 0) {
      this.updateRotation(ball.rvel, t)
      this.trace.addTrace(ball.pos, ball.vel)
    }
  }

  updatePosition(pos: Vector3) {
    this.mesh.position.copy(pos)
    if (this.shadows && this.shadowSlot >= 0) {
      this.shadows.setSlot(this.shadowSlot, pos)
    } else {
      this.shadow.position.copy(pos)
    }
  }

  readonly m = new Matrix4()

  updateRotation(rvel: Vector3, t: number) {
    const angle = rvel.length() * t
    this.mesh.rotateOnWorldAxis(norm(rvel), angle)
  }

  updateArrows(pos: Vector3, rvel: Vector3, state: State) {
    this.spinAxisArrow.setLength(R + (R * rvel.length()) / 2, R, R)
    this.spinAxisArrow.position.copy(pos)
    this.spinAxisArrow.setDirection(norm(rvel))
    if (state == State.Rolling) {
      this.spinAxisArrow.setColor(0xcc0000)
    } else {
      this.spinAxisArrow.setColor(0x00cc00)
    }
  }

  /**
   * 按当前画质档位挑选球体几何与材质。
   *
   * 抽成独立方法是为了支持「改档位后原地重建」（见 applyQuality）：几何细分度、
   * 接触阴影分段、材质类型都随档位变，但它们都是静态缓存的资源。
   */
  private buildGeometryAndMaterial(): {
    geometry: IcosahedronGeometry | SphereGeometry
    material: MeshPhongMaterial | MeshStandardMaterial | MeshPhysicalMaterial
  } {
    const color = this.initColor
    const label = this.initLabel
    const effectiveAppearance =
      this.initAppearance ?? (label === undefined ? "dotted" : "projected")

    /**
     * v1.7.0：中式八球 / 九球的 1~15 号球改用外部资源包贴图。
     *
     * - 1..15：equirect 号码贴图 + 清漆（MeshPhysicalMaterial）——
     *   比原来「投影贴图」清晰得多，且带真实条纹/号码排版；
     * - 母球（纯白）：同一球体几何 + 纯白清漆，**不使用**资源包里的
     *   ball_00（那是带红点的训练球，v1.3.85 玩家明确反馈过「母球长红斑」）；
     * - 斯诺克/三库的无号彩球（label === undefined）保持原路径，
     *   它们没有号码，靠球体本色区分。
     */
    const isPoolNumbered =
      typeof label === "number" && label >= 1 && label <= 15
    const isCue = color.getHex() === 0xffffff
    if (isPoolNumbered || (isCue && Settings.get().scene !== undefined)) {
      return {
        geometry: BallMesh.getPoolBallGeometry(),
        material: createPoolBallMaterial(isPoolNumbered ? label! : 0, color),
      }
    }

    if (effectiveAppearance === "dotted") {
      /**
       * 缓存 key 必须带上「是否画点」。母球（无点）和同色系彩球（有点）
       * 若共用几何缓存，会出现「母球拿到彩球几何」的错配。
       */
      const isCueBall = color.getHex() === 0xffffff
      const key = isCueBall ? "cue" : color.getHex()
      let cached = BallMesh._dottedGeometryCache.get(key)
      if (!cached) {
        // v1.3.93：与 getBallGeometry 用同一套细分度（原先这里也直接拿
        // Session.getLod() 当 detail 用，低画质档同样出多边形棱角）。
        cached = new IcosahedronGeometry(R, BallMesh.ballGeometryDetail())
        // 母球纯白无标记；其余球用暗红点区分
        BallMesh.addDots(cached, color, isCueBall ? null : 0xaa2222)
        BallMesh._dottedGeometryCache.set(key, cached)
      }
      return {
        geometry: cached,
        material: BallMaterialFactory.createDottedMaterial(color),
      }
    }
    if (effectiveAppearance === "texturedDots") {
      return {
        geometry: BallMesh.getBallGeometry(),
        material: BallMaterialFactory.createTexturedDotsMaterial(color),
      }
    }
    if (label === undefined) {
      throw new Error("Projected ball material requires a label")
    }
    return {
      geometry: BallMesh.getBallGeometry(),
      material: BallMaterialFactory.createProjectedMaterial(label, color),
    }
  }

  initialiseMesh() {
    const { geometry, material } = this.buildGeometryAndMaterial()
    this.mesh = new Mesh(geometry, material)
    this.mesh.name = "ball"
    // Req 3：球体投射真实阴影（室内方向光/户外太阳光均可投影）。
    this.mesh.castShadow = true
    this.updateRotation(new Vector3().random(), 100)

    this.shadow = new Mesh(
      BallMesh.getShadowGeometry(),
      BallMesh.getShadowMaterial()
    )
    // 程序化接触阴影默认显示（户外场景才需要让位给真实太阳光阴影）
    this.shadow.visible = true
    this.spinAxisArrow = new ArrowHelper(up, zero, 2, 0x000000, 0.01, 0.01)
    this.spinAxisArrow.visible = false
    this.trace = new Trace(500, this.initColor)
  }

  /**
   * 画质档位变更后原地重建几何与材质（位置 / 朝向 / 可见性保持不变）。
   *
   * 前提：调用方已先执行 `BallMesh.resetQualityCaches()` 清掉按档位缓存的
   * 资源（否则这里拿到的仍是旧档位的几何与材质）。
   */
  applyQuality(): void {
    if (!this.mesh) return
    const { geometry, material } = this.buildGeometryAndMaterial()
    this.mesh.geometry = geometry
    this.mesh.material = material
    if (this.shadow) {
      this.shadow.geometry = BallMesh.getShadowGeometry()
    }
  }

  /**
   * 给「无贴图」球体刷顶点色：底色 + 可选的点标记。
   *
   * ⚠️ v1.3.85 修复「母球长红斑」。
   *
   * 病史：本函数原本无条件在 `[0, 96, 111, 156, 186, 195]` 这 6 个面上刷
   * 暗红 `0xaa2222`。但**母球（label === 0，color 0xffffff）也走 "dotted"
   * 分支** —— 它没有 label 判定，于是纯白母球被打上 6 块红斑，看起来像
   * 一颗掉色的旧球，而不是干净的白球。
   *
   * 修复：按球色判定。**纯白球不加点**（真实台球里母球本就是纯白无标），
   * 其余彩球保留点标记以区分花色。
   *
   * @param dotColor  点标记颜色；传 null 表示这颗球不加点
   */
  private static addDots(
    geometry: IcosahedronGeometry,
    baseColor: number | string | Color,
    dotColor: number | null
  ) {
    const count = geometry.attributes.position.count
    const color = new Color(baseColor)

    geometry.setAttribute(
      "color",
      new BufferAttribute(new Float32Array(count * 3), 3)
    )

    const verticies = geometry.attributes.color
    for (let i = 0; i < count / 3; i++) {
      BallMesh.colorVerticesForFace(
        i,
        verticies,
        BallMesh.scaleNoise(color.r),
        BallMesh.scaleNoise(color.g),
        BallMesh.scaleNoise(color.b)
      )
    }

    if (dotColor === null) {
      // 母球：纯白无点
      return
    }

    const red = new Color(dotColor)
    const dots = [0, 96, 111, 156, 186, 195]
    dots.forEach((i) => {
      BallMesh.colorVerticesForFace(i / 3, verticies, red.r, red.g, red.b)
    })
  }

  addToScene(scene: Scene) {
    scene.add(this.mesh)
    if (!this.shadows) scene.add(this.shadow)
    scene.add(this.spinAxisArrow)
    scene.add(this.trace.line)
  }

  /**
   * v2.0.0：自由训练删球时把网格从场景摘掉。
   * 与 addToScene 对称 —— mesh / 接触阴影 / 自旋箭头 / 轨迹线 / 冻结轨迹全部移除，
   * 否则删掉的球会留在画面上成为「幽灵球」。
   */
  removeFromScene(scene?: Scene) {
    if (!scene) return
    scene.remove(this.mesh)
    scene.remove(this.shadow)
    if (this.shadows && this.shadowSlot >= 0) {
      this.shadows.release(this.shadowSlot)
    }
    this.shadows = undefined
    this.shadowSlot = -1
    scene.remove(this.spinAxisArrow)
    scene.remove(this.trace.line)
    this.ghosts.forEach((g) => scene.remove(g))
    this.ghosts = []
  }

  private static colorVerticesForFace(
    face: number,
    verticies: { setXYZ(i: number, x: number, y: number, z: number): void },
    r: number,
    g: number,
    b: number
  ) {
    verticies.setXYZ(face * 3 + 0, r, g, b)
    verticies.setXYZ(face * 3 + 1, r, g, b)
    verticies.setXYZ(face * 3 + 2, r, g, b)
  }

  private static scaleNoise(v: number) {
    return (1 - Math.random() * 0.25) * v
  }
}
