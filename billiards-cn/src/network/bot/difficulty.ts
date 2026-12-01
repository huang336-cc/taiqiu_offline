/**
 * v1.3.58：AI 电脑难度分级。
 *
 * 背景：此前「难度」只是 URL 里一个 bot 名字字符串，BotEventHandler 用
 * if/else 三分叉选策略，三档之间**没有任何参数差异** ——
 * AimCalculator 的 noise 实参在所有调用点都写死为 0，唯一生效的随机性
 * （随机旋转）反而只加在最弱的稳健档上，形成难度倒挂：
 * 稳健 < 激进 ≈ 专业，而「专业」与「激进」出杆完全一样（满力打远袋角）。
 *
 * 现在把每档的能力拆成显式参数，策略按参数决定行为，三档才有真实区分度。
 */

export interface DifficultyProfile {
  /** 与 URL 的 bot 参数一致的标识 */
  readonly id: BotDifficultyId
  /** 中文短名（比分栏括号内的显示） */
  readonly zh: string
  /** 英文短名 */
  readonly en: string
  /**
   * 瞄准角噪声（弧度）。出杆角度会叠加 ±aimNoise/2 的均匀随机偏差。
   * 参考量级：1 米距离上 0.01 rad ≈ 1 cm 偏移，职业选手打丢的临界约 0.3~0.5 cm。
   */
  readonly aimNoise: number
  /** 力度抖动比例（0 = 力度精准）。实际力度 = 计划力度 ×(1 ± powerJitter) */
  readonly powerJitter: number
  /**
   * 是否枚举所有「目标球 × 袋口」组合并评分挑选。
   * 关闭时只按距离挑最近/最远的一颗球直取最佳袋口（稳健档的打法）。
   */
  readonly evaluateCandidates: boolean
  /** 切球角余弦下限：低于该值（球太薄）的组合直接不考虑。越大越保守 */
  readonly minCutCos: number
  /** 是否预判母球停位、避开会摔袋的打法 */
  readonly avoidScratch: boolean
  /** 是否按「打进后母球朝向剩余球群」做走位评分 */
  readonly positionPlay: boolean
  /** 是否用高低杆/加塞主动控制母球（专业档的核心能力） */
  readonly useSpin: boolean
  /** 是否按距离自适应力度（近用小力、远用大力），而不是一律满力 */
  readonly adaptivePower: boolean
  /** 无球可进时是否做安全球（轻碰并把母球留在难打的位置） */
  readonly safetyPlay: boolean
  // ── v1.3.91：专业级 AI 决策能力开关，全部可选 ──
  // 不填 = 关闭。稳健档/激进档不填这些字段，行为与改造前完全一致；
  // 只有专业档开启，从而把「职业选手思维」限定在最高难度。
  /** 进攻难度阈值：超过则放弃进攻转防守（默认 0.72） */
  readonly offenseThreshold?: number
  /** 走位前瞻步数：向前预判后续多少颗球的衔接（默认 2，专业档 3） */
  readonly lookaheadDepth?: number
  /** 是否启用防守策略池（贴球防守/斯诺克/推远袋口） */
  readonly useDefense?: boolean
  /** 是否评估炸球收益与风险（而不是无脑炸堆/只蹭球堆） */
  readonly useBreakEval?: boolean
  /** 是否按「难点球优先、袋口球留后」规划清台顺序 */
  readonly useClearanceOrder?: boolean
  /** 是否使用左右加塞（玩家可复现范围内） */
  readonly useSideSpin?: boolean
  /** 贴球场景是否允许扎杆（elevation）作为备选 */
  readonly useJump?: boolean
  /** 是否让思考时长随局面复杂度变化 */
  readonly useTempo?: boolean
  /**
   * v1.19.1：是否会在「一颗球都打不进」时主动破堆（K 球）。
   *
   * 真实开球局面对局级实测：专业档 **40.3% 的杆完全无候选**，只能走防守池
   * （轻推 / 斯诺克 / 推远），观感是「电脑一直在台面上推来推去」。
   * 职业选手面对同样局面会直接用母球厚撞堆里本方球把堆打开 —— 球是打散的，
   * 不是等散的。开启后由 decision/breakout.ts 用克隆台物理试打评估收益。
   */
  readonly useBreakout?: boolean
  /**
   * v1.19.1：是否会在「一颗球都打不进」时尝试组合球（接力球）。
   *
   * 破堆诊断数据显示：无候选局面里 **4/5 是球已散开、但每颗都缺一条干净的
   * 进袋直线**（被挡 / 贴库 / 角度太薄），破堆根本救不了。职业选手这时用
   * 组合球：让本方另一颗球当桥，把被挡的目标球撞进袋。物理上比翻袋可靠
   * （刚体碰撞方向由球心连线决定），因此作为无候选时的第一选择。
   */
  readonly useCombo?: boolean
  /**
   * v1.19.1：是否会在「一颗球都打不进」时尝试翻袋（目标球撞库进袋）。
   *
   * 无候选局面里最主流的一类是「目标球到袋口的直线被挡」—— 组合球要求
   * 目标球到袋口这一段是通的，救不了它；翻袋不要求，靠一库反射进袋。
   * 职业命中率也就五成，但比推杆防守强：不进球时球也朝袋口方向走。
   */
  readonly useBank?: boolean
  /**
   * v1.3.95：是否启用「物理可行性硬否决」——动量拒掉两类打不了的候选：
   * ① ghost 落点母球根本跑不到（在台外 / 贴库可达区之外）；
   * ② 目标球贴库、而进袋方向带着足够的「离库分量」（否则球出不去）。
   *
   * 开关存在的意义：这道闸门会让一部分原本冒进的计划被否掉，AI 随之转向
   * 一库解球（kick），而解球失手就是「首撞犯规」。它是**正收益还是负收益
   * 只能靠对局级 A/B 数字说话**，所以必须能一键关掉做对照
   * （`botmatch.ts --nostrict`），不能写死在正式出杆路径里。
   */
  readonly strictCandidateVeto?: boolean
}

