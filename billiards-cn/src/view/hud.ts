import { id } from "../utils/dom"
import type { Table } from "../model/table"
import type { Ball } from "../model/ball"
import { Session } from "../network/client/session"
import { getSeries } from "../utils/series"

/** 比分牌已进球「滑窗」视图：球号/颜色/花色 */
type PocketedBallView = { label: number; color: string; striped: boolean }
/**
 * v2.2.1：转播条（bar）滑窗全部球都渲染进 DOM，靠容器 `overflow:hidden` +
 * 宽度 3.5 球露出半颗球提示；跟手滚动用 `scrollLeft`，这里定义滚动手感参数。
 */
/** 跟手阻尼：手指移动 1px 球串移动 SCROLL_RATIO px，避免一滑到底 */
const SCROLL_RATIO = 0.55
/** 松手吸附动画时长（ms） */
const SCROLL_SNAP_MS = 180

export class Hud {
  p1Element: HTMLElement | null
  p2Element: HTMLElement | null
  middleElement: HTMLElement | null
  breakElement!: HTMLElement | null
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
  /** v2.10.0：九球模式「下一颗目标球」提示（3 种比分栏版式共用） */
  private readonly scNextEl: HTMLElement | null
  private readonly scNextLabelEl: HTMLElement | null
  private readonly scNextIconEl: HTMLElement | null
  private lastNextLabel = -1
  private lastNextColor = ""
  private lastNextText = ""
  /** v2.1.19：已进球完整列表（滑窗数据源）与左右点击/滑动事件绑定 */
  private readonly ballViews = new WeakMap<HTMLElement, PocketedBallView[]>()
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

  private timerId: number | null = null
  private timerStart: number = 0
  /** v2.5.5：对局结束后定格时钟，不再被回放退出等路径复活 */
  private timerStopped = false

