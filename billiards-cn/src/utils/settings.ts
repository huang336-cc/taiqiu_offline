/**
 * 本地游戏设置（纯离线，存储于 localStorage）
 *
 * 原项目的画质等参数依赖 URL 查询串与在线大厅下发，
 * 单机版改为本地持久化设置，并提供设备性能自适应默认值。
 */

export type QualityLevel = 0 | 1 | 2 | 3 | 4 | 5

export type AimLineMode = "off" | "aim" | "pot" | "walk" | "full"

/** 辅助线档位全集（设置面板 / 迁移共用） */
export const AIM_LINE_MODES: AimLineMode[] = ["off", "aim", "pot", "walk", "full"]

export interface GameSettings {
  /** 画质档位 0~5，越大越精细 */
  lod: QualityLevel
  /** 音效开关 */
  sound: boolean
  /** 音量 0~1 */
  volume: number
  /** 是否显示瞄准辅助线 */
  aimAssist: boolean
  /** 是否已看过新手引导 */
  seenGuide: boolean
  /** 上次选择的玩法 */
  lastRule: string
  /** 是否与电脑对战 */
  vsBot: boolean
  /** 帧率上限：0 表示不限制；v1.18.20 起默认 60（大屏平板 120Hz 下满速渲染会掉到 30fps） */
  fpsCap: number
  /**
   * v2.19.0：辅助线档位（替代旧「辅助线长度」targetLineLength 0~3）。
   * - off：全部隐藏；
   * - aim：仅母球→目标球实线（含幽灵球环）；
   * - pot：实线 + 目标球→袋口/停位虚线（不显示撞库反弹续段）；
   * - walk：再加母球走位线（青色），撞库反弹后只显示半程；
   * - full：三条线全开，反弹全程显示（到停位/落袋）。
   */
  aimLineMode: AimLineMode
  /** 进球辅助线总开关：实线（母球→碰撞点）+ 虚线（碰撞点→袋口） */
  aimLine: boolean
  /**
   * v2.18.9：自由训练「写实档」标记。写实档会同时关掉球杆延长线与进球预测线，
   * 但它只在自由训练里提供入口；带上这个标记后，进入对局（非自由训练）会自动
   * 恢复两条辅助线，避免一次误点写实导致对局里预测线永远消失。
   */
  fanRealistic: boolean
  /** 横向瞄准角度滑动条开关（悬浮 2D UI） */
  aimSlider: boolean
  /** 皮肤选择 */
  skin: string
  /** 球杆主题（item 2）：natural=经典原木素杆（跟随球杆皮肤），其余为独立主题贴图 */
  cueTheme: string
  /** 台球桌皮肤（item 5）：仅影响台呢/桌框/装饰纹理与边缘特效，不改球杆与球 */
  tableSkin: string
  /** 环境场景（item 4）：room=室内，其余为新增主题 */
  scene: string
  /** 是否保留三个视角（跟随 / 俯视 / 母球视角），关闭则仅保留前两个 */
  keepAllViews: boolean
  /** 界面语言：zh=中文，en=英文 */
  language: "zh" | "en"
  /** 界面主题（v1.16.0 全新三套）：felt=墨绿绒，ivory=象牙纸（默认），midnight=霓虹夜。
   *  与「奥特曼的台球」新 UI 完全一致，同时驱动首页与游戏内弹窗。 */
  uiTheme: "felt" | "ivory" | "midnight"
  /** v1.8.12：白球击球点圆点透明度（0.1~1）。调低可避免蓝色圆点遮挡视野。 */
  spinDotOpacity: number
  /** v1.18.12：白球操作弹窗整体透明度（0.2~1）。调低让整个面板淡化、不遮挡球台视野。 */
  cuePopupOpacity: number
  /**
   * v1.20.0：开球权规则。winner = 上一局胜者开球；alternate = 双方轮流开球。
   * 仅 8 球 / 9 球生效，斯诺克固定玩家先开（见 utils/breakorder.ts）。
   */
  breakRule: BreakRule
  /**
   * v1.21.3：首局开球方。player = 本地玩家先开，bot = 电脑先开。
   * 只在没有上一局记录（新系列赛第一局）时生效；之后各局仍看 breakRule。
   * 仅首页「设置 → 开球权」可改，局内设置不提供。
   */
  openingBreak: "player" | "bot"
  /** v2.6.0：瞄准灵敏度三档（0.6 低 / 1 标准 / 1.4 高），见 events/gesture-config.ts */
  aimSensitivity: number
  /**
   * v2.14.0：操作方式。
   * - classic：底部操作栏（横向力度条 + 击球按钮），默认；
   * - immersive：沉浸操作 —— 杆后视角 + 左下常驻白球盘 + 右侧竖向拉杆（下拉蓄力、松手击球），
   *   击球时隐藏操作层并切全景运镜。
   */
  controlScheme: "classic" | "immersive"
}

