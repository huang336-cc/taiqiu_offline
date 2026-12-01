/**
 * 皮肤 / 外观静态数据表 —— 从 settings.ts 抽取（结构优化，行为零改动）。
 *
 * 本模块只含纯数据定义与按 id 查找的 getter，不含任何 localStorage 读写或
 * 设备检测逻辑；因此可被 view / utils 等多处安全复用，不触碰运行时状态。
 * 从 settings.ts 重新导出，外部 import 路径保持不变。
 */

/** 皮肤列表 */
export interface SkinDef {
  id: string
  name: string
  /** 球杆前段色 */
  shaftColor: number
  /** 球杆后段色 */
  buttColor: number
  /** 杆头色 */
  tipColor: number
  /** 台呢色 */
  clothColor: number
  /** 库边色 */
  cushionColor: number
  /** 台呢阴影色 */
  clothshadeColor: number
}

export const SKINS: SkinDef[] = [
  {
    id: "classic",
    name: "经典原木",
    shaftColor: 0xe3c79a,
    buttColor: 0x6a4a1a,
    tipColor: 0x4a7c9a,
    clothColor: 0xdac39e,
    cushionColor: 0xba934e,
    clothshadeColor: 0x896e42,
  },
  {
    id: "emerald",
    name: "翡翠绿",
    shaftColor: 0x4f8f5e,
    buttColor: 0x11401f,
    tipColor: 0x3a5a7a,
    clothColor: 0x2a7a3a,
    cushionColor: 0x1a5a2a,
    clothshadeColor: 0x1a3a1a,
  },
  {
    id: "crimson",
    name: "赤焰红",
    shaftColor: 0xb56a55,
    buttColor: 0x5a1414,
    tipColor: 0x6a0a0a,
    clothColor: 0x8a2a2a,
    cushionColor: 0x6a1a1a,
    clothshadeColor: 0x4a0a0a,
  },
  {
    id: "sapphire",
    name: "蓝宝石",
    shaftColor: 0x5a78b8,
    buttColor: 0x0a1840,
    tipColor: 0x2a4a7a,
    clothColor: 0x1a3a8a,
    cushionColor: 0x0a2a6a,
    clothshadeColor: 0x0a1a4a,
  },
  {
    id: "golden",
    name: "金辉",
    shaftColor: 0xe8c878,
    buttColor: 0x4a2a0a,
    tipColor: 0x6a4a0a,
    clothColor: 0x8a6a2a,
    cushionColor: 0x6a4a1a,
    clothshadeColor: 0x4a2a0a,
  },
]

export function getSkin(id: string): SkinDef {
  return SKINS.find((s) => s.id === id) ?? SKINS[0]
}

/**
 * 台球桌皮肤（item 5）。
 *
 * 与 SKINS（同时改台呢+球杆）不同，本系统**只**作用于球台本体：
 * 台呢(cloth)、库边(cushion)、桌框(wood)、装饰线条与边缘发光特效。
 * 不改球杆模型、球模型、击球动画，也不动球桌尺寸/袋口/碰撞体。
 *
 * 全部为程序化 Canvas 贴图（见 tableskinfactory.ts），离线可用、零版权风险。
 *
 * 字段说明：
 * - clothColor / clothColor2：台呢底色（渐变两端）。
 * - clothTexture：台呢纹理类型（决定程序化图案：裂纹/霓虹灯带/云纹/全息/果冻等）。
 * - cushionColor：库边色。
 * - frameColor / frameGlow：桌框底色与发光色（frameGlow=0 表示无发光）。
 * - edgeGlow：桌沿装饰发光边色（0 表示无）；以细发光环呈现，属纯装饰。
 * - kind：贴图生成方式，对应 tableskinfactory.ts 的分支。
 * - swatch：UI 缩略图背景（CSS 渐变）。
 */
