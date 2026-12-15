/**
 * v1.20.0：开球权（胜方开球 / 轮流开球）。
 *
 * 本作是「一局一结算」：结算面板的「继续对战」走 reload 重开一局。此前重开
 * 一律是本地玩家先开球 —— 赢了继续开、输了也照样开，既不符合台球惯例，
 * 也让系列赛少了一层「上一局胜负影响下一局」的连续感。
 *
 * 本模块只做一件事：把上一局的胜负与开球方记在 localStorage，开局时按当前
 * 设置算出本局开球方。纯本地、无网络依赖，WebView / 浏览器均可读写。
 *
 * 规则边界（已与产品确认）：
 *   · 仅 8 球 / 9 球跟随该设置；
 *   · 斯诺克恒为本地玩家先开（固定开球顺序，不受选项影响）；
 *   · 换玩法或退回主菜单时记录清零，新一轮系列赛从玩家开球开始。
 *
 * v2.0.21：修复「轮流开球」未严格交替 —— 旧实现用 `winner === 0 ? 1 : 0`，
 * 即「上一局赢家让出」（≈输家开球）。当一方连胜时 winner 不变，开球方就卡住
 * 不再交替，看起来像设置失效。现改为记录「上一局的开球方」并取反，与胜负
 * 无关，真正做到你一局我一局严格交替。
 */

/** 开球权规则：winner = 上一局胜者开球；alternate = 双方严格交替开球 */
export type BreakRule = "winner" | "alternate"

/** 开球方：0 = 本地玩家，1 = 电脑 */
export type BreakSide = 0 | 1

const STORAGE_KEY = "billiards_cn_breakorder_v1"

interface BreakRecord {
  /** 记录所属玩法（eightball / nineball），换玩法即失效 */
  rule: string
  /** 上一局胜者 —— winner 规则使用 */
  winner: BreakSide
  /**
   * v2.0.21：上一局的开球方 —— alternate 规则使用。
   * 可选：旧存档没有该字段，读取时回落到 `winner`，保证平滑升级。
   */
  starter?: BreakSide
}

function read(): BreakRecord | null {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<BreakRecord>
    if (typeof parsed?.rule !== "string") return null
    if (parsed.winner !== 0 && parsed.winner !== 1) return null
    // starter 为 v2.0.21 新增字段，旧存档可能没有；缺失时回落到 winner。
    const starter = parsed.starter === 0 || parsed.starter === 1 ? parsed.starter : undefined
    return { rule: parsed.rule, winner: parsed.winner, starter }
  } catch (e) {
    // 存档损坏只影响开球方，不能把开局流程带崩
    return null
  }
}

/**
 * 记录本局胜者。由 End 控制器在对局结束时调用（仅人机对战）。
 *
 * 必须保留此前写入的 `starter`（本局开球方）：结算发生在开局之后，
 * 若整条覆盖会丢掉严格交替所需的信息。故采用「读-合并-写」。
 */
export function recordFrameWinner(rule: string, winner: BreakSide): void {
  try {
    const prev = read()
    const record: BreakRecord = { rule, winner }
    if (prev && prev.rule === rule && prev.starter !== undefined) {
      record.starter = prev.starter
    }
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(record))
  } catch (e) {
    /* 存不下就当没有记录，下一局回落到玩家开球 */
  }
}

/**
 * v2.0.21：记录本局开球方。由 Init 控制器在决定本局谁开球时调用（仅人机对战）。
 *
 * 与 recordFrameWinner 分两个时机写同一条记录：开局写 starter、结算写 winner，
 * 两侧都「读-合并-写」，互不覆盖。
 */
export function recordFrameStarter(rule: string, starter: BreakSide): void {
  try {
    const prev = read()
    const record: BreakRecord = {
      rule,
      winner: prev && prev.rule === rule ? prev.winner : starter,
      starter,
    }
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(record))
  } catch (e) {
    /* 忽略 */
  }
}

/**
 * 本局应由谁开球。纯函数：内部只读、不写 localStorage，
 * 因此开场提示与真正开局调用两次的结果一致。
 *
 * @param rule         当前玩法 rulename
 * @param breakRule    用户在设置里选的开球权规则
 * @param openingBreak v1.21.3：没有上一局记录时（新系列赛第一局）由谁先开，
 *                     player = 玩家，bot = 电脑。只影响第一局，之后看 breakRule。
 */
export function nextStarter(
  rule: string,
  breakRule: BreakRule,
  openingBreak: "player" | "bot" = "player"
): BreakSide {
  // 斯诺克固定开球顺序：恒由本地玩家开球，不读记录、不受选项影响。
  if (rule === "snooker") return 0
  const record = read()
  if (!record || record.rule !== rule) {
    // v1.21.3：新系列赛第一局 —— 首页「首局开球」选电脑时让电脑先开，
    // 电脑侧按 PlaceBallEvent(useStartPos) 落位后直接出杆，本地进观战。
    return openingBreak === "bot" ? 1 : 0
  }
  if (breakRule === "alternate") {
    // v2.0.21：严格双方交替 —— 取「上一局开球方」的反面，与胜负无关。
    // 旧存档没有 starter 时回落到 winner（≈旧的输家开球行为），平滑升级。
    const lastStarter = record.starter !== undefined ? record.starter : record.winner
    return lastStarter === 0 ? 1 : 0
  }
  // 胜方开球：上一局谁赢谁开
  return record.winner
}

/** 系列赛结束（返回主菜单）时清零，避免下一轮新对局沿用旧胜负 */
export function clearBreakRecord(): void {
  try {
    globalThis.localStorage?.removeItem(STORAGE_KEY)
  } catch (e) {
    /* 忽略 */
  }
}