const STORAGE_KEY = "billiards_cn_settings_v1"
/** v1.1.10：seenGuide 独立轻量 key，主 key 写入失败时兜底 */
const SEEN_GUIDE_KEY = "billiards_cn_seenGuide_v1"

const DEFAULTS: GameSettings = {
  lod: 3,
  sound: true,
  // v1.2.28：音量默认最大（1.0）。此前默认 0.8，用户希望开局面即最大音量。
  volume: 1,
  aimAssist: true,
  seenGuide: false,
  lastRule: "eightball",
  vsBot: false,
  // v1.18.20：默认锁 60 帧。此前默认 0（不限），而 120Hz 平板会按 120fps
  // 索要渲染，GPU 直接被压到 30fps 以下；锁 60 后每帧预算翻倍，帧率反而更稳。
  fpsCap: 60,
  // v2.19.0：「辅助线长度」升级为「辅助线档位」，默认「对准+进球线」（标准）。
  aimLineMode: "pot",
  aimLine: true,
  fanRealistic: false,
  aimSlider: true,
  skin: "classic",
  // v1.22.1：删除「随台面」主题，默认改为经典原木素杆（无贴图、取球杆皮肤色）
  cueTheme: "natural",
  // v1.3.21：台球桌外观默认经典原木（原「台球桌颜色」首款，已合入统一外观设置）
  tableSkin: "classic",
  // v1.21.2：默认场景改为「极简」——米色墙 + 木地板，视线干净、突出球桌。
  // 用户一旦在首页选过场景就写入存档，之后每次启动都沿用（见下方白名单校验）。
  scene: "min",
  // v1.1.8：默认保留三个视角（跟随 / 俯视 / 母球视角）
  keepAllViews: true,
  // v1.3.19：界面语言默认中文
  language: "zh",
  // v1.16.0：界面主题默认象牙纸（ivory）
  uiTheme: "ivory",
  // v1.8.12：击球点圆点默认全不透明（保持原有观感），用户可自行调低
  spinDotOpacity: 1,
  // v1.18.12：白球弹窗整体默认全不透明（保持原有观感），用户可自行调低
  cuePopupOpacity: 1,
  // v1.20.0：开球权默认「胜方开球」——上一局赢的人下一局继续开球。
  // 一旦用户在设置里改过就写进存档，之后每次启动都沿用，不再回到推荐值。
  breakRule: "winner",
  // v1.21.3：首局默认玩家先开（与旧行为一致）
  openingBreak: "player",
  // v2.6.0：瞄准灵敏度默认标准档
  aimSensitivity: 1,
  // v2.14.0：操作方式默认经典（老用户零变化），首页设置可切到沉浸
  controlScheme: "classic",
}


import { normalizeGestureSensitivity } from "../events/gesture-config"
import { ENV_SCENES, SKINS, TABLE_SKINS, CUE_THEMES, DEFAULT_SCENE_ID, getSkin, getTableSkin, getCueTheme, getEnvScene } from "./skin-catalog"
import type { BreakRule } from "./breakorder"
export { SKINS, TABLE_SKINS, CUE_THEMES, ENV_SCENES, getSkin, getTableSkin, getCueTheme, getEnvScene }
export type { SkinDef, TableSkinDef, CueThemeDef, EnvSceneDef } from "./skin-catalog"


/**
 * 根据设备能力推荐画质档位。
 * 依据：设备内存、CPU 核心数、屏幕像素比与 GPU 名称。
 */
