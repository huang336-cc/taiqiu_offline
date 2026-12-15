import { id } from "../utils/dom"
import type { Table } from "../model/table"
import type { Ball } from "../model/ball"
import { Session } from "../network/client/session"
import { getSeries } from "../utils/series"

export class Hud {
  p1Element: HTMLElement | null
  p2Element: HTMLElement | null
  middleElement: HTMLElement | null
  breakElement: HTMLElement | null
  /** v1.2.6：v2 计分板——选手列容器 + 标签 + 已进球行 */
  private readonly p1PlayerEl: HTMLElement | null
  private readonly p2PlayerEl: HTMLElement | null
  private readonly p1LabelEl: HTMLElement | null
  private readonly p2LabelEl: HTMLElement | null
  /**
   * v2.0.26：对手难度胶囊（比分栏底部左侧）。
   * 难度文字（如「专业」/「Pro」）从对手名括号中拆出单独显示，
   * 使 #scP2Label 只保留「电脑/对手」主体，不再把「(专业)」挤在旁边。
   */
  private readonly scDiffEl: HTMLElement | null
  private readonly p1BallsEl: HTMLElement | null
  private readonly p2BallsEl: HTMLElement | null
  /** 系列赛总比分行（仅人机对战显示）：「系列赛 你 X : Y 电脑」 */
  private readonly scSeriesEl: HTMLElement | null
  /**
   * 是否「连续对局」模式（决定局比分行是否显示）。
   * v1.3.75：不再在构造时把 `Session.isBotMode()` 缓存成只读常量 —— 一旦 Hud
   * 的构造时序早于 `Session.init()`，这里就会永久锁死成 false，系列赛行整局
   * 都不显示。改为运行时实时读取，任何时序下都安全。
   * v1.3.83：判据换成 `Session.isSeriesMode()` —— 局域网对战也属于连续对局，
   * 同样要显示「局比分」（用户反馈第 1 条）。
   */
  private get isSeriesMode(): boolean {
    return Session.isSeriesMode()
  }
  /** 当前玩法名（rulename），用于读取系列赛累计 */
  private readonly ruleName: string
  /** 顶部「break」分（老 HUD 兼容），新 v2 比分栏不展示 */
  breakScoreElement: HTMLElement | null
  timeTextElement: HTMLElement | null

  /**
   * v1.2.6：每位玩家已进球球号集合。在 advance() 每帧调用 updatePocketedBalls 时，
   * 通过对比前后落袋集合，把新增的球号归到「当前回合选手」（setActivePlayer 设置）。
   * 这样进球归属准确：球在 shot 动画期间落袋，active 仍是出杆选手，不会被算到下一杆。
   */
  private readonly playerPocketed: { 1: Set<number>; 2: Set<number> } = {
    1: new Set(),
    2: new Set(),
  }
  private prevPocketedAll = new Set<number>()
  private activePlayer: 1 | 2 = 1

  // 训练模式判定
  private readonly isTrainMode: boolean = false
  private timerId: number | null = null
  private timerStart: number = 0

