import { GameEvent } from "./gameevent"
import { EventType } from "./eventtype"
import { Controller } from "../controller/controller"

export class WatchEvent extends GameEvent {
  json: any

  constructor(json: any) {
    super()
    this.type = EventType.WATCHAIM
    this.json = json
  }

  applyToController(controller: Controller): Controller {
    return controller.handleWatch(this)
  }

  static fromJson(json: any) {
    const event = new WatchEvent(json)
    return event
  }
}
