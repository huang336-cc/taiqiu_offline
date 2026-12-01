import { BeginEvent, Controller } from "./controller"
import { Init } from "./init"
import { Container } from "../container/container"
import { MatchResult, MatchResultHelper } from "../network/client/matchresult"
import { Session } from "../network/client/session"
import { BreakEvent } from "../events/breakevent"
import { Replay } from "./replay"

export class End extends Controller {
  override get name(): string {
    return "End"
  }

  private readonly result?: MatchResult

  constructor(container: Container, result?: MatchResult) {
    super(container)
    this.result = result
  }

  override onFirst(): void {
    const isDiagram = this.container.id === "diagram"
    this.container.view.camera.forceMode(
      isDiagram
        ? this.container.view.camera.topView
        : this.container.view.camera.orbitView
    )
    this.container.menu?.setConcedeVisible(false)
    console.log("result:", this.result)
    if (isDiagram) {
      return
    }
    if (
      this.result &&
      this.container.scoreReporter &&
      (MatchResultHelper.isWinner(this.result) ||
        this.container.isSinglePlayer ||
        Session.isBotMode())
    ) {
      if (!this.result.replayData) {
        try {
          // v1.13.0：对局结束时走与「保存回放」相同的受保护路径。
          // 旧实现这里直接 JSON.stringify + ReplayEncoder.crush()，而 v1.11.0 起
          // wholeGame() 已含逐帧录像 recordedShots（base64 大字符串），JSONCrush
          // 对其压缩耗时随长度平方增长（实测单杆 27KB→7.5s，整局数分钟直接卡死页面）。
          // getWholeGameCompressed() 内部已对含录像数据跳过 crush，故复用之。
          this.result.replayData = this.container.recorder.getWholeGameCompressed()
        } catch (e) {
          console.error("Failed to encode replay data", e)
        }
      }
      this.container.scoreReporter.submitMatchResult(this.result)
    }
    this.container.lobbyIndicator.setTableId(undefined)
    console.log("table id cleared")

    const wasBotWin = !this.result && Session.isBotMode()
    if (wasBotWin) {
      return
    }

    if (!this.result || MatchResultHelper.isWinner(this.result)) {
      this.container.particles.initParticles(this.container.view.scene)
    }

    const highBreaks = MatchResultHelper.getHighBreaks(this.container)
    this.container.notification?.updateHighBreaks(highBreaks)

    if (
      Session.isSpeedrunMode() &&
      this.result &&
      MatchResultHelper.isWinner(this.result)
    ) {
      const gameState = this.container.recorder.wholeGame()
      const replayUrl = this.container.linkFormatter.getReplayUri(gameState)
      globalThis.parent?.postMessage(
        {
          type: "speedrun-result",
          status: "complete",
          matchResult: this.result,
          replayUrl,
        },
        "*"
      )
    }
  }

  override handleBegin(_: BeginEvent): Controller {
    this.container.particles.dispose()
    return new Init(this.container)
  }

  override handleBreak(event: BreakEvent): Controller {
    if (event.init) {
      this.container.table.updateFromShortSerialised(event.init)
      return new Replay(
        this.container,
        event.init,
        event.shots,
        false,
        1000,
        event.diagram
      )
    }
    return this
  }
}
