import { Container } from "../container/container"
import { Outcome } from "../model/outcome"
import { EventType } from "./eventtype"
import { HitEvent } from "./hitevent"
import { GameEvent } from "./gameevent"
import { LinkFormatter } from "../view/link-formatter"
import { ReplayEncoder } from "../utils/replay-encoder"
import { Session } from "../network/client/session"
import { TableConfig } from "../view/tableconfig"
import { RecordEntry } from "./recordentry"

export class Recorder {
  container: Container
  linkFormatter: LinkFormatter
  entries: RecordEntry[] = []
  start = Date.now()
  breakStart: number | undefined
  breakStartTime: number | undefined

  constructor(container: Container, linkFormatter: LinkFormatter) {
    this.container = container
    this.linkFormatter = linkFormatter
  }

  get shots(): GameEvent[] {
    return this.entries.map((e) => e.event)
  }

  get states(): number[][] {
    return this.entries.map((e) => e.state)
  }

  record(event: GameEvent, recordOrigin: "local" | "remote" = "local") {
    let recordedEvent = event
    if (event.type === EventType.HIT) {
      recordedEvent = this.recordHitEvent(event as HitEvent, recordOrigin)
    }

    // v1.10.2：SCORE 事件录制时，把真实 HUD 的双方进球球序列快照进去。
    // 回放的物理预演落袋结果会漂移（实测正常游戏进 9 球、预演只落袋 4 球），
    // 所以彩色比分栏必须以此刻 HUD 认定的真实进球为准 —— 与正常游戏同源。
    // 此时球已停、PlayShot.handleStationary 已更新过 HUD，序列是最新的。
    if (event.type === EventType.SCORE) {
      try {
        const seq = this.container.hud.exportPocketedSequence(this.container.table)
        ;(recordedEvent as any).p1Balls = seq.p1
        ;(recordedEvent as any).p2Balls = seq.p2
      } catch {
        /* HUD/table 不可用时不阻塞录制；回放侧回退到物理 potMarkers */
      }
    }

    if (
      event.type === EventType.HIT ||
      event.type === EventType.RERACK ||
      event.type === EventType.PLACEBALL ||
      event.type === EventType.SCORE
    ) {
      this.entries.push({
        state: this.container.table.shortSerialise(),
        event: recordedEvent,
        pots: 0,
        isPartOfBreak: false,
        time: Date.now(),
      })
    }
  }

  /**
   * v2.1.7：把本杆结算结果（犯规原因）回填到刚录制的那一杆 AIM 事件上，
   * 供回放导出做分析。只改内存对象，不额外发网络事件、不影响对局行为。
   */
  annotateLastShot(foulReason: string | null) {
    for (let i = this.entries.length - 1; i >= 0; i--) {
      const ev: any = this.entries[i]?.event
      if (!ev) continue
      if (ev.type === EventType.AIM || ev.type === EventType.HIT) {
        try {
          ev.foulReason = foulReason ?? null
        } catch {
          /* 冻结对象等异常情况下忽略 */
        }
        return
      }
      if (ev.type === EventType.SCORE) continue
      return
    }
  }

  private recordHitEvent(hitEvent: HitEvent, recordOrigin: "local" | "remote") {
    const tablejson = hitEvent.tablejson
    // recordedAim is tablejson.aim which never contains stateCheck,
    // so recordings are inherently lean without explicit stripping
    const recordedAim = tablejson.aim ?? tablejson
    if (!recordedAim?.pos) {
      throw new Error("HitEvent missing aim position")
    }

    // v1.5.4（#70）：给每杆打「归属」标记，回放进度条的进球点据此分色
    // （蓝 = 保存者本人，红 = 对手/AI）。
    // 来源判定在 Container 侧完成：本地玩家的 HIT 由 sendEvent 直发（local），
    // 对手/电脑的 HIT 经 eventQueue 中继进来（remote）。只标记 remote ——
    // 缺省（无 ow 或 ow≠2）一律视为玩家杆，旧回放数据因此自然兼容。
    if (recordOrigin === "remote") {
      ;(recordedAim as { ow?: number }).ow = 2
    }
    return recordedAim
  }

  private findLastIndex(
    skipTypes: EventType[] = [EventType.RERACK, EventType.SCORE]
  ): number {
    let last = this.entries.length - 1
    while (last >= 0 && skipTypes.includes(this.entries[last].event.type)) {
      last--
    }
    return last
  }

  getPlayerNames(): { player1: string; player2: string } {
    const orderedNames = Session.getInstance().orderedNamesForHud()
    return {
      player1: orderedNames.p1Name || "玩家",
      player2: orderedNames.p2Name || "对手",
    }
  }

  wholeGame() {
    // v1.2.6 #233：回放必须「从开球开始」。
    // 偶发情况下 entries[0] 并非开球那一杆，而是开球前的引导事件
    // （如开球摆白球的 PLACEBALL、或上一局残留的 SCORE/RERACK），
    // 若直接以 entries[0] 为起点，回放会先从「摆球 / 记分」开始，
    // 而非真正的第一杆开球。这里以「第一条 HIT 事件」作为真正的起点：
    //   - init 用该 HIT 记录时桌子序列化的状态（即开球前的正确球局）；
    //   - events 从该 HIT 起向后切片（丢弃开球前的引导事件）。
    // 正常情况（entries[0] 就是开球 HIT）下 startIndex=0，行为与之前完全一致。
    const startIndex = this.entries.findIndex(
      (e) => e.event.type === EventType.HIT
    )
    const start = startIndex >= 0 ? startIndex : 0
    return ReplayEncoder.createState(
      this.entries[start]?.state,
      this.entries.slice(start).map((e) => e.event),
      this.start,
      Session.getInstance().myScore(),
      true,
      this.getPlayerNames(),

      this.getTableSize(),

      ReplayEncoder.currentVisualSettings(),
      this.recordedFrames()
    )
  }