export function detectRecommendedLod(): QualityLevel {
  try {
    const nav = navigator as Navigator & {
      deviceMemory?: number
      hardwareConcurrency?: number
    }
    const mem = nav.deviceMemory ?? 4
    const cores = nav.hardwareConcurrency ?? 4
    const dpr = globalThis.devicePixelRatio ?? 1

    let score = 0
    if (mem >= 8) score += 3
    else if (mem >= 6) score += 2
    else if (mem >= 4) score += 1

    if (cores >= 8) score += 3
    else if (cores >= 6) score += 2
    else if (cores >= 4) score += 1

    // 高像素密度面板基本只出现在中高端机型上，给一档加分。
    //
    // 旧代码写成 `if (dpr >= 3) score += 1 else if (dpr >= 2) score += 1` ——
    // 两个分支加的分一模一样，等价于「dpr ≥ 2 即 +1」，dpr ≥ 3 的额外权重
    // 从未生效（分级表里因此少了整整一档）。渲染分辨率已由像素预算 + 自适应
    // 缩放兜底（见 utils/webgl.ts），DPR 在这里只作为「面板素质」的弱信号，
    // 故合并为一条判据，不再给 dpr ≥ 3 额外加分。
    if (dpr >= 2) score += 1

    // 检查 GPU 型号，低端 GPU 降档
    const gpu = detectGpu().toLowerCase()
    const lowEnd = ["mali-4", "mali-t", "adreno 3", "adreno 4", "powervr sgx"]
    if (lowEnd.some((g) => gpu.includes(g))) {
      score -= 3
    }

    if (score >= 6) return 4
    if (score >= 4) return 3
    if (score >= 2) return 2
    return 1
  } catch {
    return 2
  }
}

/** 渲染器建好后回填的真实 GPU 型号（见 `setDetectedGpu`）。 */
let detectedGpu = ""

/**
 * 回填真实 GPU 型号。
 *
 * 画质自动分级需要 GPU 型号，但**绝不能**为此新建一个裸 WebGL 上下文
 * （`canvas.getContext("webgl")`）—— 部分机型驱动在创建这个上下文时会直接
 * 令渲染进程崩溃，表现为启动即闪退。改为等 three.js 的正式渲染器建好后，
 * 从它已有的上下文里读 `WEBGL_debug_renderer_info` 再回填：零额外上下文、
 * 零崩溃风险，只是首次启动时分级会晚于渲染器创建（见 utils/webgl.ts）。
 */
export function setDetectedGpu(name: string): void {
  detectedGpu = typeof name === "string" ? name : ""
}

function detectGpu(): string {
  return detectedGpu
}

export class Settings {
  private static cache: GameSettings | null = null
  /** 本次启动是否完全没有存档（首启）。渲染器建好后据此用真实 GPU 型号再校正一次档位。 */
  private static firstRun = false
  /**
   * 会话内的自动降档覆盖值（**不落盘**）。
   *
   * 自适应分辨率触底仍持续掉帧时，容器会降一档画质保帧率（见
   * Container.autoDowngradeLod）。这类降档只在本局有效：既不写进存档
   * （下次启动仍按用户/自动分级给出的档位来），也永不在会话内自动升回去，
   * 避免画质来回跳。所有读档位的地方都走 `Settings.lod()`，因此覆盖值
   * 对渲染层完全透明。
   */
  private static lodOverride: number | null = null

