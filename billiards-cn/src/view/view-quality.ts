import { Color, Vector3 } from "three"
import { Session } from "../network/client/session"
import { refreshPixelRatio, anisotropyForLod } from "../utils/webgl"
import { BallMesh } from "./ballmesh"
import { ViewBase } from "./view-base"

/** 画质档位、阴影按需刷新与场景布景遮罩（v2.6.3 从 view.ts 拆出）。 */
export class ViewQualityBase extends ViewBase {
  protected renderPending = false

  /** 请求下一帧重绘一次（场景切换 / 布景就绪 / 画质变更后画面已变化）。 */
  requestRender(): void {
    this.renderPending = true
  }

  /** 容器每帧调用一次：取走「需要立即重绘」的请求。 */
  consumeRenderRequest(): boolean {
    const pending = this.renderPending
    this.renderPending = false
    return pending
  }

  // ── 场景布景遮罩（消除 GLB 异步到达时房间「凭空出现」） ──────────────
  protected sceneMask: HTMLDivElement | null = null
  protected pendingSceneId: string | null = null
  protected sceneMaskShownAt = 0
  protected sceneMaskToken = 0
  /** 当前生效的场景 id 与「布景就绪后是否已补刷阴影图」（v2.9.0）。 */
  protected activeSceneId = ""
  protected envShadowSynced = false
  /** 布景迟迟不到时的兜底：最多盖 3 秒就必须放行，绝不能永久遮住画面。 */
  static readonly SCENE_MASK_TIMEOUT_MS = 3000

  protected showSceneMask(sceneId: string, color: number): void {
    this.pendingSceneId = sceneId
    this.sceneMaskShownAt = performance.now()
    this.sceneMaskToken++
    if (!this.sceneMask) {
      const el = document.createElement("div")
      el.setAttribute("aria-hidden", "true")
      el.style.cssText =
        "position:fixed;inset:0;z-index:99999;pointer-events:none;" +
        "opacity:1;transition:opacity .35s ease;"
      document.body.appendChild(el)
      this.sceneMask = el
    }
    this.sceneMask.style.background = "#" + new Color(color).getHexString()
    this.sceneMask.style.opacity = "1"
  }

  protected hideSceneMask(): void {
    this.pendingSceneId = null
    const el = this.sceneMask
    if (!el) return
    el.style.opacity = "0"
    const token = ++this.sceneMaskToken
    setTimeout(() => {
      if (this.sceneMaskToken === token && this.sceneMask === el) {
        el.remove()
        this.sceneMask = null
      }
    }, 400)
  }

  /**
   * 画质档位变更后当场生效（无需重开对局）。
   *
   * 覆盖除 MSAA 外的全部杠杆：阴影图尺寸、吊灯是否投影、各向异性、渲染像素比、
   * 球体几何细分与材质。MSAA 是上下文属性，只能在创建渲染器时决定（见
   * utils/webgl.ts），改档后需重开对局才生效。
   */
  applyQuality(): void {
    const lod = Session.getLod()
    this.applyShadowQuality(lod)
    this.applyTextureAnisotropy(anisotropyForLod(lod))
    if (this.indoorTable) this.indoorTable.castShadow = lod >= 2
    if (this.renderer) {
      refreshPixelRatio(this.renderer, this.windowWidth, this.windowHeight)
      this.renderer.shadowMap.needsUpdate = true
    }
    // 球体几何/材质按档位缓存，必须先清缓存再逐颗重建（见 BallMesh）
    BallMesh.resetQualityCaches()
    this.table?.balls?.forEach((b: any) => b.ballmesh?.applyQuality?.())
    // 共享实例化阴影持有旧几何体（已被 resetQualityCaches 释放），换上新档位的
    const ballShadows = (this.table as any)?.ballShadows
    if (ballShadows) ballShadows.mesh.geometry = BallMesh.shadowGeometry()
    this.requestRender()
  }

