import { Controller } from "../controller/controller"
import { EventType } from "./eventtype"
import { GameEvent } from "./gameevent"

export class ScoreEvent extends GameEvent {
  constructor(
    readonly p1: number,
    readonly p2: number,
    readonly b: number,
    readonly active: 0 | 1 | 2 = 0,
    readonly p1type?: number,
    /** v1.10.2：录制时 HUD 快照的双方进球球序列（回放彩色比分栏数据源）。 */
    readonly p1Balls?: Array<{ label: number; color: string; striped: boolean }>,
    readonly p2Balls?: Array<{ label: number; color: string; striped: boolean }>
  ) {
    super()
    this.type = EventType.SCORE
  }

  applyToController(controller: Controller): Controller {
    return controller.handleScore(this)
  }

  static fromJson(json: any): ScoreEvent {
    return new ScoreEvent(
      json.p1,
      json.p2,
      json.b,
      json.active ?? 0,
      json.p1type,
      json.p1Balls,
      json.p2Balls
    )
  }
}
