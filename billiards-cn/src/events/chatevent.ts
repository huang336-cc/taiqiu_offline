import { GameEvent } from "./gameevent"
import { EventType } from "./eventtype"
import { Controller } from "../controller/controller"

export interface LineData {
  p1: { x: number; y: number }
  p2: { x: number; y: number }
  colour: string
}

export class ChatEvent extends GameEvent {
  sender: string | null
  message: string
  line?: LineData

  constructor(sender: string|null, message: string, line?: LineData) {
    super()
    this.sender = sender
    this.message = message
    this.line = line
    this.type = EventType.CHAT
  }

  applyToController(controller: Controller) {
    return controller.handleChat(this)
  }

  static fromJson(json: any) {
    return new ChatEvent(json.sender, json.message, json.line)
  }
}