export interface TableSkinDef {
  id: string
  name: string
  kind:
    | "classic"
    | "emerald"
    | "crimson"
    | "sapphire"
    | "golden"
    | "obsidian"
    | "lava"
    | "neon"
    | "crimsonGold"
    | "holo"
    | "candy"
    | "emeraldGold"
    | "violet"
  /** 台呢渐变两端色 */
  clothColor: number
  clothColor2: number
  /** 台呢纹理类型（程序化图案） */
  clothTexture:
    | "none"
    | "velvet"
    | "gild"
    | "glass"
    | "lava"
    | "neonstrip"
    | "cloud"
    | "holo"
    | "candy"
    /**
     * 【v1.4.4】经典 5 款独有底纹。
     *
     * 此前 classic/emerald/crimson/sapphire/golden 五款**共用 velvet**，
     * 只有颜色不同、图案完全一致，选皮肤时看不出差别。现各配一款。
     *
     * ⚠️ 设计硬约束（承接 v1.3.88 教训）：台呢是绒面，**不能出现等间距
     * 的线/格/条纹**（v1.3.87 的规则正弦、v1.3.88 的斜线菱格都在实机
     * 俯视全屏下变成「格子布」被判定为假）。因此这 5 款一律走
     * 「各向异性噪声 / 域扭曲噪声 / 随机分叉线」等有机手法，无规则周期。
     */
    | "worsted" // 经典原木：精纺顺毛（各向异性噪声，沿长边走向）
    | "leafvein" // 翡翠绿：叶脉（域扭曲噪声产生的有机流线）
    | "flame" // 赤焰红：火焰暗纹（域扭曲 + 上扬调制）
    | "icecrack" // 蓝宝石：冰裂（随机分叉裂纹，wrap-safe）
    | "goldleaf" // 金辉：金箔龟裂（碎裂网 + 金箔斑）
  cushionColor: number
  frameColor: number
  /** 桌框发光色（emissive），0 表示不发光 */
  frameGlow: number
  /** 桌沿装饰发光边色（纯装饰细环），0 表示无 */
  edgeGlow: number
  /**
   * 【v1.4.4】桌沿菱形镶点色。
   *
   * GLTF 模型自带 `diamond` 几何（p8 八球 224 顶点、threecushion 三库 368
   * 顶点，沿桌沿均匀分布的小菱点），但此前在 assets.ts 里被硬编码成
   * 哑光浅金 `0xc9a86a`，13 款主题共用一色 —— 换皮肤时镶点永远一个样。
   * 现按主题配：经典款哑光黄铜/古铜、鎏金款亮金、特效款发光色。
   *
   * ⚠️ snooker / d-snooker 模型没有 diamond 几何，该类玩法不显示镶点
   * （模型固有限制，非本版回归）。
   */
  diamondColor: number
  /** 镶点自发光强度，0 = 不发光（特效款 >0，让镶点跟着主题发亮） */
  diamondGlow: number
  /**
   * 【v1.4.4】库边金属感 0~0.35。
   *
   * 此前库边只有一句 `mat.color.set(cushionColor)` —— 没有任何材质参数，
   * 所有主题的库边都是同一档塑料感。现按主题分级：经典款近乎哑光橡胶
   * （0.02），鎏金/全息款偏金属（0.18~0.30）。
   */
  cushionMetal: number
  /**
   * 【v1.4.4】台面标志元素（开球线 / 置球点 / 中点）的样式。
   *
   * 这些是真实球桌的**规则元素**（任何正规球台都有），与 v1.2.11 删掉的
   * 品牌 LOGO 圆盘不是一回事。此前台面只有底纹、没有任何标志，俯视看过去
   * 就是一整片纯色绒面，13 款之间也缺少可辨识的「桌上细节」。
   *
   * 实现为「独立透明覆盖层」（tableskinfactory.getClothMarksTexture）：
   * 台呢贴图是 repeat(2,2) 平铺的，元素画进去会被重复 4 次，因此必须另起
   * 一张 repeat(1,1) 的整台贴图。
   *
   * 调性分级：经典款低透明度、细线、哑光点；特效款高透明度 + 自发光。
   */
  markStyle: {
    /** 线/点颜色 */
    color: number
    /** 线透明度 0~1（经典款 0.45~0.55 克制，特效款 0.9~1.0 张扬） */
    alpha: number
    /** 线宽（px，基于 2048 宽的整台贴图，≈7px/m） */
    width: number
    /** 置球点样式 */
    spot: "pearl" | "gem" | "gold" | "frost" | "obsidian" | "glow" | "candy"
    /** 自发光强度 0~1（0 = 不发光） */
    glow: number
    /** 开球线是否画成虚线（糖果/经典款用） */
    dotted?: boolean
  }
  swatch: string
}