  constructor() {
    this.p1Element = id("p1Score")
    this.p2Element = id("p2Score")
    this.breakScoreElement = id("breakScore")
    this.p1PlayerEl = document.querySelector<HTMLElement>(
      ".sc-player[data-player='1']"
    )
    this.p2PlayerEl = document.querySelector<HTMLElement>(
      ".sc-player[data-player='2']"
    )
    this.p1LabelEl = id("scP1Label")
    this.p2LabelEl = id("scP2Label")
    this.scDiffEl = id("scDiff")
    this.p1BallsEl = id("p1Balls")
    this.p2BallsEl = id("p2Balls")
    this.scNextEl = id("scNextBall")
    this.scNextLabelEl = id("scNextLabel")
    this.scNextIconEl = id("scNextIcon")
    // v2.1.19：已进球列表支持左右滑窗（点击区域左右均分：左半看旧球，右半看新球）
    // v2.3.10：滑窗触摸区扩为整条转播比分栏并左右对半分（左半控玩家1、右半控玩家2），
    // 包含下方时间胶囊区域；点击仍在各自半区内左右均分。
    this.bindBallWindow(this.p1BallsEl, this.p2BallsEl)

    // v1.3.66：系列赛总比分行。仅在人机对战（系列赛）模式下显示，
    // 每局开局即展示「你 0 : 0 电脑」，随结算累加。
    this.scSeriesEl = id("scSeries")
    try {
      this.ruleName = new URLSearchParams(location.search).get("ruletype") ?? ""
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
          if (s && (s.language === "en" || s.language === "zh"))
            return s.language === "en"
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
    const mm = Math.floor(s / 60)
      .toString()
      .padStart(2, "0")
    const ss = (s % 60).toString().padStart(2, "0")
    return `${mm}:${ss}`
  }

  /** v1.1.18：启动用时计时（mm:ss） */
  private startTimer() {
    if (this.timerId !== null) return
    this.timerStart = performance.now()
    const render = () => {
      if (!this.timeTextElement) return
      const elapsedSec = Math.floor(
        (performance.now() - this.timerStart) / 1000
      )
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
   * v2.5.5：对局结束——永久停掉用时计时并定格在当前读数。
   *
   * 旧版 Hud 在构造时就启动 wall-clock 定时器，但整条对局结束链路
   * （End 控制器 / 结算弹窗 / 认输）从未停表，于是结算界面上的 mm:ss
   * 一直往上走。这里显式停表并加 `timerStopped`，避免之后从回放退出时
   * 被 resumeTimer() 误复活（对局结束后再开一局是整页重载，计时自然归零）。
   */
  stopTimer() {
    if (this.timerId !== null) {
      clearInterval(this.timerId)
      this.timerId = null
    }
    this.timerFrozen = true
    this.timerStopped = true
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
    if (!this.timerFrozen || this.timerStopped) return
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
    _b: number = 0,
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
    // 去掉「局比分\u3000你 …电脑/对手」文字，只留加粗大号的纯数字「2 : 1」。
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
    const pocketed = table.balls.filter(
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
    this.updateNextBall(table)
  }

  /**
   * v2.10.0：九球 / 独牙模式（必须依次击打台面最小号球）在比分栏提示下一颗目标球。
   * 与规则 NineBall.nextCandidateBall() 同源：取台面最小号非母球。
   * 仅在球号/颜色/语言变化时改 DOM，不造成每帧重绘。
   */
  private updateNextBall(table: Table) {
    const el = this.scNextEl
    if (!el) return
    const layout =
      document.documentElement.getAttribute("data-sc-layout") || "classic"
    const nineBall = this.ruleName === "nineball" || this.ruleName === "duya"
    if (!nineBall) {
      if (!el.hidden) {
        el.hidden = true
        this.scNextEl?.closest("#scoreCard")?.classList.remove("has-next")
      }
      return
    }
    const ball = table.balls
      .filter((b) => b.onTable() && typeof b.label === "number" && b.label >= 1)
      .sort((a, b) => (a.label ?? 0) - (b.label ?? 0))[0]
    if (!ball || ball.label == null) {
      el.hidden = true
      this.scNextEl?.closest("#scoreCard")?.classList.remove("has-next")
      return
    }
    const label = ball.label
    const color = ball.ballmesh?.color
      ? "#" + ball.ballmesh.color.getHexString()
      : "#cccccc"
    const i18n = (window as any).BilliardsI18n
    const text: string = i18n?.t?.("下一颗", undefined, "play") || "下一颗"
    if (text !== this.lastNextText && this.scNextLabelEl) {
      this.scNextLabelEl.textContent = text
      this.lastNextText = text
    }
    if (label !== this.lastNextLabel || color !== this.lastNextColor) {
      if (this.scNextIconEl) {
        this.scNextIconEl.innerHTML = ""
        this.scNextIconEl.appendChild(
          Hud.ballEl({ label, color, striped: label > 8 })
        )
      }
      this.lastNextLabel = label
      this.lastNextColor = color
    }
    if (el.hidden) {
      el.hidden = false
      this.scNextEl?.closest("#scoreCard")?.classList.add("has-next")
    }
    // bar / rail 版式：按当前布局精确计算提示的视口坐标（与比分栏锚点严格对齐）
    this.layoutNextBall(layout, el)
  }

  private nextPosSig = ""

  private layoutNextBall(layout: string, el: HTMLElement) {
    const card = el.closest("#scoreCard") as HTMLElement | null
    if (!card) return
    const meta = card.querySelector<HTMLElement>("#scMeta")
    const timeEl = card.querySelector<HTMLElement>("#scTime")
    const clearInline = () => {
      if (el.style.left || el.style.top || el.style.transform) {
        el.style.left = ""
        el.style.top = ""
        el.style.transform = ""
        this.nextPosSig = ""
      }
    }

    if (layout === "bar" && meta) {
      // v2.10.2：转播条下把「下一颗」作为信息行成员塞进难度与时间之间，
      // 与 #scDiff / #scTime 共用同一套胶囊尺寸与主题配色。
      if (el.parentElement !== meta) {
        if (timeEl) meta.insertBefore(el, timeEl)
        else meta.appendChild(el)
        this.nextPosSig = ""
      }
      clearInline()
      return
    }

    // classic / rail：仍作为卡片附属小胶囊，独立定位不改动比分栏自身尺寸
    if (el.parentElement !== card) {
      card.appendChild(el)
      this.nextPosSig = ""
    }
    let left: number
    let top: number
    let tx: string
    let ty: string
    if (layout === "classic") {
      const r = card.getBoundingClientRect()
      left = r.x + r.width / 2
      top = r.bottom + 4
      tx = "-50%"
      ty = "0"
    } else {
      // rail：左上角两块侧挂牌正下方左对齐
      const cards = Array.from(
        document.querySelectorAll<HTMLElement>("#scoreCard .sc-player")
      )
        .map((c) => c.getBoundingClientRect())
        .filter((r) => r.width > 0)
      if (!cards.length) return
      left = Math.min(...cards.map((r) => r.left))
      top = Math.max(...cards.map((r) => r.bottom)) + 5
      tx = "0"
      ty = "0"
    }
    const sig = `${left.toFixed(1)}:${top.toFixed(1)}:${tx}:${ty}`
    if (sig !== this.nextPosSig) {
      this.nextPosSig = sig
      el.style.left = `${Math.round(left * 10) / 10}px`
      el.style.top = `${Math.round(top * 10) / 10}px`
      el.style.transform = `translate(${tx}, ${ty})`
    }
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
    const items = Array.from(labels).map((label) => {
      const ball = table.balls.find((b) => b.label === label)
      const color = ball?.ballmesh?.color
        ? "#" + ball.ballmesh.color.getHexString()
        : "#cccccc"
      return { label, color, striped: label > 8 }
    })
    this.ballViews.set(container, items)
    this.paintBallWindow(container, items)
  }

  /**
   * v2.1.20：滑窗仅用于转播积分条（data-sc-layout="bar"）。
   * 原版比分栏（classic）与侧挂牌（rail）必须显示全部已进球球，保持原有体验。
   */
  private get isBallWindowLayout(): boolean {
    return document.documentElement.getAttribute("data-sc-layout") === "bar"
  }

  /**
   * v2.2.1：比分牌已进球列表渲染。
   *
   * 所有版式一律把全部球渲染进 DOM（还原 v2.0.34 原始设计）：bar 版式容器
   * 宽度 3.5 球 + `justify-content:flex-end` + `overflow:hidden`，最新的球贴
   * 右侧可见，左边露出半颗球提示「还能往旧球滑」；跟手滚动用 scrollLeft，
   * 默认停在最新端，用户手动滑到旧球后新球入账时保持位置。
   * classic / rail 不变（本来就是全部显示）。
   */
  private paintBallWindow(
    container: HTMLElement | null,
    items: PocketedBallView[]
  ) {
    if (!container) return
    const key = items.map((b) => `${b.label}:${b.striped ? 1 : 0}`).join(",")
    const isWindow = this.isBallWindowLayout
    // 只在球序列变化或版式切换时重建 DOM
    const mode = isWindow ? "window" : "all"
    if (container.dataset.key === key && container.dataset.mode === mode) {
      this.updateBallHints(container)
      return
    }
    // 记录重建前的滚动状态：是否停在最新端 + 当时的像素位置
    const prevMaxScroll = Math.max(
      0,
      container.scrollWidth - container.clientWidth
    )
    const prevScroll = container.scrollLeft
    const wasAtNewest = prevMaxScroll <= 1 || prevScroll >= prevMaxScroll - 2

    container.dataset.key = key
    container.dataset.mode = mode
    container.dataset.total = String(items.length)
    container.innerHTML = ""
    for (const b of items) container.appendChild(Hud.ballEl(b))

    if (!isWindow) {
      container.classList.remove("sc-has-prev", "sc-has-next")
      return
    }
    // bar：新球入账时若原本在最新端则跟随到最新，否则保留用户手动停留的位置
    const maxScroll = Math.max(0, container.scrollWidth - container.clientWidth)
    const target = wasAtNewest ? maxScroll : Math.min(prevScroll, maxScroll)
    container.scrollLeft = target
    this.updateBallHints(container)
  }

  /** 根据 scrollLeft 更新左右「还有球」的阴影提示 */
  private updateBallHints(container: HTMLElement) {
    if (!this.isBallWindowLayout) {
      container.classList.remove("sc-has-prev", "sc-has-next")
      return
    }
    const maxScroll = Math.max(0, container.scrollWidth - container.clientWidth)
    container.classList.toggle("sc-has-prev", container.scrollLeft > 2)
    container.classList.toggle(
      "sc-has-next",
      container.scrollLeft < maxScroll - 2
    )
  }

  private static ballEl(b: PocketedBallView): HTMLElement {
    const div = document.createElement("div")
    div.className = "sc-ball" + (b.striped ? " striped" : "")
    div.style.background = b.color || "#cccccc"
    div.title = String(b.label)
    const num = document.createElement("span")
    num.className = "sc-ball-num"
    num.textContent = String(b.label)
    div.appendChild(num)
    return div
  }

  /** 一颗球在滚动轴上占据的宽度（球径 + gap），用于吸附与点击步进 */
  private ballStep(container: HTMLElement): number {
    const first = container.querySelector<HTMLElement>(".sc-ball")
    if (!first) return 0
    const second = first.nextElementSibling as HTMLElement | null
    if (second) {
      const step = second.offsetLeft - first.offsetLeft
      if (step > 0) return step
    }
    // 只有一颗球时用自身宽度 + CSS gap（2px）
    return first.offsetWidth + 2
  }

  /** 把滚动位置平滑吸附到最近的整颗球边界 */
  private snapBallScroll(container: HTMLElement) {
    const step = this.ballStep(container)
    if (step <= 0) return
    const maxScroll = Math.max(0, container.scrollWidth - container.clientWidth)
    const target = Math.max(
      0,
      Math.min(maxScroll, Math.round(container.scrollLeft / step) * step)
    )
    this.animateScrollTo(container, target)
  }

  /** 平滑滚动到指定位置（带首尾缓动，scrollLeft 动画） */
  private animateScrollTo(container: HTMLElement, target: number) {
    const from = container.scrollLeft
    const delta = target - from
    if (Math.abs(delta) < 0.5) return
    const start = performance.now()
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / SCROLL_SNAP_MS)
      const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2
      container.scrollLeft = from + delta * eased
      this.updateBallHints(container)
      if (t < 1) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }

  /** 点击/滑动一步：delta>0 看更新的球（向右滚），delta<0 看更旧的球 */
  private shiftBallWindow(container: HTMLElement, delta: number) {
    if (!this.isBallWindowLayout) return
    const step = this.ballStep(container)
    if (step <= 0) return
    const maxScroll = Math.max(0, container.scrollWidth - container.clientWidth)
    const target = Math.max(
      0,
      Math.min(maxScroll, container.scrollLeft + delta * step)
    )
    this.animateScrollTo(container, target)
  }

  /**
   * v2.2.1：转播条球窗跟手滚动。
   * - 触发范围扩大到整个转播条比分栏 `.score-card`（含下方时间胶囊），
   *   并按整条水平中线左右对半分：左半控玩家 1 球窗、右半控玩家 2 球窗。
   * - 拖拽时用 scrollLeft 实时跟手，位移乘以 SCROLL_RATIO 阻尼，避免一滑到底；
   *   松手吸附到最近整颗球。
   * - 点击（无位移）在该选手半区内再左右均分：左半看旧球、右半看新球（滚动一颗球）。
   */
  private bindBallWindow(p1: HTMLElement | null, p2: HTMLElement | null) {
    if (!p1 || !p2) return
    const card = p1.closest<HTMLElement>(".score-card")
    if (!card || card.dataset.ballWindowBound === "1") return
    card.dataset.ballWindowBound = "1"

    const resolveTarget = (clientX: number) => {
      const rect = card.getBoundingClientRect()
      if (rect.width <= 0) return null
      const leftHalf = clientX < rect.left + rect.width / 2
      return {
        container: leftHalf ? p1 : p2,
        zoneLeft: leftHalf ? rect.left : rect.left + rect.width / 2,
        zoneWidth: rect.width / 2,
      }
    }

    let sx = 0
    let sy = 0
    let startScroll = 0
    let activeId: number | null = null
    let dragging = false
    let target: HTMLElement | null = null
    let zoneLeft = 0
    let zoneWidth = 0

    card.addEventListener("pointerdown", (e) => {
      if (!this.isBallWindowLayout) return
      if (e.pointerType === "mouse" && e.button !== 0) return
      const hit = resolveTarget(e.clientX)
      if (!hit) return
      activeId = e.pointerId
      target = hit.container
      zoneLeft = hit.zoneLeft
      zoneWidth = hit.zoneWidth
      sx = e.clientX
      sy = e.clientY
      startScroll = target.scrollLeft
      dragging = false
      try {
        card.setPointerCapture(e.pointerId)
      } catch {
        /* 忽略 */
      }
    })
    card.addEventListener("pointermove", (e) => {
      if (!this.isBallWindowLayout) return
      if (activeId === null || e.pointerId !== activeId || !target) return
      const dx = e.clientX - sx
      const dy = e.clientY - sy
      if (!dragging) {
        if (Math.abs(dx) < 6 || Math.abs(dx) <= Math.abs(dy)) return
        dragging = true
      }
      const maxScroll = Math.max(0, target.scrollWidth - target.clientWidth)
      // 左滑(dx<0)看更新的球 → scrollLeft 增大；乘阻尼比例，手指滑一点不会滑完
      target.scrollLeft = Math.max(
        0,
        Math.min(maxScroll, startScroll - dx * SCROLL_RATIO)
      )
      this.updateBallHints(target)
    })
    const finish = (e: PointerEvent) => {
      if (!this.isBallWindowLayout) {
        activeId = null
        target = null
        return
      }
      if (activeId === null || e.pointerId !== activeId) return
      activeId = null
      try {
        card.releasePointerCapture(e.pointerId)
      } catch {
        /* 忽略 */
      }
      const hit = target
      target = null
      if (!hit) return
      if (dragging) {
        dragging = false
        this.snapBallScroll(hit)
        return
      }
      const dx = e.clientX - sx
      const dy = e.clientY - sy
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) {
        // 点击语义：在所属半区（玩家列）内再左右均分
        if (zoneWidth <= 0) return
        const leftHalf = e.clientX < zoneLeft + zoneWidth / 2
        this.shiftBallWindow(hit, leftHalf ? -1 : 1)
      }
    }
    card.addEventListener("pointerup", finish)
    card.addEventListener("pointercancel", () => {
      activeId = null
      target = null
      dragging = false
    })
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
    return {
      p1: build(this.playerPocketed[1]),
      p2: build(this.playerPocketed[2]),
    }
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
    balls: PocketedBallView[]
  ) {
    if (!container) return
    this.ballViews.set(container, balls)
    this.paintBallWindow(container, balls)
  }

  /** v1.2.6：新局开始时复位双方归因（Hud 重建时也会经构造函数重新初始化） */
  resetPocketedAttribution() {
    this.playerPocketed[1].clear()
    this.playerPocketed[2].clear()
    this.prevPocketedAll.clear()
    this.resetBallWindow(this.p1BallsEl)
    this.resetBallWindow(this.p2BallsEl)
  }

  private resetBallWindow(container: HTMLElement | null) {
    if (!container) return
    container.innerHTML = ""
    delete container.dataset.key
    delete container.dataset.start
    delete container.dataset.total
    delete container.dataset.renderKey
    delete container.dataset.mode
    container.classList.remove("sc-has-prev", "sc-has-next")
    this.ballViews.delete(container)
  }
}