  static get(): GameSettings {
    if (Settings.cache) return Settings.cache
    let loaded: Partial<GameSettings> = {}
    try {
      const raw = globalThis.localStorage?.getItem(STORAGE_KEY)
      if (raw) loaded = JSON.parse(raw)
    } catch {
      loaded = {}
    }
    const isFirstRun = !loaded || Object.keys(loaded).length === 0
    Settings.firstRun = isFirstRun
    const merged: GameSettings = { ...DEFAULTS, ...loaded }
    if (isFirstRun) {
      // 首次启动按设备性能给出推荐画质
      merged.lod = detectRecommendedLod()
    }
    merged.lod = clampLod(merged.lod)
    /**
     * v2.19.0：辅助线档位迁移与白名单校验。
     * 旧存档只有 targetLineLength（0=关闭，1/2/3=不同长度档）：
     * 0 → off；非 0 一律迁到「对准+进球线」（标准档，用户确认的默认）。
     * 脏数据（非法字符串）同样回落。
     */
    const rawAimMode = (loaded as Record<string, unknown>).aimLineMode
    const legacyTLine = (loaded as Record<string, unknown>).targetLineLength
    merged.aimLineMode =
      AIM_LINE_MODES.includes(rawAimMode as AimLineMode)
        ? (rawAimMode as AimLineMode)
        : legacyTLine === 0
          ? "off"
          : "pot"
    /**
     * v1.8.3：场景持久化的同时做白名单校验。
     *
     * 旧存档里可能存着已下线场景（football / basketball / ufc / beach / snow），
     * 或被人为改坏的 id —— 这些 id 在 ENV_SPECS 里没有对应项，
     * applyScene 会拿到 undefined 而抛错。统一回落到当前默认场景（极简）。
     */
    if (!ENV_SCENES.some((s) => s.id === merged.scene)) merged.scene = DEFAULT_SCENE_ID
    /**
     * v1.8.6：球桌外观只剩「经典原木」，旧存档里存的 emerald / obsidian /
     * lava 等 id 一律归一。渲染层本来就有 `getTableSkin()` 回退兜底，
     * 这里再做一次是为了让存档值与 UI 一致，避免设置面板 / 3D 预览拿到
     * 一个已经不存在、但又不为空字符串的 id。
     */
    merged.tableSkin = "classic"
    /**
     * v1.16.0：全新三套主题 felt / ivory / midnight。
     * 旧存档 paper → ivory、arcade → midnight 平滑迁移，避免老玩家主题被重置；
     * 其余脏数据回落到默认 ivory，保证 <html data-ui-theme> 只写合法值。
     */
    // 旧存档值不在当前联合类型内，比较前放宽为 string（历史迁移用）
    const legacyTheme: string = merged.uiTheme
    if (legacyTheme === "paper") merged.uiTheme = "ivory"
    else if (legacyTheme === "arcade") merged.uiTheme = "midnight"
    if (merged.uiTheme !== "felt" && merged.uiTheme !== "ivory" && merged.uiTheme !== "midnight") {
      merged.uiTheme = "ivory"
    }
    /**
     * v1.8.12：击球点圆点透明度白名单校验。旧存档无该字段（merge 后为默认 1），
     * 脏数据统一夹到 [0.1, 1]，避免 opacity=0（圆点彻底消失）或 NaN。
     */
    if (!Number.isFinite(merged.spinDotOpacity)) merged.spinDotOpacity = 1
    merged.spinDotOpacity = Math.min(1, Math.max(0.1, merged.spinDotOpacity))
    /**
     * v1.18.12：白球弹窗整体透明度白名单校验。范围 [0.2, 1]，避免全透明导致面板无法操作。
     */
    if (!Number.isFinite(merged.cuePopupOpacity)) merged.cuePopupOpacity = 1
    merged.cuePopupOpacity = Math.min(1, Math.max(0.2, merged.cuePopupOpacity))
    /**
     * v1.18.20：帧率上限白名单。只接受 0(不限)/30/60/90/120，
     * 脏数据（旧存档没有该字段时 merge 已给 60）一律回落到 60。
     */
    if (!Number.isFinite(merged.fpsCap)) merged.fpsCap = 60
    if ([0, 30, 60, 90, 120].indexOf(merged.fpsCap) < 0) merged.fpsCap = 60
    /**
     * v1.20.0：开球权白名单。旧存档 merge 后为默认 "winner"；
     * 脏数据（null / 其他字符串）一律回落到 "winner"，避免 nextStarter 走错分支。
     */
    if (merged.breakRule !== "winner" && merged.breakRule !== "alternate") {
      merged.breakRule = "winner"
    }
    /**
     * v1.21.3：首局开球方白名单。旧存档 merge 后为默认 "player"；
     * 脏数据一律回落到玩家先开，避免 nextStarter 走错分支。
     */
    if (merged.openingBreak !== "player" && merged.openingBreak !== "bot") {
      merged.openingBreak = "player"
    }
    // v2.6.0：瞄准灵敏度只接受 0.6 / 1 / 1.4 三档，脏数据回落标准档
    merged.aimSensitivity = normalizeGestureSensitivity(merged.aimSensitivity)
    // v2.14.0：操作方式白名单，脏数据回落经典模式
    if (merged.controlScheme !== "classic" && merged.controlScheme !== "immersive") {
      merged.controlScheme = "classic"
    }
    /**
     * v1.21.3：音效开关已从首页与局内设置删除，音效固定开启。
     * 旧存档里可能留着 false，这里统一纠正，否则用户会「删了开关却仍然没声音」。
     */
    /**
     * v1.22.1：「随台面」主题已删除，默认改为经典原木素杆。
     * 旧存档里存的 "auto" 以及任何已下线/被改坏的 id 一律归一到 "natural"，
     * 否则 getCueTexture 拿到不存在的 id 会走 undefined 分支、球杆可能无材质。
     */
    if (!CUE_THEMES.some((t) => t.id === merged.cueTheme)) merged.cueTheme = "natural"
    merged.sound = true
    // v1.2.11 #F10：横向瞄准滑动条不再可关闭，强制恒 true。
    // 旧存档可能存了 false，这里纠正；UI 开关已从 help.html 删除。
    merged.aimSlider = true
    Settings.cache = merged
    return merged
  }