/**
 * v1.8.6：**球桌外观下线，只保留「经典原木」**。
 *
 * 此前这里有 13 款皮肤（经典原木 / 翡翠绿 / 赤焰红 / 蓝宝石 / 金辉 / 黑曜石黑 /
 * 熔岩裂纹 / 霓虹蓝紫 / 朱红鎏金 / 全息银 / 粉色糖果 / 翡翠鎏金 / 紫夜流光），
 * 主菜单「外观定制 → 球桌外观」进入二级面板逐款切换。用户要求只保留原木，
 * 因此选项、面板与其余 12 套配色一并移除。
 *
 * 保留的 `classic` 即「原木框 + 墨绿台呢」：台呢/库边/木框三者成一套协调主题，
 * 也是历史默认值 —— 旧存档里存的其它 id 会在 `getTableSkin()` 里回退到本款，
 * 不会白屏或报错。
 *
 * `TableSkinDef` 的 `kind` / `clothTexture` 联合类型保留全部字面量：贴图工厂
 * （tableskinfactory.ts）的分支仍需通过类型检查，实际运行时只会走 `classic`。
 */
export const TABLE_SKINS: TableSkinDef[] = [
  // v1.8.6：唯一保留的款式（原木框 + 墨绿台呢）。
  {
    id: "classic",
    name: "经典原木",
    kind: "classic",
    clothColor: 0x1f6b34,
    clothColor2: 0x124a22,
    clothTexture: "worsted",
    cushionColor: 0x0e3a1a,
    frameColor: 0x6a4a1a,
    frameGlow: 0,
    edgeGlow: 0,
    diamondColor: 0xc9a86a,
    diamondGlow: 0,
    cushionMetal: 0.02,
    markStyle: { color: 0xf2ead6, alpha: 0.72, width: 5, spot: "pearl", glow: 0, dotted: true },
    swatch: "linear-gradient(135deg,#1f6b34 0%,#6a4a1a 100%)",
  },
]

/** v1.8.6：只剩经典原木；传入任何历史 id（obsidian / lava …）都回退到它。 */
export function getTableSkin(id: string): TableSkinDef {
  return TABLE_SKINS.find((s) => s.id === id) ?? TABLE_SKINS[0]
}

/**
 * 球杆主题（item 2：增加球杆元素）。
 * - auto：球杆颜色跟随所选台面皮肤（修复「球杆颜色不随球桌变化」）。
 * - 其余：程序化贴图主题，见 cuetexturefactory.ts。
 * kind 决定贴图生成方式；accent 用于 UI 色块与（auto 时）强调色。
 */