  getWholeGameCompressed(): string {
    const game = this.wholeGame()
    const json = JSON.stringify(game)
    // v1.11.0：录像数据含 base64 大字符串，JSONCrush 对其压缩收益极低且
    // 耗时随长度平方增长（实测 27KB → 7.5 秒，多杆直接卡死页面）。base64 本身
    // 已紧凑，故含录像时直接返回原始 JSON —— 回放侧 parse() 会先试 JSON.parse，
    // 两种格式都兼容。无录像的老逻辑仍走 JSONCrush，保持数据体积与兼容性。
    if (Array.isArray(game.recordedShots) && game.recordedShots.length > 0) {
      return json
    }
    return ReplayEncoder.crush(json)
  }

  /** v1.11.0：取当前真实逐帧录像快照（供 wholeGame 写入回放数据）。 */
  recordedFrames() {
    return this.container.frameRecorder?.snapshot() ?? []
  }

  last() {
    return this.findLastIndex()
  }

  lastShot() {
    const last = this.last()
    if (last < 0) {
      return undefined
    }
    const entry = this.entries[last]
    const events: GameEvent[] = [entry.event]
    for (let i = last + 1; i < this.entries.length; i++) {
      if (this.entries[i].event.type === EventType.SCORE) {
        events.push(this.entries[i].event)
      }
    }
    return ReplayEncoder.createState(
      entry.state,
      events,
      0,
      0,
      false,
      this.getPlayerNames(),

      this.getTableSize(),

      ReplayEncoder.currentVisualSettings()
    )
  }

  currentBreak() {
    if (this.breakStart !== undefined) {
      const breakEntries = this.entries.slice(this.breakStart)
      return ReplayEncoder.createState(
        this.entries[this.breakStart].state,
        breakEntries.map((e) => e.event),
        this.breakStartTime,
        this.container.rules.previousBreak,
        false,
        this.getPlayerNames(),

        this.getTableSize(),

        ReplayEncoder.currentVisualSettings()
      )
    }
    return undefined
  }

  updateBreak(
    outcome: Outcome[],
    isPartOfBreak: boolean,
    isEndOfGame: boolean
  ) {
    const potCount = Outcome.potCount(outcome)
    const lastIndex = this.last()
    if (lastIndex >= 0) {
      this.entries[lastIndex].pots = potCount
      this.entries[lastIndex].isPartOfBreak = isPartOfBreak
    }

    if (!isPartOfBreak) {
      this.addBreakToTray(isEndOfGame)
    }

    this.addShotToTray(
      isPartOfBreak || isEndOfGame,
      potCount,
      Outcome.pots(outcome)
    )

    if (isEndOfGame) {
      this.addBreakToTray(isEndOfGame)
    }

    if (!isPartOfBreak) {
      this.breakStart = undefined
      return
    }

    if (this.breakStart === undefined) {
      this.breakStart = lastIndex
      this.breakStartTime = Date.now()
    }
  }

  addShotToTray(isPartOfBreak: boolean, potCount: number, balls: any[]) {
    const lastShot = this.lastShot()
    if (lastShot) {
      this.container.ballTray.addShot(isPartOfBreak, potCount, balls, lastShot)
    }
  }

  addBreakToTray(includeLastShot: boolean) {
    const currentBreak = this.currentBreak()
    if (!currentBreak) {
      return
    }

    const breakScore =
      this.container.rules.currentBreak === 0
        ? this.container.rules.previousBreak
        : this.container.rules.currentBreak

    if (includeLastShot) {
      this.container.ballTray.addBreak(currentBreak, breakScore)
      return
    }

    const trimmedShots = (currentBreak.shots as GameEvent[]).slice()
    while (
      trimmedShots.length > 0 &&
      (trimmedShots[trimmedShots.length - 1].type === EventType.SCORE ||
        trimmedShots[trimmedShots.length - 1].type === EventType.RERACK)
    ) {
      trimmedShots.pop()
    }

    if (trimmedShots.length === 0) {
      return
    }

    const trimmedBreak = {
      ...currentBreak,
      shots: trimmedShots,
    }
    this.container.ballTray.addBreak(trimmedBreak, breakScore)
  }

  wholeGameLink() {
    this.linkFormatter.wholeGameLink(this.wholeGame())
  }

  getPastShots(
    n: number,
    skipTypes: EventType[] = [EventType.RERACK, EventType.SCORE]
  ) {
    const shots: RecordEntry[] = []

    for (let i = this.entries.length - 1; i >= 0 && shots.length < n; i--) {
      if (!skipTypes.includes(this.entries[i].event.type)) {
        shots.unshift(this.entries[i])
      }
    }

    return shots
  }

  /**
   * v1.3.59：改用 TableConfig 读取，带上当前玩法名。
   *
   * 此前这里独立于 TableConfig 自己解析 URL、写死默认 10。斯诺克默认尺寸改成
   * 12 之后，若此处仍返回 10，回放状态里记录的 tableSize 会与实际建表尺寸不符，
   * 载入回放时会用错误的尺寸重建台面。
   */
  private getTableSize(): number {
    return TableConfig.tableSizeFromUrl(this.container?.rules?.rulename)
  }
}