  static set<K extends keyof GameSettings>(key: K, value: GameSettings[K]) {
    const s = Settings.get()
    s[key] = value
    // 用户/浮层显式改档位时，作废会话内的自动降档覆盖值
    if (key === "lod") Settings.lodOverride = null
    Settings.save()
  }

  static update(patch: Partial<GameSettings>) {
    const s = Settings.get()
    Object.assign(s, patch)
    Settings.save()
  }

  static save() {
    try {
      const s = Settings.get()
      /**
       * v1.8.8：uiTheme 是**跨页面共享**的字段 —— play.html 里的「界面主题」
       * 按钮由一段内联脚本直接写 localStorage，不走 Settings。
       * 而 Settings 持有自己的内存 cache，若这里直接写 cache，
       * 用户在局内切到 midnight 后再调一次音量，就会把 uiTheme 回退成页面
       * 加载时的旧值（刷新后主题"自己变回去"）。
       * 写盘前先从磁盘取一次最新值，保证外部写入不被覆盖。
       */
      try {
        const raw = globalThis.localStorage?.getItem(STORAGE_KEY)
        if (raw) {
          const disk = JSON.parse(raw)
          if (
            disk &&
            (disk.uiTheme === "felt" ||
              disk.uiTheme === "ivory" ||
              disk.uiTheme === "midnight")
          ) {
            s.uiTheme = disk.uiTheme
          }
        }
      } catch {
        /* 磁盘内容损坏：按内存值写回即可 */
      }
      globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(s))
    } catch (e) {
      // v1.1.10：不再静默吞错。鸿蒙 WebView 在低内存/折叠恢复时可能抛
      // QuotaExceededError，静默会导致 seenGuide 等状态只活在内存 cache，
      // 冷启动后丢失。这里打印警告 + 尝试写独立轻量 key 兜底。
      console.warn("[Settings] localStorage 写入失败，尝试兜底", e)
      Settings.fallbackWriteSeenGuide()
    }
  }

  /**
   * v1.1.10：标记新手引导已完成，三通道写入。
   *
   * 1. 内存 cache（Settings.cache.seenGuide = true）
   * 2. 主 localStorage key（billiards_cn_settings_v1）
   * 3. 独立轻量 key（billiards_cn_seenGuide_v1）—— 主 key 因配额/序列化失败时兜底
   * 4. globalThis.__billiardsSeenGuide —— 进程内兜底（折叠恢复不重启进程时有效）
   *
   * 任意一个通道成功即可，finish() 调用此方法。
   */
  static markSeenGuide() {
    const s = Settings.get()
    s.seenGuide = true
    ;(globalThis as any).__billiardsSeenGuide = true
    // 尝试主 key
    try {
      globalThis.localStorage?.setItem(
        STORAGE_KEY,
        JSON.stringify(Settings.get())
      )
    } catch (e) {
      console.warn("[Settings] markSeenGuide 主 key 写入失败", e)
    }
    // 独立轻量 key（写入失败概率远低于主 key）
    try {
      globalThis.localStorage?.setItem(SEEN_GUIDE_KEY, "1")
    } catch (e) {
      console.warn("[Settings] markSeenGuide 兜底 key 写入失败", e)
    }
  }

  /**
   * v1.2.11 #F6：复位 seenGuide（与 markSeenGuide 对称，四通道复位）。
   *
   * 用于设置页「重新打开新手引导」——原 replayTutorial() 只改 localStorage
   * 两个 key 与 globalThis，未更新 Settings.cache.seenGuide，导致
   * hasSeenGuide() 仍读 cache 返回 true → 引导永不显示。
   * 现在四通道同步复位，下次进对局 hasSeenGuide()=false → 显示 1 次，
   * finish()→markSeenGuide 置回 true → 之后再不自动弹。
   */
  static resetSeenGuide() {
    const s = Settings.get();
    s.seenGuide = false;
    (globalThis as any).__billiardsSeenGuide = false;
    try {
      globalThis.localStorage?.setItem(
        STORAGE_KEY,
        JSON.stringify(Settings.get())
      );
    } catch (e) {
      console.warn("[Settings] resetSeenGuide 主 key 写入失败", e);
    }
    try {
      globalThis.localStorage?.removeItem(SEEN_GUIDE_KEY);
    } catch (e) {
      /* 忽略 */
    }
  }

  /**
   * v1.1.10：读取 seenGuide，多通道兜底。
   * 主 key 的 seenGuide || 独立 key || globalThis 内存标记
   */
  static hasSeenGuide(): boolean {
    if ((globalThis as any).__billiardsSeenGuide === true) return true
    const s = Settings.get()
    if (s.seenGuide) return true
    try {
      if (globalThis.localStorage?.getItem(SEEN_GUIDE_KEY) === "1") {
        // 回填 cache，后续读取一致
        s.seenGuide = true
        return true
      }
    } catch {
      /* localStorage 不可用时忽略 */
    }
    return false
  }

  /** save() 失败时的兜底：至少把 seenGuide 写到独立 key */
  private static fallbackWriteSeenGuide() {
    try {
      if (Settings.get().seenGuide) {
        globalThis.localStorage?.setItem(SEEN_GUIDE_KEY, "1")
      }
    } catch {
      /* 彻底不可用时无能为力 */
    }
  }

  static reset() {
    Settings.lodOverride = null
    Settings.cache = { ...DEFAULTS, lod: detectRecommendedLod() }
    Settings.save()
  }

  /** 本次启动是否为首次（无存档）。渲染器建好后据此用真实 GPU 型号再校正一次档位。 */
  static isFirstRun(): boolean {
    return Settings.firstRun
  }

  /**
   * 会话内自动降档：只改运行时取值，不写盘；传 null 撤销覆盖。
   * 只允许降档（调用方保证），因此不会与用户手动选定的档位打架。
   */
  static setLodOverride(lod: number | null): void {
    Settings.lodOverride = lod === null ? null : clampLod(lod)
  }

  /** 设置在别处（帮助浮层/主菜单）被修改后，丢弃缓存重新读取 */
  static reload(): GameSettings {
    Settings.cache = null
    return Settings.get()
  }

  /** 供渲染层读取的画质档位（含会话内的自动降档覆盖值） */
  static lod(): number {
    return Settings.lodOverride ?? Settings.get().lod
  }
}

