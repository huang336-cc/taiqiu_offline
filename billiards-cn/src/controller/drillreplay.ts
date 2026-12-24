import { Replay } from "./replay"
import { GameEvent } from "../events/gameevent"
import { Container } from "../container/container"

/**
 * 练习模式单杆回放。
 *
 * v2.4.7：旧实现覆盖 handleStationary 并引用早已随查表回放重写删除的
 * playNextShot/private timer，既无法通过类型检查、真触发也会抛错。
 * 现在完全复用 Replay 的时间轴查表播放（构造时即渲染首帧），只保留
 * 练习模式要求的俯视机位。
 */
export class DrillReplay extends Replay {
  constructor(container: Container, preShotState: number[], shots: GameEvent[]) {
    super(container, preShotState, shots, false, 1500)
    container.view.camera.forceMode(container.view.camera.topView)
  }
}
