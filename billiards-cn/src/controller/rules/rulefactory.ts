import { NineBall } from "./nineball"
import { EightBall } from "./eightball"
import { Rules } from "./rules"
import { Snooker } from "./snooker"
import { ThreeCushion } from "./threecushion"
import { Drill } from "./drill"
import { Sagu } from "./sagu"
import { FreeTraining } from "./freetraining"
import { Container } from "../../container/container"

export class RuleFactory {
  static create(ruletype: string|undefined, container: Container): Rules {
    switch (ruletype) {
      // v2.0.0：独牙改为自由训练。旧链接/旧存档里的 duya 仍然可用，
      // 一律走训练模式（duya.ts 保留是因为 boteventhandler 仍引用它的静态钩子）。
      case "freetraining":
      case "duya":
        return new FreeTraining(container)
      case "threecushion":
        return new ThreeCushion(container)
      case "sagu":
        return new Sagu(container)
      case "threecushion-drill":
        return new Drill(container)
      case "eightball":
        return new EightBall(container)
      case "snooker":
        return new Snooker(container)
      default:
        return new NineBall(container)
    }
  }
}