  constructor() {
    this.p1Element = id("p1Score")
    this.p2Element = id("p2Score")
    this.breakScoreElement = id("breakScore")
    this.p1PlayerEl = document.querySelector<HTMLElement>(".sc-player[data-player='1']")
    this.p2PlayerEl = document.querySelector<HTMLElement>(".sc-player[data-player='2']")
    this.p1LabelEl = id("scP1Label")
    this.p2LabelEl = id("scP2Label")
    this.scDiffEl = id("scDiff")
    this.p1BallsEl = id("p1Balls")
    this.p2BallsEl = id("p2Balls")

    // v1.3.66：系列赛总比分行。仅在人机对战（系列赛）模式下显示，
    // 每局开局即展示「你 0 : 0 电脑」，随结算累加。
    this.scSeriesEl = id("scSeries")
    try {
      this.ruleName =
        new URLSearchParams(location.search).get("ruletype") ?? ""
    } catch {
      this.ruleName = ""
    }
    if (this.scSeriesEl && this.isSeriesMode) {
      this.refreshSeries()
    }

    this.middleElement = id("hudMiddle")

    this.timeTextElement = id("scTimeText")

    // v1.2.6：根据模式设置选手标签：p1 永远是「玩家」，p2 在电脑对战时为「电脑」，其他为「对手」
    // v1.3.19：标签随界面语言切换（中文 / English），读取与主菜单共用的 localStorage 设置
    const isEn = (() => {
      try {
        const raw = localStorage.getItem("billiards_cn_settings_v1")
        if (raw) {
          const s = JSON.parse(raw)
          if (s && (s.language === "en" || s.language === "zh")) return s.language === "en"
        }
      } catch (_) {}
      return false
    })()
    if (this.p1LabelEl) this.p1LabelEl.textContent = isEn ? "You" : "玩家"
    // v2.0.26：对手名里的难度括号拆到胶囊单独显示，label 只留主体名。
    // 比分栏 p2 名字最终由 updateScoreHud → orderedNamesForHud().p2Name 覆盖。
    if (Session.isBotMode()) {
      this.setOpponentName(
        Session.getInstance().opponentName ?? (isEn ? "CPU" : "电脑")
      )
    } else {
      this.setOpponentName(isEn ? "Opponent" : "对手")
    }

    // 训练模式 → body.train-mode（CSS 隐藏 p2 列与共享已进球区）
    try {
      const params = new URLSearchParams(location.search)
      const ruleType = params.get("ruletype") ?? ""
      const isPractice = params.get("practice") === "true"
      if (
        ruleType === "train" ||
        ruleType === "training" ||
        ruleType === "practice" ||
        isPractice
      ) {
        document.body.classList.add("train-mode")
      }
    } catch (_) {
      // 忽略 URL 解析失败
    }
    this.isTrainMode = document.body.classList.contains("train-mode")

    if (this.timeTextElement) {
      this.startTimer()
    }
  }

  setActivePlayer(active: 0 | 1 | 2) {
    const p = active === 2 ? 2 : 1
    this.activePlayer = p
    this.p1PlayerEl?.classList.toggle("is-active", active === 1)
    this.p2PlayerEl?.classList.toggle("is-active", active === 2)
  }

  /** mm:ss 格式化（v2.0.13 抽出来供回放时钟定格复用） */
  private static fmtClock(seconds: number): string {
    const s = Math.max(0, Math.floor(seconds))
    const mm = Math.floor(s / 60).toString().padStart(2, "0")
    const ss = (s % 60).toString().padStart(2, "0")
    return `${mm}:${ss}`
  }

  /** v1.1.18：启动用时计时（mm:ss） */
  private startTimer() {
    if (this.timerId !== null) return
    this.timerStart = performance.now()
    const render = () => {
      if (!this.timeTextElement) return
      const elapsedSec = Math.floor((performance.now() - this.timerStart) / 1000)
      this.timeTextElement.textContent = Hud.fmtClock(elapsedSec)
    }
    render()
    this.timerId = window.setInterval(render, 1000)
    window.addEventListener("beforeunload", () => {
      if (this.timerId !== null) {
        clearInterval(this.timerId)
        this.timerId = null
      }
    })
  }

  /**
   * v2.0.13：回放模式——把比分栏时钟定格在「录像的对局时长」，并停掉
   * wall-clock 累加。回放结束后时钟不再继续走，避免与回放内容脱节。
   * @param seconds 录像游戏时长（秒）
   */
  freezeTimerAt(seconds: number) {
    if (this.timerId !== null) {
      clearInterval(this.timerId)
      this.timerId = null
    }
    this.timerFrozen = true
    if (this.timeTextElement) {
      this.timeTextElement.textContent = Hud.fmtClock(seconds)
    }
  }

