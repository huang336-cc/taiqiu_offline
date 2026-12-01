import { Container } from "../container/container"
import { ReplayEncoder } from "../utils/replay-encoder"

export class LinkFormatter {
  container: Container
  replayUrl: string = ""

  constructor(container: Container) {
    this.container = container
  }

  getReplayUri(state: any): string {
    const serialised = typeof state === "string" ? state : JSON.stringify(state)
    // v1.11.0：含真实录像时 base64 已紧凑，JSONCrush 收益极低且极慢，跳过。
    const hasFrames = !!state && typeof state === "object" &&
      Array.isArray(state.recordedShots) && state.recordedShots.length > 0
    const compressed = hasFrames ? serialised : ReplayEncoder.crush(serialised)
    return `${this.replayUrl}${ReplayEncoder.fullyEncodeURI(compressed)}`
  }

  /**
   * 离线版没有在线排行榜，高分链接改为本地回放链接
   */
  getHiScoreUri(state: any, score: number): string {
    state.score = score
    return this.getReplayUri(state)
  }

  wholeGameLink(game: any) {
    this.container.ballTray.addGame(game)
  }
}
