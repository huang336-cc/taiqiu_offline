import { Vector3 } from "three"
import { Container } from "../../container/container"
import { Aim } from "../../controller/aim"
import { Controller } from "../../controller/controller"
import { LayoutEditor } from "../../controller/layouteditor"
import { TrainingToolbar } from "../../view/trainingtoolbar"
import { Ball } from "../../model/ball"
import { Outcome } from "../../model/outcome"
import { Table } from "../../model/table"
import { Rack } from "../../utils/rack"
import { Rules } from "./rules"
import { TableGeometry } from "../../view/tablegeometry"
import { TableConfig } from "../../view/tableconfig"
import { respotOffTable } from "../../utils/offtable"

/**
 * 自由训练（Free Training · v2.0.0）
 * ----------------------------------------------------------------------------
 * 取代原「独牙」入口。定位是**摆球练球**，不是打比赛：
 *
 *   · 完全自由 —— 任意球都能打，不判犯规、不计分、不判胜负，永不终局
 *   · 纯单人   —— 没有电脑对手（大厅走 solo 跳转，不带 ?bot=）
 *   · 自由摆球 —— 开局进编辑态，可拖动 / 加球 / 删球 / 清空 / 存布局
 *   · 隐藏比分 —— 训练不计分，比分牌整块隐藏，让位给顶部工具条
 *
 * 与九球/独牙的本质区别：九球靠 `table.balls[9]` 这类**数组索引**认球，
 * 而训练模式会随时增删球，索引不再可靠 —— 所以这里一律按 `label` 查找，
 * 且所有「是否结束 / 是否犯规 / 得多少分」的判定恒为否。
 *
 * 开局默认只留母球（空台），玩家自己加球/摆球，或用「预设」一键摆好球型。
 */
export class FreeTraining implements Rules {
  readonly container: Container

  cueball!: Ball
  currentBreak = 0
  previousBreak = 0
  rulename = "freetraining"

  /** 与九球/八球共用 p8 桌型与球面资源。 */
  readonly asset = "models/p8.min.gltf"

  constructor(container: Container) {
    this.container = container
  }

  startTurn(): void {
    this.previousBreak = this.currentBreak
    this.currentBreak = 0
  }

  /** 训练模式没有「本杆必须打的目标球」。 */
  nextCandidateBall(_p1type?: number): Ball | undefined {
    return undefined
  }

  /**
   * 摆球位置：全桌任意位置（九球的开球线限制不适用于训练）。
   * 夹限到球心可达边界，避免球被摆到库边外。
   */
  placeBall(target?: Vector3): Vector3 {
    if (!target) {
      return new Vector3(-TableGeometry.tableX * 0.5, 0, 0)
    }
    return target
      .clone()
      .clamp(
        new Vector3(-TableGeometry.tableX, -TableGeometry.tableY),
        new Vector3(TableGeometry.tableX, TableGeometry.tableY)
      )
  }

  tableGeometry(): void {
    TableConfig.apply(
      this.rulename,
      TableConfig.tableSizeFromUrl(this.rulename)
    )
  }

  table(): Table {
    const table = new Table(this.rack())
    this.cueball = table.cueball
    return table
  }

  /**
   * 默认开局只留母球（v2.0.2）：自由训练是「自己摆球练球」，
   * 开局给一张空台 + 白球最干净，想要球型用「预设」或「加球」。
   */
  rack(): Ball[] {
    return [Rack.cueBall(Rack.spot)]
  }

  /**
   * 一杆打完永远回到瞄准，不判胜负、不换手、不结算。
   *
   * 引擎只在犯规分支里调 `respot()`，而训练模式不判犯规 —— 所以出界球与
   * 落袋母球必须在这里自己收拾，否则球会从画面上凭空消失。
   * 落袋的**目标球**故意留在袋里：玩家可以用「复位」一键回到保存的布局。
   */
  update(outcome: Outcome[]): Controller {
    this.restoreBalls(outcome)
    return new Aim(this.container)
  }

  private restoreBalls(outcome: Outcome[]): void {
    const table = this.container.table
    respotOffTable(table, outcome)

    const cueball = table.cueball
    if (!cueball.onTable() || cueball.offTable) {
      // 母球落袋/出界：放回本杆起始位置
      cueball.pos.copy(cueball.shotStart)
      cueball.setStationary()
      cueball.offTable = false
      cueball.wasAirborne = false
      cueball.updateMesh(0)
      table.cue?.moveTo(cueball.pos)
    }
  }

  handleGameEnd(_isWinner: boolean, _endSubtext?: string): Controller {
    return new Aim(this.container)
  }

  isPartOfBreak(_outcome: Outcome[]): boolean {
    return false
  }

  /** 永不终局。 */
  isEndOfGame(_outcome: Outcome[], _type?: number): boolean {
    return false
  }

  otherPlayersCueBall(): Ball {
    return this.cueball
  }

  secondToPlay(): void {
    // 训练模式没有先后手
  }

  allowsPlaceBall(): boolean {
    return true
  }

  /** 不判犯规。 */
  foulReason(_outcome: Outcome[], _type?: number): string | null {
    return null
  }

  /** 不计分。 */
  getAmountScored(_outcome: Outcome[]): number {
    return 0
  }

  /** 出界的球放回原位（否则渲染层会把它隐藏，看起来像凭空消失）。 */
  respot(outcome: Outcome[]): Ball[] {
    return respotOffTable(this.container.table, outcome)
  }

  /** 隐藏比分牌 —— 训练不计分，顶部让给工具条。 */
  hideScoreHud(): boolean {
    return true
  }

  /**
   * 跳过新手引导：引导会锁定全部控件（见 Tutorial.lockControls），
   * 训练模式一进来就要拖球，被锁住就完全没法用；引导内容（瞄准/击球）也不适用。
   */
  skipTutorial(): boolean {
    return true
  }

  /** 开局直接进编辑态，而不是九球那样的交互式摆白球。 */
  initialController(): Controller {
    // 工具条常驻（击球态也要能保存/复位），这里创建一次即可
    TrainingToolbar.ensure(this.container)
    return new LayoutEditor(this.container)
  }
}
