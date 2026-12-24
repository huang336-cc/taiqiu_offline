import { GameEvent } from "./gameevent"
import { EventType } from "./eventtype"
import { AimEvent, Controller } from "../controller/controller"
import { Vector3 } from "three"

export class HitEvent extends GameEvent {
  tablejson

  constructor(tablejson: { balls: { pos: Vector3; id: number }[]; aim: AimEvent }) {
    super()
    this.type = EventType.HIT
    this.tablejson = tablejson
  }

  applyToController(controller: Controller): Controller {
    return controller.handleHit(this)
  }

  static fromJson(json: any) {
    const event = new HitEvent(json.tablejson)
    return event
  }
}