function clampLod(v: number): QualityLevel {
  const n = Math.round(Number.isFinite(v) ? v : 3)
  return Math.min(5, Math.max(0, n)) as QualityLevel
}

/**
 * 画质档位文案。
 *
 * ⚠️ 必须与实现保持一致（每档实际控制的杠杆见 utils/webgl.ts 与 view/view.ts）：
 *   档 0：DPR 上限 1x、关闭 MSAA、球体 320 面、吊灯不投影、阴影图 512²、各向异性 1
 *   档 1：DPR 上限 1.25x、关闭 MSAA、其余同档 0
 *   档 2：DPR 上限 2x、开启 MSAA、球体 1280 面、阴影图 1024²、各向异性 4
 *   档 3：DPR 上限 2.5x，其余同档 2
 *   档 4：DPR 上限 3x、球体 5120 面、阴影图 2048²、各向异性 8
 *   档 5：DPR 上限 3x、球体 20480 面，其余同档 4
 *
 * 旧文案写「极速（像素风）」「超清（开启抗锯齿）」，与实现不符：引擎从来没有
 * 像素化渲染，MSAA 也不是从档 4 才开。抗锯齿在创建渲染器时按档位决定
 * （档 ≤1 关闭），**改档后需重开对局才生效**，其余杠杆当场生效。
 */
export const QUALITY_LABELS: Record<QualityLevel, string> = {
  0: "极速（关闭抗锯齿，最省电）",
  1: "流畅（低配手机推荐）",
  2: "标准",
  3: "高清（推荐）",
  4: "超清（高分辨率 + 精细阴影）",
  5: "极致（高端手机）",
}