export type BotDifficultyId = "ClawBreak" | "TheFarJaw" | "Professional"

/**
 * 三档难度参数。
 *
 * 设计原则（对应「专业级不要出现低级失误，母球控制要精确」）：
 * - 稳健：真会打丢。瞄准噪声 0.030 rad（1 米外偏移约 3cm，足以打丢薄球），
 *   力度抖动 12%，不做走位也不做防摔袋 —— 像个刚学会打球的人。
 * - 激进：能连续进球但不稳定。噪声 0.010 rad（1 米外约 1cm），力度抖动 5%，
 *   会挑球但只按切球角排序，不做母球控制，容易走位崩掉或摔袋。
 * - 专业：接近零失误。噪声 0.0015 rad（1 米外约 1.5mm，基本等于无误差），
 *   力度零抖动，完整候选评分 + 防摔袋 + 走位 + 旋转控制 + 力度自适应。
 */
export const DIFFICULTY: Record<BotDifficultyId, DifficultyProfile> = {
  ClawBreak: {
    id: "ClawBreak",
    zh: "电脑(稳健)",
    en: "CPU(Steady)",
    aimNoise: 0.03,
    powerJitter: 0.12,
    evaluateCandidates: false,
    minCutCos: 0.15,
    /**
     * v1.19.2：稳健档**要**防摔袋。
     *
     * 这个字段原本是 false，与「稳健」这个名字正好相反 —— 它意味着母球打
     * 进袋也照打（实测摔袋 8.9%/杆）。稳健档的性格应该是「宁可少进一颗，
     * 也不白送自由球」，所以打开；激进档反而该关掉（见下）。
     */
    avoidScratch: true,
    positionPlay: false,
    useSpin: false,
    adaptivePower: false,
    safetyPlay: false,
  },
  TheFarJaw: {
    id: "TheFarJaw",
    zh: "电脑(激进)",
    en: "CPU(Aggressive)",
    aimNoise: 0.01,
    powerJitter: 0.05,
    evaluateCandidates: true,
    minCutCos: 0.2,
    /**
     * v1.19.2：激进档**也**防摔袋。
     *
     * 一度改成 false 想让它「更冒险」，实测摔袋 9.0%/杆 —— 玩家看到的是
     * 「电脑老把白球打进袋」，那是低级失误，不是激进。激进应该体现在
     * 「打得快、选袋更贪」，而不是送自由球。
     */
    avoidScratch: true,
    /**
     * v1.19.2：激进档**会**按袋口价值选袋（角袋优于中袋、机会球优先收、
     * 停位方向朝剩余球群）。这是它与稳健档拉开差距的地方 —— 同样是
     * 「挑最容易进的球」，激进档还知道「进哪个袋对下一杆更顺」。
     * 真正的走位控制（高低杆、加塞、多步前瞻）仍然只有专业档有。
     */
    positionPlay: true,
    useSpin: false,
    adaptivePower: true,
    safetyPlay: false,
  },
  Professional: {
    id: "Professional",
    zh: "电脑(专业)",
    en: "CPU(Pro)",
    // 1.5 毫弧度：2 米外偏移约 3mm，小于球半径的 1/10。
    // v1.3.91：这只是**基准值**，实际出杆噪声由 decision/error.ts 按击球
    // 难度动态缩放（简单球 ×0.5 近乎必进，高难球 ×3 左右会打丢），
    // 不再是一个恒定不变的「零误差」—— 那样会变成无脑百分百进球的神仙球。
    aimNoise: 0.0015,
    powerJitter: 0,
    evaluateCandidates: true,
    // 只打切球角余弦 ≥0.34（约 70° 以内）的球，太薄的球不冒险
    minCutCos: 0.34,
    avoidScratch: true,
    positionPlay: true,
    useSpin: true,
    adaptivePower: true,
    safetyPlay: true,
    // ── v1.3.91：专业档独有能力 ──
    /**
     * v1.19.1：按**实测命中率**重标定（原 0.72 是拍脑袋的经验值）。
     *
     * 40 局 / 333 杆进攻的标定结果（botmatch --rack --pro）：
     *   难度 0.1→94%  0.2→92%  0.3→86%  0.4→64%  0.5→65%  0.6→45%  0.7→0%
     * 也就是说旧阈值 0.72 允许 AI 去打**成功率不到五成**的球 —— 这正是
     * 「专业档看起来不专业」最直接的来源：不是打不进简单球，是根本不该打
     * 那些球。职业选手在五成上下的球面前首选防守，而不是硬搏。
     *
     * 0.65 对应实测约 67% 命中率：仍会主动进攻机会球，但不再把「半吊子球」
     * 当机会打。散局实测命中率 86%、摔袋率从 3.5% 降到 2.1%。
     */
    offenseThreshold: 0.65,
    lookaheadDepth: 3, // 向前预判 3 颗球的走位衔接
    useDefense: true, // 启用三种防守策略池
    useBreakEval: true, // 评估炸球收益与风险
    useClearanceOrder: true, // 难点球优先的清台顺序
    useSideSpin: true, // 允许左右加塞
    useJump: true, // 贴球场景允许扎杆备选
    useTempo: true, // 思考时长随复杂度变化
    useBreakout: true, // 无球可打时主动破堆（K 球）
    useCombo: true, // 无球可打时先尝试组合球（接力）
    useBank: true, // 再试翻袋（一库）
    strictCandidateVeto: true, // ghost 可达性 + 贴库进口角硬否决
  },
}

/** 由 URL 的 bot 参数取难度档位，未知值退回稳健档 */
export function difficultyFor(botName: string | null | undefined):
  DifficultyProfile {
  if (botName === "TheFarJaw") return DIFFICULTY.TheFarJaw
  if (botName === "Professional") return DIFFICULTY.Professional
  return DIFFICULTY.ClawBreak
}

/**
 * 按力度抖动系数扰动计划力度。
 * 抖动用均匀分布而非高斯：高斯尾部可能偶发出极端力度（爆冲或软杆），
 * 均匀分布把误差严格限制在 ±powerJitter 内，观感是「力度不稳」而不是「抽风」。
 */
export function jitterPower(power: number, jitter: number): number {
  if (jitter <= 0) return power
  return power * (1 + (Math.random() * 2 - 1) * jitter)
}