  /**
   * v2.0.17：回放期间把时钟更新为「当前播放进度对应的对局时间」。
   * 与 freezeTimerAt 的区别：freezeTimerAt 停掉 wall-clock 并定格，本方法只
   * 改文本、不碰计时器 —— 由 FramePlayer 每帧把进度帧换算成时间后调用，
   * 使时钟随进度条前进 / 拖动而变化（而不是一直停在总时长）。
   * 仅在 timerFrozen（回放态）下生效，避免污染正常对局计时。
   */
  setReplayClock(seconds: number) {
    if (!this.timerFrozen) return
    if (this.timeTextElement) {
      this.timeTextElement.textContent = Hud.fmtClock(seconds)
    }
  }

  /**
   * v2.0.13：退出回放——恢复 wall-clock 计时。以当前真实经过时间续算，
   * 保证回到正常对局后时钟继续走（而非从 0 或从录像时长跳变）。
   */
  resumeTimer() {
    if (!this.timerFrozen) return
    this.timerFrozen = false
    // 若页面加载起就进入回放、startTimer 从未跑过，这里补启动即可。
    if (this.timerId === null && this.timeTextElement) {
      this.startTimer()
    }
  }

  private timerFrozen = false

  private setText(element: HTMLElement | null, text: string) {
    if (element) {
      element.textContent = text
    }
  }

  /**
   * v1.2.6：刷新比分栏 + 按选手拆分已进球。
   * - p1Score / p2Score 写入大号进球数（去掉旧的 name+value HTML，标签在专用元素）。
   * - updatePocketedBalls 每帧调用：diff 前后落袋集合 → 新增球号归到「当前回合选手」。
   * - 重开局（桌面无球落袋）时复位双方集合。
   */
  updateScores(
    p1: number,
    p2: number,
    _p1Name?: string,
    _p2Name?: string,
    b: number = 0,
    hideScore: boolean = false,
    _p1Star: boolean = false,
    _p2Star: boolean = false
  ) {
    if (hideScore) {
      // 兼容老调用：练习模式隐藏分数，仅写 p1 占位
      this.setText(this.p1Element, "")
      this.setText(this.p2Element, "")
      return
    }
    this.setText(this.p1Element, String(p1))
    this.setText(this.p2Element, String(p2))
    // v1.3.48：比分栏选手名（含电脑难度「电脑(稳健)」等）此前由 Hud 构造时设置一次，
    // 而 Hud 在 BrowserContainer.super() 中早于 opponentName 写入，名字停在未带难度的初值；
    // 且 updateScoreHud 传入的 p2Name 原被 updateScores 直接忽略。此处随每次得分刷新写入，
    // 确保电脑难度稳定显示，不依赖构造时序。
    if (_p1Name && this.p1LabelEl) this.p1LabelEl.textContent = _p1Name
    // v2.0.26：拆出难度括号写进胶囊（对手名如「电脑(专业)」/「CPU(Pro)」）
    if (_p2Name) this.setOpponentName(_p2Name)
    // v1.3.66：每局得分刷新时同步系列赛总比分（人机对战下）
    this.refreshSeries()
  }