export interface CueThemeDef {
  id: string
  name: string
  kind:
    | "auto"
    | "dragon"
    | "azure"
    | "minions"
    | "peppa"
    | "qilin"
    | "ultraman"
    | "moyunlongque"      // 墨云龙阙
    | "qingzhutingfeng"   // 青竹听风
    | "fengyuliujin"      // 凤羽鎏金
    | "qianliyanshan"     // 千里砚山
    | "xinghedanmang"     // 星核暗芒
    | "nihongsuguang"     // 霓虹溯光
    | "xukonglilie"       // 虚空裂隙
    | "youciyeying"       // 幽刺夜影
    | "jinhuofengfeng"    // 烬火焚风
    | "yuntianghuanmeng"  // 云糖幻梦
    | "bingjingxuepo"     // 冰晶雪魄
    | "wanxiangquanzhang" // 万象权杖
  /** UI 色块渐变（左=杆身，右=杆尾） */
  swatch: string
  accent: number
  /**
   * 材质光泽（MeshPhongMaterial.shininess）。
   * 值越大越亮/越光滑（玻璃、冰晶、抛光金属）；越小越哑光（石砚、磨砂金属、粗陶）。
   * shaft 作用于杆身段，butt 作用于杆尾段。
   */
  finish?: { shaft: number; butt: number }
  /**
   * 【v1.4.3】烘焙在贴图上的「定向光照」强度倍率（默认 1）。
   *
   * 与 finish 是两件事：finish 控制 MeshPhongMaterial.shininess（运行时
   * 真实光源的高光锐度），relief 控制贴图里预先烘焙的圆柱周向明暗
   * （主高光带 + 背光暗面 + 轮廓反光），决定"有没有体积感"。
   * 两者互补：哑光材质同样有圆柱体积，镜面材质则额外锐利。
   *
   *   < 1：石砚 / 柔雾硅胶等刻意扁平的雾面；
   *   > 1：玻璃、冰晶、抛光金属，以及整体过暗、
   *        不靠明暗轮廓就说不清形体的深色主题。
   */
  relief?: number
}

