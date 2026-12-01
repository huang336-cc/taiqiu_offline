import JSONCrush from "jsoncrush"
import { Settings } from "./settings"
import type { ReplayVisualSettings } from "../replay/ReplayTimeline"
import type { RecordedShot } from "../replay/LiveFrameRecorder"

export class ReplayEncoder {
  static fullyEncodeURI(uri: string): string {
    return encodeURIComponent(uri)
      .replace(/\(/g, "%28")
      .replace(/\)/g, "%29")
      .replace(/!/g, "%21")
      .replace(/\*/g, "%2A")
  }

  static crush(data: string): string {
    return JSONCrush.crush(data)
  }

  static createState(
    init: any,
    events: any[],
    start: number = 0,
    score: number = 0,
    wholeGame: boolean = false,
    players?: { player1: string; player2: string },
    tableSize?: number,
    /** v1.10.0：保存回放时的场景/外观设置，供回放时还原（需求5）。 */
    visualSettings?: ReplayVisualSettings,
    /**
     * v1.11.0 录像式回放：真实逐帧球位。与 shots 里的 AIM 事件按顺序一一对应。
     * 老数据无此字段时回放侧回退到物理重演。
     */
    recordedShots?: RecordedShot[]
  ) {
    const state: any = {
      init: init,
      shots: events,
      start: start,
      now: Date.now(),
      score: score,
      wholeGame: wholeGame,
      v: 1,
    }
    if (players) {
      state.players = players
    }
    if (tableSize !== undefined && tableSize !== 10) {
      state.tableSize = tableSize
    }
    // v1.10.0：写入录制时的视觉设置快照。仅在调用方显式传入时写入，
    // 老调用方/老数据不受影响。Settings 读取失败时回落空对象，绝不抛错。
    if (visualSettings && typeof visualSettings === "object") {
      state.settings = {
        scene: visualSettings.scene ?? "",
        skin: visualSettings.skin ?? "",
        cueTheme: visualSettings.cueTheme ?? "",
        tableSkin: visualSettings.tableSkin ?? "",
      }
    }
    // v1.11.0：写入真实逐帧球位录像（仅整局回放有意义；单杆/破局片段不写，
    // 避免体积膨胀，它们仍走物理重演）。
    if (wholeGame && Array.isArray(recordedShots) && recordedShots.length > 0) {
      state.recordedShots = recordedShots
    }
    return state
  }

  /** 采集当前视觉设置，供 createState 使用（集中一处，避免散落读取）。 */
  static currentVisualSettings(): ReplayVisualSettings {
    try {
      const s = Settings.get()
      return {
        scene: s.scene,
        skin: s.skin,
        cueTheme: s.cueTheme,
        tableSkin: s.tableSkin,
      }
    } catch {
      return {}
    }
  }
}
