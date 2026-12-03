/**
 * v1.20.0：开球权（胜方开球 / 轮流开球）。
 *
 * 本作是「一局一结算」：结算面板的「继续对战」走 reload 重开一局。此前重开
 * 一律是本地玩家先开球 —— 赢了继续开、输了也照样开，既不符合台球惯例，
 * 也让系列赛少了一层「上一局胜负影响下一局」的连续感。
 *
 * 本模块只做一件事：把「上一局谁赢」记在 localStorage，开局时按当前设置
 * 算出本局开球方。纯本地、无网络依赖，WebView / 浏览器均可读写。
 *
 * 规则边界（已与产品确认）：
 *   · 仅 8 球 / 9 球跟随该设置；
 *   · 斯诺克恒为本地玩家先开（固定开球顺序，不受选项影响）；
 *   · 换玩法或退回主菜单时记录清零，新一轮系列赛从玩家开球开始。
 */

/** 开球权规则：winner = 上一局胜者开球；alternate = 双方轮流开球 */
export type BreakRule = "winner" | "alternate"

/** 开球方：0 = 本地玩家，1 = 电脑 */
export type BreakSide = 0 | 1

const STORAGE_KEY = "billiards_cn_breakorder_v1"

interface BreakRecord {
  /** 记录所属玩法（eightball / nineball），换玩法即失效 */
  rule: string
  /** 上一局胜者 */
  winner: BreakSide
}

function read(): BreakRecord | null {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<BreakRecord>
    if (typeof parsed?.rule !== "string") return null
    if (parsed.winner !== 0 && parsed.winner !== 1) return null
    return { rule: parsed.rule, winner: parsed.winner }
  } catch (e) {
    // 存档损坏只影响开球方，不能把开局流程带崩
    return null
  }
}

/**
 * 记录本局胜者。由 End 控制器在对局结束时调用（仅人机对战）。
 */
export function recordFrameWinner(rule: string, winner: BreakSide): void {
  try {
    globalThis.localStorage?.setItem(
      STORAGE_KEY,
      JSON.stringify({ rule, winner })
    )
  } catch (e) {
    /* 存不下就当没有记录，下一局回落到玩家开球 */
  }
}

/**
 * 本局应由谁开球。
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
    // 轮流开球：上一局赢的人让出开球权
    return record.winner === 0 ? 1 : 0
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