  /**
   * v2.0.26：把对手名拆成「主体 + 难度括号」两部分分别显示。
   * 「电脑(专业)」→ label「电脑」、胶囊「专业」；
   * 「CPU(Pro)」→ label「CPU」、胶囊「Pro」；无括号（对手/局域网）→ 胶囊隐藏。
   * 兼容中英文全角/半角括号。
   */
  private setOpponentName(raw: string): void {
    const m = raw.match(/^(.*?)\s*[（(]\s*([^）)]+?)\s*[）)]\s*$/)
    const name = m ? m[1].trim() : raw
    const diff = m ? m[2].trim() : ""
    if (this.p2LabelEl) this.p2LabelEl.textContent = name
    if (this.scDiffEl) {
      // v2.0.28：难度胶囊显示「难度:专业」形式（英文 Level:Pro）。
      // 前缀按难度词本身的语言判断，得分刷新时也不依赖外部语言状态。
      const zh = diff === "专业" || diff === "稳健" || diff === "激进"
      const prefix = diff ? (zh ? "难度:" : "Level:") : ""
      this.scDiffEl.textContent = diff ? prefix + diff : ""
      this.scDiffEl.hidden = !diff
    }
  }

  /**
   * v1.3.66：刷新系列赛总比分显示。
   * 仅人机对战（series 模式）显示「系列赛 你 X : Y 电脑」；
   * 比分栏的 p2 名字由 opponentName 决定（含难度如「电脑(专业)」）。
   * 当前这一局尚未结算，故显示的是此前各局累计——本局结束后下一局会自动 +1。
   *
   * v1.3.76：**第一局不显示这一行**。用户明确要求比分栏的系列赛行只在
   * 「已经打完一局、并点了继续对战」之后才出现；开局 0:0 时这一行纯属噪音，
   * 而且会让玩家误以为「这局已经算进去了」。判定条件就是「你/电脑至少
   * 有一方已经赢过至少一局」——recordResult 只在结算时写入，因此 0:0
   * 必然等价于「本轮还没打完任何一局」。
   */
  private refreshSeries(): void {
    if (!this.scSeriesEl) return
    if (!this.isSeriesMode) {
      this.scSeriesEl.hidden = true
      return
    }
    const s = getSeries(this.ruleName)
    // 一局都没打完（0:0）→ 不显示局比分行
    if (s.you === 0 && s.cpu === 0) {
      this.scSeriesEl.hidden = true
      this.scSeriesEl.textContent = ""
      return
    }
    // v2.0.27：用户要求系列赛「不用显示这么多，显示数字就行」——
    // 去掉「局比分　你 …电脑/对手」文字，只留加粗大号的纯数字「2 : 1」。
    // 左边是你、右边是对手，顺序与上方两列选手一致；字体/字号由 CSS 控制。
    this.scSeriesEl.textContent = `${s.you} : ${s.cpu}`
    this.scSeriesEl.hidden = false
  }

  /**
   * 每帧调用：刷新每位选手已进球的颜色球行。
   * 关键：球在 advance 动画期间落袋，active 仍是出杆选手，
   * 因此把新增球号归到 activePlayer 是正确的。
   */
  updatePocketedBalls(table: Table) {
    const pocketed = table.balls
      .filter(
        (b): b is Ball =>
          typeof b.label === "number" && b.label >= 1 && !b.onTable()
      )
    const currentSet = new Set<number>(pocketed.map((b) => b.label as number))

    // 重开局检测：桌面所有球归位 → 复位双方归因
    if (currentSet.size === 0 && this.prevPocketedAll.size > 0) {
      this.playerPocketed[1].clear()
      this.playerPocketed[2].clear()
    }

    // diff：把新增球号归到当前回合选手
    for (const label of currentSet) {
      if (!this.prevPocketedAll.has(label)) {
        this.playerPocketed[this.activePlayer].add(label)
      }
    }
    this.prevPocketedAll = currentSet

    this.renderPlayerBalls(this.p1BallsEl, this.playerPocketed[1], table)
    this.renderPlayerBalls(this.p2BallsEl, this.playerPocketed[2], table)
  }

  private renderPlayerBalls(
    container: HTMLElement | null,
    labels: Set<number>,
    table: Table
  ) {
    if (!container) return
    // v1.4.0：按实际进球顺序展示 —— Set 迭代序 = 插入序（JS 规范保证），
    // 球落袋时按时间先后 add 进 playerPocketed，直接遍历即为进球顺序。
    // 旧实现 sort((a,b)=>a-b) 按球号重排，用户反馈「比分栏球体排列要
    // 以实际进球顺序为准，不要以球号大小排序」。
    const ordered = Array.from(labels)
    // 仅在内容变化时重建（按进球顺序序列作为 key）
    const key = ordered.join(",")
    if (container.dataset.key === key) return
    container.dataset.key = key
    container.innerHTML = ""
    for (const label of ordered) {
      const ball = table.balls.find((b) => b.label === label)
      const hex = ball?.ballmesh?.color
        ? "#" + ball.ballmesh.color.getHexString()
        : "#cccccc"
      const striped = label > 8
      const div = document.createElement("div")
      div.className = "sc-ball" + (striped ? " striped" : "")
      div.style.background = hex
      div.title = String(label)
      const num = document.createElement("span")
      num.className = "sc-ball-num"
      num.textContent = String(label)
      div.appendChild(num)
      container.appendChild(div)
    }
  }

  /**
   * v1.10.2：导出当前双方已进球的球号/颜色/花色序列（按实际进球顺序）。
   *
   * 录制 SCORE 事件时由 Recorder 调用，把「真实对局里 HUD 认定的进球」快照进
   * 回放数据。回放侧的彩色球据此渲染，与正常游戏完全同源 —— 不依赖物理预演
   * （预演落袋结果会漂移，实测正常游戏进 9 球但预演只落袋 4 球）。
   */
  exportPocketedSequence(table: Table): {
    p1: Array<{ label: number; color: string; striped: boolean }>
    p2: Array<{ label: number; color: string; striped: boolean }>
  } {
    const build = (labels: Set<number>) =>
      Array.from(labels).map((label) => {
        const ball = table.balls.find((b) => b.label === label)
        const color = ball?.ballmesh?.color
          ? "#" + ball.ballmesh.color.getHexString()
          : "#cccccc"
        return { label, color, striped: label > 8 }
      })
    return { p1: build(this.playerPocketed[1]), p2: build(this.playerPocketed[2]) }
  }

  /**
   * v1.10.2：回放专用的彩色进球球渲染（纯查表，无增量状态）。
   *
   * 回放走查表旁路，不调用 updatePocketedBalls（那是实时对局的增量 diff 归因，
   * 拖动进度条会漂移）。本方法直接接收「截至当前帧，双方已进的球」数组，按进球
   * 顺序重建成与正常游戏完全一致的 .sc-ball 彩色球 DOM（含花色白带 + 球号）。
   * 用 sequence key 做幂等：同一帧重复调用不重建 DOM。
   */
  renderReplayPocketedBalls(
    p1Balls: Array<{ label: number; color: string; striped: boolean }>,
    p2Balls: Array<{ label: number; color: string; striped: boolean }>
  ) {
    // p1/p2 已是 HUD 显示列顺序，由调用方（回放控制器）按录制时的
    // playerIndex 映射好，与数字比分 updateScoreHud 的 orderedScores 同源。
    this.renderBallList(this.p1BallsEl, p1Balls)
    this.renderBallList(this.p2BallsEl, p2Balls)
  }

  private renderBallList(
    container: HTMLElement | null,
    balls: Array<{ label: number; color: string; striped: boolean }>
  ) {
    if (!container) return
    const key = balls.map((b) => `${b.label}:${b.striped ? 1 : 0}`).join(",")
    if (container.dataset.key === key) return
    container.dataset.key = key
    container.innerHTML = ""
    for (const b of balls) {
      const div = document.createElement("div")
      div.className = "sc-ball" + (b.striped ? " striped" : "")
      div.style.background = b.color || "#cccccc"
      div.title = String(b.label)
      const num = document.createElement("span")
      num.className = "sc-ball-num"
      num.textContent = String(b.label)
      div.appendChild(num)
      container.appendChild(div)
    }
  }

  /** v1.2.6：新局开始时复位双方归因（Hud 重建时也会经构造函数重新初始化） */
  resetPocketedAttribution() {
    this.playerPocketed[1].clear()
    this.playerPocketed[2].clear()
    this.prevPocketedAll.clear()
    if (this.p1BallsEl) {
      this.p1BallsEl.innerHTML = ""
      delete this.p1BallsEl.dataset.key
    }
    if (this.p2BallsEl) {
      this.p2BallsEl.innerHTML = ""
      delete this.p2BallsEl.dataset.key
    }
  }
}