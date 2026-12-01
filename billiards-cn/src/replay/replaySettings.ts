/**
 * v1.10.0 回放重写：录制时视觉设置的还原（需求5）。
 *
 * 回放时使用「保存该录像时」的场景/皮肤/球杆/球桌外观，而非观看者当前设置。
 * - 进入回放：若录像带 settings 快照，apply 到 3D 场景；同时内存覆盖 Settings，
 *   使渲染层（如 BallMesh 阴影读 Settings.get().scene）也按录制场景走。
 * - 退出回放：恢复观看者进入前的四项设置（内存 + 磁盘 + 3D 场景），绝不污染。
 * - 老录像无 settings：不 apply，沿用观看者当前设置（向后兼容）。
 */
import { Settings, type GameSettings } from "../utils/settings"
import type { ReplayVisualSettings } from "./ReplayTimeline"

type ApplyHost = {
  applyScene: (id: string) => void
  applySkin: (id: string) => void
  applyCueTheme: (id: string) => void
  applyTableSkin: (id: string) => void
}

/** 需要还原的四个视觉字段。 */
const VISUAL_KEYS: (keyof GameSettings)[] = ["scene", "skin", "cueTheme", "tableSkin"]

export class ReplaySettingsRestore {
  private readonly host: ApplyHost
  /** 进入回放前的观看者设置快照。 */
  private before: Pick<GameSettings, "scene" | "skin" | "cueTheme" | "tableSkin"> | null = null

  constructor(host: ApplyHost) {
    this.host = host
  }

  /** 进入回放：apply 录制设置。返回是否实际改动了设置。 */
  apply(saved: ReplayVisualSettings | undefined): boolean {
    const current = Settings.get()
    this.before = {
      scene: current.scene,
      skin: current.skin,
      cueTheme: current.cueTheme,
      tableSkin: current.tableSkin,
    }
    const patch: Partial<GameSettings> = {}
    if (saved?.scene) patch.scene = saved.scene
    if (saved?.skin) patch.skin = saved.skin
    if (saved?.cueTheme) patch.cueTheme = saved.cueTheme
    if (saved?.tableSkin) patch.tableSkin = saved.tableSkin
    if (Object.keys(patch).length === 0) return false

    // 内存覆盖（不写磁盘，避免污染观看者存档；退出时精确恢复）。
    Settings.update(patch)
    this.applyToScene()
    return true
  }

  /**
   * 退出回放：恢复观看者设置（内存 + 磁盘 + 3D 场景）。
   * v1.17.8：skipSceneApply=true 时只恢复设置值、不把场景 apply 到 3D。
   * 用于「退出回放立即跳首页」路径——跳转前若把场景从录像场景切回观看者
   * 场景（如雪山），在页面销毁前的几帧里可见，表现为「闪一下雪山再回首页」。
   * 换局 / abort / retry 仍在同页继续对局，需保持默认（会 apply 场景）。
   */
  restore(skipSceneApply = false) {
    if (!this.before) return
    const patch: Partial<GameSettings> = { ...this.before }
    Settings.update(patch)
    if (!skipSceneApply) this.applyToScene()
    this.before = null
  }

  /** 把当前 Settings 的四项视觉设置应用到 3D 场景。 */
  private applyToScene() {
    const s = Settings.get()
    const safe = (fn: () => void) => {
      try {
        fn()
      } catch (e) {
        console.warn("[replay] apply visual setting failed:", (e as Error)?.message)
      }
    }
    safe(() => this.host.applyScene(s.scene))
    safe(() => this.host.applySkin(s.skin))
    safe(() => this.host.applyCueTheme(s.cueTheme))
    safe(() => this.host.applyTableSkin(s.tableSkin))
  }
}