export const CUE_THEMES: CueThemeDef[] = [
  {
    id: "auto",
    name: "随台面",
    kind: "auto",
    swatch: "linear-gradient(135deg,#d2b48c 0%,#1a1a1a 100%)",
    accent: 0xd2b48c,
  },
  {
    id: "dragon",
    name: "屠龙斩",
    kind: "dragon",
    swatch: "linear-gradient(135deg,#caa23a 0%,#3a0d0d 100%)",
    accent: 0xcaa23a,
    relief: 0.85,
  },
  {
    id: "azure",
    name: "青龙",
    kind: "azure",
    swatch: "linear-gradient(135deg,#5fd0e0 0%,#093b54 100%)",
    accent: 0x5fd0e0,
    relief: 0.85,
  },
  {
    id: "minions",
    name: "小黄人",
    kind: "minions",
    swatch: "linear-gradient(135deg,#f4d000 0%,#1f6fb2 100%)",
    accent: 0xf4d000,
    relief: 0.85,
  },
  {
    id: "peppa",
    name: "小猪佩奇",
    kind: "peppa",
    swatch: "linear-gradient(135deg,#ff9ec4 0%,#ff6fa8 100%)",
    accent: 0xff9ec4,
    relief: 0.90,
  },
  {
    id: "qilin",
    name: "火麒麟",
    kind: "qilin",
    swatch: "linear-gradient(135deg,#ffd24a 0%,#d8320a 100%)",
    accent: 0xff7a1f,
    relief: 0.85,
  },
  {
    id: "ultraman",
    name: "奥特曼",
    kind: "ultraman",
    swatch: "linear-gradient(135deg,#e8eef2 0%,#c81f1f 100%)",
    accent: 0xe8eef2,
    relief: 1.15,
  },
  // ===== 12 款特色球杆皮肤（v1.3.23 新增，v1.3.51 重做分区贴图与材质光泽）=====
  {
    id: "moyunlongque",
    name: "墨云龙阙",
    kind: "moyunlongque",
    swatch: "linear-gradient(135deg,#3a3320 0%,#0c0a07 100%)",
    accent: 0xc9a24a,
    relief: 1.15,
    // 乌木哑光 + 暗金浮刻：低调厚重
    finish: { shaft: 22, butt: 18 },
  },
  {
    id: "qingzhutingfeng",
    name: "青竹听风",
    kind: "qingzhutingfeng",
    swatch: "linear-gradient(135deg,#bfe3a0 0%,#3f7d2f 100%)",
    accent: 0x9fd67a,
    relief: 1.00,
    // 竹质素雅温润：微弱光泽
    finish: { shaft: 34, butt: 28 },
  },
  {
    id: "fengyuliujin",
    name: "凤羽鎏金",
    kind: "fengyuliujin",
    swatch: "linear-gradient(135deg,#1a1410 0%,#caa24a 100%)",
    accent: 0xe8c878,
    relief: 1.20,
    // 黑檀 + 鲍鱼贝虹彩 + 鎏金：明显光泽
    finish: { shaft: 62, butt: 55 },
  },
  {
    id: "qianliyanshan",
    name: "千里砚山",
    kind: "qianliyanshan",
    swatch: "linear-gradient(135deg,#8a99a0 0%,#39474d 100%)",
    accent: 0x6b7d85,
    relief: 0.75,
    // 石砚哑光雾面 / 粗陶磨砂：几乎无高光
    finish: { shaft: 12, butt: 10 },
  },
  {
    id: "xinghedanmang",
    name: "星核暗芒",
    kind: "xinghedanmang",
    swatch: "linear-gradient(135deg,#1b2a4a 0%,#05060a 100%)",
    accent: 0x39c6ff,
    relief: 1.25,
    // 深空哑光黑 + 金属磨砂
    finish: { shaft: 28, butt: 22 },
  },
  {
    id: "nihongsuguang",
    name: "霓虹溯光",
    kind: "nihongsuguang",
    swatch: "linear-gradient(135deg,#ff7be0 0%,#3a1d6e 100%)",
    accent: 0xff5fd0,
    relief: 1.35,
    // 半透玻璃 / 多边形切面镜面反光
    finish: { shaft: 88, butt: 70 },
  },
  {
    id: "xukonglilie",
    name: "虚空裂隙",
    kind: "xukonglilie",
    swatch: "linear-gradient(135deg,#2a1840 0%,#050507 100%)",
    accent: 0x9b5cff,
    relief: 1.20,
    // 纯哑光炭黑金属
    finish: { shaft: 18, butt: 15 },
  },
  {
    id: "youciyeying",
    name: "幽刺夜影",
    kind: "youciyeying",
    swatch: "linear-gradient(135deg,#3a3a42 0%,#0d0d10 100%)",
    accent: 0xb8a0d8,
    relief: 1.05,
    // 炭黑金属 + 贝母珠光 + 真皮
    finish: { shaft: 42, butt: 34 },
  },
  {
    id: "jinhuofengfeng",
    name: "烬火焚风",
    kind: "jinhuofengfeng",
    swatch: "linear-gradient(135deg,#ff5a2a 0%,#1a0805 100%)",
    accent: 0xff7a1f,
    relief: 1.30,
    // 黑红熔岩，厚重粗犷
    finish: { shaft: 32, butt: 26 },
  },
  {
    id: "yuntianghuanmeng",
    name: "云糖幻梦",
    kind: "yuntianghuanmeng",
    swatch: "linear-gradient(135deg,#ffe3ef 0%,#c9b6ff 100%)",
    accent: 0xffb8d8,
    relief: 0.95,
    // 半透果冻 / 柔雾硅胶
    finish: { shaft: 72, butt: 62 },
  },
  {
    id: "bingjingxuepo",
    name: "冰晶雪魄",
    kind: "bingjingxuepo",
    swatch: "linear-gradient(135deg,#eaf6ff 0%,#9fc6e0 100%)",
    accent: 0xcfeaff,
    relief: 1.25,
    // 透白冰晶：通透冷调，高光最强
    finish: { shaft: 95, butt: 80 },
  },
  {
    id: "wanxiangquanzhang",
    name: "万象权杖",
    kind: "wanxiangquanzhang",
    swatch: "linear-gradient(135deg,#caa24a 0%,#0c0a07 100%)",
    accent: 0xe8c878,
    relief: 1.15,
    // 黑金撞色金属：局部哑光、局部抛光
    finish: { shaft: 78, butt: 68 },
  },
]