  /** 阴影图尺寸按档位：低档 512²（省填充率）、中档 1024²、高档 2048²。 */
  protected applyShadowQuality(lod: number): void {
    const size = lod <= 1 ? 512 : lod <= 3 ? 1024 : 2048
    for (const light of [this.sun, this.indoorDir, this.indoorTable]) {
      if (!light) continue
      const shadow = light.shadow
      if (shadow.mapSize.x === size && shadow.mapSize.y === size) continue
      shadow.mapSize.set(size, size)
      // 尺寸改了必须丢掉旧渲染目标，否则 three 会继续沿用旧尺寸的阴影图
      shadow.map?.dispose()
      shadow.map = null
    }
  }

  /** 材质上参与采样的贴图槽位（各向异性统一按档位设置）。 */
  static readonly TEXTURE_SLOTS = [
    "map",
    "normalMap",
    "roughnessMap",
    "metalnessMap",
    "emissiveMap",
    "aoMap",
    "alphaMap",
    "bumpMap",
    "specularMap",
    "clearcoatMap",
    "clearcoatNormalMap",
    "clearcoatRoughnessMap",
  ]

  protected applyTextureAnisotropy(aniso: number): void {
    const seen = new Set<unknown>()
    this.scene.traverse((obj: any) => {
      const mats = obj?.material
      if (!mats) return
      for (const m of Array.isArray(mats) ? mats : [mats]) {
        for (const slot of ViewQualityBase.TEXTURE_SLOTS) {
          const tex = m?.[slot]
          if (!tex || tex.isTexture !== true || seen.has(tex)) continue
          seen.add(tex)
          if (tex.anisotropy === aniso) continue
          tex.anisotropy = aniso
          tex.needsUpdate = true
        }
      }
    })
  }

  // ── 阴影按需刷新（配合 shadowMap.autoUpdate=false） ──────────────────
  protected shadowTick = 0
  protected shadowSkipped = false
  protected readonly shadowPosCache: Vector3[] = []

  /**
   * 决定本帧是否重画阴影图。
   *
   * 规则：
   *  1. 球位/球杆都没变 → 完全跳过 shadow pass（静止瞄准期间省掉整段开销）；
   *  2. 有变化时按**最大球速**自适应隔帧：高速（>1.5 m/s）与出杆动画每帧刷新，
   *     中速隔 1 帧、慢速隔 2 帧 —— 慢球一帧只挪几毫米，阴影晚一两帧追上来
   *     肉眼不可辨，却能省掉大量阴影 pass；
   *  3. 隔帧跳过期间置 `shadowSkipped`，球停下后必须补一帧把阴影落到最终位置。
   *
   * 旧实现只看 `!allStationary() || hittingAnimation`：球被摆位/复位（静止状态下
   * 位置变化）时阴影不会跟着走，杆影也会残留在旧位置。
   */
  protected updateShadowMap(): void {
    const renderer = this.renderer
    if (!renderer || !renderer.shadowMap.enabled) return
    const balls = this.table?.balls ?? []
    let moved = false
    let maxSpeedSq = 0
    for (let i = 0; i < balls.length; i++) {
      const b = balls[i]
      const cached = this.shadowPosCache[i]
      if (!cached) {
        this.shadowPosCache[i] = b.pos.clone()
        moved = true
      } else if (cached.distanceToSquared(b.pos) > 1e-10) {
        cached.copy(b.pos)
        moved = true
      }
      const vSq = b.vel.lengthSq()
      if (vSq > maxSpeedSq) maxSpeedSq = vSq
    }
    const cueAnimating = !!this.table?.cue?.hittingAnimation
    if (!moved && !cueAnimating && !this.shadowSkipped) return
    let interval = 1
    if (!cueAnimating) {
      const speed = Math.sqrt(maxSpeedSq)
      interval = speed > 1.5 ? 1 : speed > 0.4 ? 2 : 3
    }
    this.shadowTick++
    if (interval > 1 && this.shadowTick % interval !== 0) {
      this.shadowSkipped = true
      return
    }
    this.shadowSkipped = false
    this.shadowTick = 0
    renderer.shadowMap.needsUpdate = true
  }
}