export function getCueTheme(id: string): CueThemeDef {
  return CUE_THEMES.find((t) => t.id === id) ?? CUE_THEMES[0]
}

/**
 * 环境场景（item 4）。背景是一个「盒子房间」（背景 cube），切换场景即
 * 替换盒子的材质贴图 + 调整环境光色调。全部为程序化生成，无外部贴图资源。
 * - wallA/wallB：墙面渐变两端色（顶/底）。
 * - amb/ambI：环境光颜色与强度，营造不同氛围。
 * - kind：场景类别标识（几何构建见 view/sceneenvironment.ts）。
 */
export interface EnvSceneDef {
  id: string
  name: string
  wallA: number
  wallB: number
  amb: number
  ambI: number
  kind:
    | "room"
    | "beach"
    | "snow"
    // v1.8.3：football / basketball / ufc 三个场景已下线
    // v1.8.0：外部资源包新增的三个写实/奇幻环境场景
    | "tea"
    | "cell"
    | "seed"
    // v1.14.0：资源包「极简」空房间
    | "min"
  swatch: string
  /**
   * 实景照片背景（Request D）：命中该项时，游戏背景直接用该照片做全屏
   * 实景，而非程序化纯色贴图。其余场景留空，仍用程序化贴图。
   */
  photo?: string
}

export const ENV_SCENES: EnvSceneDef[] = [
  { id: "room", name: "室内", wallA: 0x3a3f4b, wallB: 0x2a2e38, amb: 0xbfcad6, ambI: 0.55, kind: "room", swatch: "linear-gradient(135deg,#3a3f4b,#2a2e38)" },
  { id: "beach", name: "沙滩", wallA: 0xf4d9a0, wallB: 0xe0a85e, amb: 0xfff0d0, ambI: 0.72, kind: "beach", swatch: "linear-gradient(135deg,#f4d9a0,#e0a85e)" },
  { id: "snow", name: "雪山", wallA: 0xdbe7f0, wallB: 0xa6bace, amb: 0xeaf2ff, ambI: 0.82, kind: "snow", swatch: "linear-gradient(135deg,#dbe7f0,#a6bace)", photo: "assets/scenes/snow.jpg" },
  // v1.8.3：下线「足球场 / 篮球场 / UFC 八角笼」三个场景。
  // 保留在存档里的旧 id 由 Settings.get() 的白名单校验回落到雪山。
  // v1.8.0：外部资源包 v2 的三个新环境（不含球桌，叠加在常驻球桌上）。
  // wallA 只作为几何壳外的兜底清屏色，这几个场景都是全封闭布景。
  { id: "tea", name: "中式茶室", wallA: 0x6b5138, wallB: 0x3b2b1c, amb: 0xffe6bd, ambI: 0.55, kind: "tea", swatch: "linear-gradient(135deg,#8a6a3e,#3b2b1c)" },
  { id: "cell", name: "细胞培养舱", wallA: 0x2a3e46, wallB: 0x14232a, amb: 0xbfeaf0, ambI: 0.6, kind: "cell", swatch: "linear-gradient(135deg,#3d6a74,#14232a)" },
  { id: "seed", name: "种子胚囊", wallA: 0xa9c46a, wallB: 0x6f8f3f, amb: 0xeaf7c8, ambI: 0.62, kind: "seed", swatch: "linear-gradient(135deg,#c7e08a,#6f8f3f)" },
  // v1.14.0：资源包「极简」空房间。米色墙 + 木地板，纯净视线突出球桌。
  { id: "min", name: "极简", wallA: 0xaca093, wallB: 0x927e63, amb: 0xfff2e0, ambI: 0.68, kind: "min", swatch: "linear-gradient(135deg,#c9bdae,#927e63)" },
]

export function getEnvScene(id: string): EnvSceneDef {
  return ENV_SCENES.find((s) => s.id === id) ?? ENV_SCENES[0]
}
