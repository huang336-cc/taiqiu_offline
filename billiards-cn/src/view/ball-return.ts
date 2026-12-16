import { Group, Mesh, Scene, Vector3 } from "three"
import { State } from "../model/ball"
import { R } from "../model/physics/constants"
import { PocketGeometry } from "./pocketgeometry"

/**
 * v1.8.3：落袋回球 —— 只走写实桌**模型自带**的金色通道与端部集球槽。
 *
 * 与 v1.8.2 的差别（用户反馈驱动）：
 *  1. 删掉 v1.8.2 自建的「侧裙外 U 形槽 + 自造集球盘」——那两块几何是外挂的，
 *     和模型风格不搭，且把桌腿挡住。现在**一颗新几何都不加**。
 *  2. 不再让所有球从同一个入口出发。v1.8.2 统一从 `X_START=1.44`（近侧长边
 *     右端）出发，导致中袋球也「瞬移到底袋入口」。现在每个球从**自己落袋的
 *     那个袋口正下方**开始，沿所在长边的金色框架滚向 −x 端。
 *  3. 集球槽里不再用固定网格槽位（那会把球整齐堆在一角）。改成 2D 刚体
 *     近似：入槽初速 + 摩擦 + 壁面反弹 + 球间分离，球按顺序自然铺开。
 *
 * 模型实测（tools/render/probe-v183-measure.js）：
 *  - 6 个网兜底 z ≈ −0.202 ~ −0.210，中心与物理袋口重合；
 *  - 两条长边的金色框架在 y ≈ ±0.786，z ∈ [−0.42, −0.198]；
 *  - −x 端有一块 z ≈ −0.453 的底板，x ∈ [−1.51, −1.30]，y ∈ [−0.65, 0.65]
 *    —— 这就是模型自带的集球槽，球最后停在它上面。
 *
 * 仍然是纯视觉代理球：`BallMesh` 在 `State.InPocket` 时隐藏原 mesh，
 * 这里另建同 geometry/material 的代理球沿路径走；物理、碰撞、规则、
 * 回放时间轴零改动。
 */

/** 网兜底部高度（球心贴网底时取 −0.205 + R） */
const NET_BOTTOM_Z = -0.205
/**
 * v1.14.3：长边「金色斜通道」的真实几何。
 *
 * 病灶（用户第三次反馈同一个现象）：「进球后球还是没走球桌侧边的斜的进球
 * 通道，是水平飞过去的」。根因是 RAIL_Z 是个**常量** −0.295 —— 从袋口落到
 * 轨道之后，最长的那段滑行（1.4~2.9m）在 z 上完全不变，就是一条水平直线，
 * 所以看着像横着飞过去。
 *
 * 实测模型自带的金色轨道杆（材质.002）沿 x 是**斜的**：每前进 1m 下降 3.72cm，
 * 按 26 个 x 桶取中心线做线性拟合，残差 < 0.003m：
 *
 *     z_center(x) = −0.394 + 0.0372 · (x + 1.230)
 *
 * ## v1.15.6：球不是坐在「杆顶」，而是坐在**槽谷**里
 *
 * 旧版把球心算成 `z_center + 半厚(0.021) + R`，等于坐在管子最高的一条棱上。
 * 用竖直线横扫截面（tools/render/probe-rail-section.js）实测发现管子是 **V 形槽**：
 *
 *     x=−0.8： y=0.700 → z=−0.357   y=0.740 → z=−0.393   y=0.785 → z=−0.353
 *     x= 0.0： y=0.700 → z=−0.327   y=0.740 → z=−0.363   y=0.785 → z=−0.324
 *
 * 两侧比中间高约 3.5cm，槽谷正在 y=0.742（球心所在的 y）。旧版按「杆顶」算，
 * 球底离槽谷正好高 3.5cm —— 悬在管子上面飞，这也是「不贴着轨道」的观感来源。
 *
 * 拟合槽谷：z_floor(x) = −0.4086 + 0.0372 · (x + 1.230)（x=−0.8 → −0.3926、
 * x=0 → −0.3628，与实测 −0.3927 / −0.3631 吻合到 0.3mm）。
 */
const RAIL_SLOPE = 0.0372
/** x = RAIL_X0 处的槽谷高度（实测拟合） */
const RAIL_FLOOR_AT_X0 = -0.4086
const RAIL_X0 = -1.230
/** 槽谷高度 */
const railFloorZ = (x: number) => RAIL_FLOOR_AT_X0 + RAIL_SLOPE * (x - RAIL_X0)
/** 球心高度：坐在槽谷里 */
const railBallZ = (x: number) => railFloorZ(x) + R
/**
 * 集球盘（模型自带的 mscorecard 实体盘）：
 *   世界包围盒 x ∈ [−1.637, −1.229]、y ∈ [−0.193, 0.193]、z ∈ [−0.5866, −0.347]
 *
 * ## v1.15.3 关键修正：盘底是**斜面**，不是一个平面
 *
 * 用户实机录屏反馈「台球与集球盘穿模」。用真实三角面求交在运行中的场景里
 * 逐点打竖直线（tools/render/ray-tray-real.js，594 个三角形）实测盘面高度：
 *
 *     x    −1.58   −1.54   −1.50   −1.46   −1.42   −1.38   −1.34   −1.28
 *     z    −0.574  −0.568  −0.562  −0.555  −0.549  −0.543  −0.537  −0.528
 *
 * 完美线性，向 −x 端下倾（斜率 0.1533，约 8.7°）。旧版拿常量
 * TRAY_Z = −0.5866 + R = −0.5538 当球心，于是：
 *   - 盘靠 +x 一侧盘面 −0.528 高于球心，球**整颗沉到盘面以下**；
 *   - 盘靠 −x 一侧球底 −0.5866 比盘面低 2.6cm，球**半埋进盘体**。
 * 这就是录屏里「球被盘面切掉下半截」的根因。
 *
 * 现在球心跟着斜面走：z = 盘面(x) + R，球恰好坐在盘面上；同时斜面会让球
 * 自然滚到 −x 端堆叠（真实集球盘就是这个行为）。
 */
const TRAY_SLOPE = 0.1533
const TRAY_X0 = -1.30
/** x = −1.30 处的盘面高度（实测） */
const TRAY_Z_AT_X0 = -0.531
/** 盘面高度（实测拟合） */
const trayFloorZ = (x: number) => TRAY_Z_AT_X0 + TRAY_SLOPE * (x - TRAY_X0)
/** 球心高度：坐在盘面上 */
const trayBallZ = (x: number) => trayFloorZ(x) + R
const TRAY_CENTER_X = -1.433
/**
 * v1.20.4：盘内可用半宽按**实测盘面**收紧。
 *
 * 对 `mscorecard` 的 594 个三角形逐点打竖直线（13×13 网格），实际可落球面：
 *   x ∈ [−1.605, −1.255]（宽 0.350）、y ∈ [−0.167, 0.167]（深 0.334）
 * 扣掉一个球半径后，球心可用范围就是 x ±0.142 / y ±0.134。旧值 0.150/0.145
 * 会让球心贴到盘壁上、半颗球悬在盘沿外 —— 也是球总堆在四角的原因之一。
 */
const TRAY_HALF_X = 0.142
const TRAY_HALF_Y = 0.134
/** 长边滑行所在的 y（轨道杆截面 y ∈ [0.698, 0.786]，取正中，球落在通道里） */
const RAIL_Y = 0.742
/**
 * v1.15.3：长边轨道的真正末端 + 桌腿避让。
 *
 * 实测桌腿（tablelegs.ts 补的方柱，世界包围盒）：
 *   x ∈ [−1.318, −1.198]、y ∈ [0.478, 0.598]（±y 各一根）—— 就在旧转向弧的
 *   路径上。旧版在这里就从 −1.30 开始往中线收，球心最靠内走到 (−1.33, 0.54)，
 *   **整颗埋进桌腿**（实机轨迹已抓到 5 个穿透采样点）。
 *
 * 俯视剖面（tools/render/shot-section.js）显示真实金色轨道是「沿 y=±0.74 一直
 * 走到桌子最左端，再在 x≈−1.45 处向中线汇聚落进球盘」，所以取 −1.45 交接：
 * 球先在桌腿外侧（y=0.74 > 0.598）走过桌腿的 x 区间，再转向内，天然避开。
 */
const RAIL_END_X = -1.350
/**
 * v1.15.6：端部「发夹弯」—— 按模型金色回球管的真实走向，不再用 sin 弧横切。
 *
 * 用户反馈「球没按集球盘上方的轨道走，原有金色轨道是蜿蜒曲折的」。
 *
 * 实机取证（tools/render/identify-rail-mesh.js 逐个隐藏材质对照）：这条金色
 * 管路就是 `材质.002`（隐藏它画面里的金线整体消失）。把顶点投影到 x-y 平面
 * （plot-rail-geom.js）并逐行横扫（probe-bend-valley.js）后发现端部是**两股并联
 * 的金管**，其中靠外、连续的那股从长边末端一直绕到落球口：
 *
 *   y   0.742  0.720  0.700  0.620  0.530  0.440  0.360  0.280  0.200  0.120  0.060
 *   x  −1.484 −1.496 −1.504 −1.507 −1.507 −1.504 −1.476 −1.436 −1.396 −1.394 −1.394
 *   z  −0.378 −0.380 −0.382 −0.386 −0.391 −0.395 −0.398 −0.400 −0.402 −0.404 −0.409
 *
 * 即「沿 y=0.742 往 −x 走 → 外鼓到 x≈−1.507 → 折返向中线 → 在 x≈−1.394
 * 收到 y≈0.06 → 接盘正上方的小环落球口」。旧版从 (−1.45,0.742) 直接用一条
 * x 几乎不变的 sin 弧扫到 (−1.43,0.11)，俯视上等于贴着桌端面横着平移，
 * 既没有外鼓也没有折返 —— 这正是「没按蜿蜒轨道走」的根因。
 *
 * 表中 z 为管顶面（实测交点），球心 = 管顶 + R。
 */
const BEND_SAMPLES: ReadonlyArray<readonly [number, number, number]> = [
  [-1.484, 0.742, -0.378],
  [-1.496, 0.72, -0.38],
  [-1.504, 0.7, -0.382],
  [-1.507, 0.62, -0.386],
  [-1.508, 0.55, -0.39],
  [-1.507, 0.48, -0.393],
  [-1.504, 0.44, -0.395],
  [-1.496, 0.4, -0.397],
  [-1.476, 0.36, -0.398],
  [-1.456, 0.32, -0.399],
  [-1.436, 0.28, -0.4],
  [-1.416, 0.24, -0.401],
  [-1.396, 0.2, -0.402],
  [-1.394, 0.14, -0.404],
  [-1.394, 0.08, -0.408],
  [-1.394, 0.06, -0.409],
]
/** 落球口（盘正上方小环）中心：球从这里垂直落进集球盘 */
const MOUTH_X = -1.353
const MOUTH_Y = 0.04
/** 落球口环顶高度（实测） */
const MOUTH_TOP_Z = -0.409
/** 弯道滑行速度：比长边略慢，让「顺着金线绕下来」看得清 */
const V_BEND = 1.05
/**
 * 网兜 → 长边轨道的横移速度。中袋（y≈0）要横移 0.7m 才到轨道，
 * 旧版固定 0.16s，等于 4.4m/s 瞬移 —— 这也是「平移飞过去」的一半来源。
 */
const V_SIDE = 0.95

/** 各段时长/速度 */
const T_DROP = 0.18
const V_RAIL = 1.15
const T_STAGGER = 0.11
/** 从盘口落到盘底 */
const T_TRAY_DROP = 0.16
/**
 * v1.20.4：集球盘内改为**三角形码放**。
 *
 * 旧版是 2D 刚体近似（初速 + 摩擦 + 球间分离），球最终被壁面约束挤到四个角上，
 * 还会两三颗重叠在同一点 —— 播完一局看过去就是「一堆球乱摊在盘里」。
 * 真实集球盘是球顺着斜底滚到最里面、彼此挤成三角堆，这里改成显式的三角槽位：
 * 先入袋的球占尖端（−x 深处），后入袋的依次向底边（+x 侧）排，正好贴着
 * 落球口那一侧进场，新球不需要穿过已有球。
 *
 * 行距 = 2R·cos30°（正三角密堆），行内间距 = 2R；盘宽不够时按可用宽度等比压缩。
 */
const TRAY_ROW_STEP = 2 * R * Math.cos(Math.PI / 6)
/** 槽位追踪的最大速度（m/s）：新球从落球口滑到深处约 0.15s，太快会像瞬移 */
const TRAY_SLIDE_MAX = 1.8
/** 槽位追踪的接近速率（1/s）：近了自动减速，避免过冲抖动 */
const TRAY_SLIDE_K = 3.4
/** 槽位追踪的最小速度，保证最后几毫米也能收敛 */
const TRAY_SLIDE_MIN = 0.04

interface TrayBody {
  x: number
  y: number
}

/** v1.20.4：三角槽位（盘内平面坐标） */
interface TrayDock {
  x: number
  y: number
  /** v1.20.6：叠层高度（0 = 底层；斯诺克 22 颗时超出底层的球往上叠） */
  dz: number
}

interface ReturnAnim {
  ball: any
  mesh: Mesh
  /** 袋口（模型里球落袋的位置） */
  pocket: Vector3
  /** 所在长边：+1 上边 / −1 下边 */
  side: number
  /** 折线路径（袋口 → 网兜底 → 框架 → 转向点 → 槽口） */
  pts: Vector3[]
  /** 每段时长 */
  durs: number[]
  /** 每段缓动：0 匀速 / 1 加速（下落）/ 2 减速（撞网、入盘） */
  eases: number[]
  /** 每段累计起始时间 */
  starts: number[]
  total: number
  delay: number
  t: number
  prev: Vector3
  phase: "route" | "tray"
  body: TrayBody | null
  /** v1.20.4：入盘顺序（越小越靠三角尖端） */
  seq: number
  /**
   * v2.1.11：固定槽位序号。登记时一次性分配，之后即使盘里球数变化也不变，
   * 保证已停稳的球不会被重新居中/重排（固定槽位表见 traySlots）。
   */
  slot: number
  /** v1.20.6：所在叠层高度 */
  dz: number
  done: boolean
}

function easeIn(u: number): number {
  return u * u
}

function easeOut(u: number): number {
  return 1 - (1 - u) * (1 - u)
}

export class BallReturn {
  readonly group = new Group()
  private readonly anims = new Map<any, ReturnAnim>()
  private readonly upAxis = new Vector3(0, 0, 1)
  private readonly tmpDir = new Vector3()
  private readonly tmpAxis = new Vector3()
  /**
   * 回球动画播放倍率（1 = 真实速度）。
   * 只影响推进速度，不改路径与几何 —— 验收/录屏时可放慢到 0.1 逐帧看清
   * 球是否贴着金色管走。
   */
  timeScale = 1
  /** v1.20.4：入盘顺序发号器（register / addSettled 共用） */
  private seqCounter = 0

  constructor(scene: Scene) {
    this.group.name = "BallReturn"
    const old = scene.getObjectByName("BallReturn")
    if (old) scene.remove(old)
    scene.add(this.group)
  }

  /**
   * 找球落袋的那个袋口。
   *
   * @param at v1.18.19：已知的「入袋前球位」。回放走查表渲染，`ball.pocket`
   *   要么是 null、要么还是上一局留下的陈旧引用，直接用会把球送错袋口；
   *   播放器能拿到入袋**前一帧**的球位（还在袋口唇上），用它就近匹配最准。
   */
  private pocketOf(ball: any, at?: Vector3): Vector3 {
    if (!at) {
      const p = ball.pocket?.pos
      if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) {
        return new Vector3(p.x, p.y, 0)
      }
    }
    const src = at ?? ball.pos
    let best = PocketGeometry.pocketCenters[0].pos
    let bestD = Infinity
    for (const c of PocketGeometry.pocketCenters) {
      const d = (c.pos.x - src.x) ** 2 + (c.pos.y - src.y) ** 2
      if (d < bestD) {
        bestD = d
        best = c.pos
      }
    }
    return new Vector3(best.x, best.y, 0)
  }

  /** 按落袋袋口生成专属路径（中袋与底袋各走各的，不共用入口） */
  private buildRoute(pocket: Vector3): {
    pts: Vector3[]
    durs: number[]
    eases: number[]
  } {
    const side = pocket.y >= 0 ? 1 : -1

    // v1.14.3：按「段语义」拼接路径（不再靠索引猜哪一段是哪一段）。
    // 每 push 一个点，同时记录这**一段**的缓动与类型；时长最后按类型算。
    const pts: Vector3[] = [pocket.clone()]
    const eases: number[] = []
    const kinds: Array<"drop" | "side" | "rail" | "ramp" | "bend" | "fall"> = []
    const add = (
      v: Vector3,
      e: 0 | 1 | 2,
      k: (typeof kinds)[number]
    ) => {
      pts.push(v)
      eases.push(e)
      kinds.push(k)
    }

    // 1) 袋口 → 网兜底（锥形网兜，略向桌心收）
    add(
      new Vector3(pocket.x * 0.985, pocket.y - side * 0.02, NET_BOTTOM_Z + R),
      0,
      "drop"
    )

    // 2) 网兜 → 长边槽。−x 端底袋（x≈−1.443）本身就在槽末端以左，直接落到
    //    弯道起点，不做「先往回滑再折返」的倒退段。
    const bendX0 = BEND_SAMPLES[0][0]
    const bendY0 = BEND_SAMPLES[0][1]
    const bendZ0 = BEND_SAMPLES[0][2] + R
    if (pocket.x <= RAIL_END_X) {
      add(new Vector3(bendX0, side * bendY0, bendZ0), 2, "side")
    } else {
      const startX = Math.max(pocket.x, RAIL_END_X)
      add(new Vector3(startX, side * RAIL_Y, railBallZ(startX)), 2, "side")

      // 3) 沿长边槽滑到槽末端 —— 两端 z 不同，线性插值正好贴合实测斜率 0.0372
      if (startX - RAIL_END_X > 0.01) {
        add(new Vector3(RAIL_END_X, side * RAIL_Y, railBallZ(RAIL_END_X)), 1, "rail")
      }
      // 3b) 槽末端 → 弯管顶：端部管子比槽谷高约 3.5cm，用一小段短坡自然抬上去
      add(new Vector3(bendX0, side * bendY0, bendZ0), 1, "ramp")
    }

    // 4) 端部发夹弯：严格按实测金管中线走 —— 外鼓到 x≈−1.508 再折返向中线，
    //    最后落在集球盘正上方的小环落球口。整段都在桌腿左界（−1.318）之外。
    for (let i = 1; i < BEND_SAMPLES.length; i++) {
      const [x, y, top] = BEND_SAMPLES[i]
      add(
        new Vector3(x, side * y, top + R),
        i === BEND_SAMPLES.length - 1 ? 2 : 1,
        "bend"
      )
    }

    // 5) 落球口 → 盘面：从环口垂直落下（球心 = 盘面 + R），tray 阶段从同一
    //    坐标接管，不会横向瞬移。
    add(new Vector3(MOUTH_X, side * MOUTH_Y, trayBallZ(MOUTH_X)), 0, "fall")

    // 逐段时长：一律「距离 ÷ 速度」，不再写死秒数 —— 写死会让长距离段变成
    // 高速平移（正是用户看到的「飞过去」）。
    const durs: number[] = []
    for (let i = 0; i < kinds.length; i++) {
      const len = pts[i].distanceTo(pts[i + 1])
      switch (kinds[i]) {
        case "drop":
          durs.push(T_DROP) // 袋口 → 网兜：自由落体
          break
        case "side":
          durs.push(Math.max(0.16, len / V_SIDE))
          break
        case "bend":
          durs.push(Math.max(0.04, len / V_BEND))
          break
        case "ramp":
          durs.push(Math.max(0.04, len / V_RAIL))
          break
        case "fall":
          durs.push(T_TRAY_DROP)
          break
        default: // rail
          durs.push(Math.max(0.05, len / V_RAIL))
          break
      }
    }
    return { pts, durs, eases }
  }

  /**
   * v1.20.6：按「斜面重力堆积」生成槽位，替换 v1.20.4/5 的居中三角表。
   *
   * 旧版把整张三角表按球数**居中**摆放，导致 1 颗球时唯一槽位在盘心（半坡上），
   * 球落下来就停住不再往下滚 —— 用户反馈的「不符合物理」就是这里：
   * 集球盘朝 −x 下倾 8.7°，球一定会滚到最低处。
   *
   * 现在从盘最低点（−x 侧、y=0）开始由下往上堆：
   *   - 第 0 行（底边）贴住低侧壁，最多 5 颗，从中间向两侧排；
   *   - 满了进第 1 行（+x 方向一个密堆行距），中心对齐，天然落在底边的凹处；
   *   - 依次递减到 1 颗，15 颗正好 5+4+3+2+1。
   * 单颗球时槽位就是最低点，符合「先进袋的球滚到底部」；球越多越往上叠。
   * 行距取 2R·cos30° 的六方密堆，5 行跨度 0.227×0.262，盘内可用 0.284×0.268。
   *
   * ## v2.1.11：槽位表必须与 n 无关（已有球不再重排）
   *
   * 之前每行的实际颗数取 `min(容量, 剩余)`，并按「当前颗数」行内居中：
   * 1 颗时在 y=0，2 颗时变成 y=±R，5 颗时又是 −4R..+4R。于是新球每进一颗，
   * 整行已停稳的球都要横向挪一次重新居中 —— 用户反馈「掉进集球盘后又把
   * 已有球重新排序一遍」。
   *
   * 现在一次性构造**完整三角**（15 槽），行内按完整容量居中并按
   * 「从中心向两侧」排序；第 k 颗球永远取第 k 个槽。球数增加只是多取后面
   * 的槽，前面槽的坐标恒定，已停稳的球一动不动。
   */
  private traySlots(n: number): TrayDock[] {
    const slots: TrayDock[] = []
    if (n <= 0) return slots

    // 底边容量：可用宽度能排几颗（5 颗，间距 2R）
    const cols = Math.max(1, Math.floor((TRAY_HALF_Y * 2) / (2 * R)) + 1)
    // 最深处球心：贴住低侧壁（留 3mm 避免半颗压出盘沿）
    const xDeep = TRAY_CENTER_X - TRAY_HALF_X + 0.003
    const rowStep = TRAY_ROW_STEP

    // 与 n 无关的完整底层三角槽位表
    const base: TrayDock[] = []
    for (let row = 0; row < cols; row++) {
      const cap = Math.max(1, cols - row)
      const x = xDeep + row * rowStep
      // 行内按完整容量居中（偶数行天然落在下一行的凹处），填充顺序保持
      // 「从中间向两侧」（0, +2R, −2R, +4R, −4R…）—— 球滚到最低点先停在
      // 中间，后续球才向两侧铺，这才是斜面上的真实堆积。
      const ys = Array.from({ length: cap }, (_, j) => (j - (cap - 1) / 2) * 2 * R)
      ys.sort((a, b) => Math.abs(a) - Math.abs(b) || b - a)
      for (const y of ys) base.push({ x, y, dz: 0 })
    }

    // 前 n 颗球只取固定的前 n 个槽（n ≤ 15 时槽坐标不随球数变化）
    const take = Math.min(n, base.length)
    for (let i = 0; i < take; i++) slots.push(base[i])

    // 盘内放不下（斯诺克 22 颗）：剩余球压在底层已有球上，逐层往上叠
    let left = n - base.length
    let k = 0
    while (left > 0 && base.length) {
      const src = base[k % base.length]
      const layer = 1 + Math.floor(k / base.length)
      slots.push({ x: src.x, y: src.y, dz: layer * 2 * R })
      k++
      left--
    }
    return slots
  }

  /** v2.1.11：为新入盘的球分配一个固定槽位序号（取最小未占用，已有球不变）。 */
  private allocSlot(): number {
    const used = new Set<number>()
    for (const a of this.anims.values()) {
      if (a.slot >= 0) used.add(a.slot)
    }
    let i = 0
    while (used.has(i)) i++
    return i
  }

  private register(ball: any, at?: Vector3) {
    const src: Mesh | undefined = ball.ballmesh?.mesh
    if (!src) return
    const mesh = new Mesh(src.geometry, src.material)
    mesh.name = `ReturnBall_${ball.label ?? "cue"}`
    mesh.quaternion.copy(src.quaternion)
    mesh.visible = false
    this.group.add(mesh)

    const pocket = this.pocketOf(ball, at)
    const { pts, durs, eases } = this.buildRoute(pocket)

    const starts: number[] = []
    let acc = 0
    for (const d of durs) {
      starts.push(acc)
      acc += d
    }

    // v2.1.10：错开延迟只按「仍在走路径段」的球计数。旧版用 anims.size，
    // 会把之前所有已停进集球盘的球也算进去，导致后面进袋的球延迟越来越长
    // （看起来像球消失一会儿、再从袋口重新掉）。
    let activeRoute = 0
    for (const a of this.anims.values()) {
      if (a.phase === "route") activeRoute++
    }

    this.anims.set(ball, {
      ball,
      mesh,
      pocket,
      side: pocket.y >= 0 ? 1 : -1,
      pts,
      durs,
      eases,
      starts,
      total: acc,
      delay: activeRoute * T_STAGGER,
      t: 0,
      prev: pocket.clone(),
      phase: "route",
      body: null,
      seq: this.seqCounter++,
      slot: this.allocSlot(),
      dz: 0,
      done: false,
    })
  }

  /**
   * v1.18.19：回放专用登记。
   *
   * 回放是「查表渲染」：FramePlayer 每帧把 Ball 的 state 直接写成 InPocket、
   * 隐藏原 mesh，全程不产生物理 outcome，所以 update() 里的自动扫描（看到
   * InPocket 就登记）在回放里既不能开（seek 会一次性把所有已入袋球都登记，
   * 冒出一堆从袋口重新滚一遍的幽灵球），也不能全关（用户反馈「回放里球不走
   * 金色通道、也不掉进集球盘」）。
   *
   * 折中：由播放器在**连续播放跨过入袋帧**的那一刻显式调用本方法。它能提供
   * 入袋前一帧的球位，袋口匹配比用落袋后的球位可靠。
   */
  registerFromReplay(ball: any, at?: { x: number; y: number; z: number }): boolean {
    if (!ball || this.anims.has(ball)) return false
    if (ball.state !== State.InPocket && ball.state !== State.Falling) return false
    const before = this.anims.size
    this.register(ball, at ? new Vector3(at.x, at.y, at.z) : undefined)
    return this.anims.size > before
  }

  /** 该球是否已由代理球接管（用于回放层决定原 mesh 是否隐藏）。 */
  hasAnim(ball: any): boolean {
    return this.anims.has(ball)
  }

  /** v1.18.19：回放 seek / 退出时清掉所有代理球，避免残影留在台边。 */
  resetReplay(): void {
    this.clearAll()
  }

  /**
   * v1.18.19：回放 seek 后的「集球盘快照」。
   *
   * seek 是「直接换一帧」，没有滚入过程。若什么都不做，拖到中后段会看到
   * 桌上少了一堆球、集球盘却是空的 —— 这同样是「回放没掉进进球盘」的观感。
   * 这里把当前帧已经在袋里的球**静态**摆进盘里（不播动画），之后的连续播放
   * 再让新入袋的球滚进来，两者共用同一套槽内物理，位置自然铺开。
   */
  syncTraySnapshot(balls: any[]): void {
    const live = new Set<any>()
    for (const ball of balls) {
      if (ball?.state === State.InPocket && ball.ballmesh?.mesh) live.add(ball)
    }
    for (const [ball, a] of this.anims) {
      if (!live.has(ball)) this.removeAnim(ball, a)
    }
    // v1.20.4：快照直接按三角槽位落位，不再用旧的行列网格
    // v2.1.11：已有代理球不动，只为新出现的球分配剩余槽位（固定槽位表）
    for (const ball of balls) {
      if (live.has(ball) && !this.anims.has(ball)) this.addSettled(ball)
    }
  }

  /** 在集球盘里摆一颗「已经停稳」的球（seek 快照用，无动画）。 */
  private addSettled(ball: any): void {
    const src: Mesh | undefined = ball.ballmesh?.mesh
    if (!src) return
    const slot = this.allocSlot()
    const dock = this.traySlots(slot + 1)[slot]
    if (!dock) return
    const mesh = new Mesh(src.geometry, src.material)
    mesh.name = `ReturnBall_${ball.label ?? "cue"}`
    mesh.visible = true
    const x = dock.x
    const y = dock.y
    mesh.position.set(x, y, trayBallZ(x) + (dock.dz ?? 0))
    this.group.add(mesh)
    this.anims.set(ball, {
      ball,
      mesh,
      pocket: new Vector3(x, y, 0),
      side: y >= 0 ? 1 : -1,
      pts: [mesh.position.clone()],
      durs: [0],
      eases: [0],
      starts: [0],
      total: 0,
      delay: 0,
      t: 0,
      prev: mesh.position.clone(),
      phase: "tray",
      body: { x, y },
      seq: this.seqCounter++,
      slot,
      dz: dock.dz ?? 0,
      done: true,
    })
  }

  /** 折线路径在时间 t 的位置 */
  private routePos(a: ReturnAnim, t: number, out: Vector3): void {
    let i = 0
    while (i < a.durs.length - 1 && t > a.starts[i] + a.durs[i]) i++
    const u = Math.min(1, Math.max(0, (t - a.starts[i]) / a.durs[i]))
    // v1.14.2：缓动按段语义（buildRoute 生成的 eases），不再按索引硬编码 ——
    // 路径段数会随端部弧线变化，硬编码索引在上次改路径时已经错过一次。
    const e = a.eases[i]
    const k = e === 0 ? easeIn(u) : e === 2 ? easeOut(u) : u
    out.copy(a.pts[i]).lerp(a.pts[i + 1], k)
  }

  private removeAnim(ball: any, a: ReturnAnim) {
    this.group.remove(a.mesh)
    this.anims.delete(ball)
  }

  private clearAll() {
    for (const a of this.anims.values()) this.group.remove(a.mesh)
    this.anims.clear()
  }

  /**
   * v1.20.4：集球盘内三角码放。
   *
   * 按入盘顺序把球分配到三角槽位（先入袋的占尖端），每颗球以受限速度滑向
   * 自己的槽位、近了自动减速，到位即停。取代旧版「2D 刚体 + 壁面 + 球间分离」
   * —— 那套在窄盘里会把球挤到四个角、还会两三颗叠在同一点。
   *
   * 返回 true 表示还有球没到位，调用方据此续帧。
   */
  private stepTrayDocks(dt: number): boolean {
    const list: ReturnAnim[] = []
    for (const a of this.anims.values()) {
      if (a.phase === "tray" && a.body) list.push(a)
    }
    if (!list.length) return false
    list.sort((p, q) => p.seq - q.seq)
    // v2.1.11：每颗球使用登记时固定的槽位序号（不是当前排序的 i）。
    // 槽位表固定后，球数增加只会启用后续新槽，已有球目标坐标保持不变，
    // 新球由落球口滑向自己的空槽，不会把已停稳的球推走重排。
    let maxSlot = 0
    for (const a of list) {
      if (a.slot > maxSlot) maxSlot = a.slot
    }
    const slots = this.traySlots(maxSlot + 1)

    let moving = false
    for (const a of list) {
      const b = a.body!
      const s = slots[a.slot]
      if (!s) continue
      const dx = s.x - b.x
      const dy = s.y - b.y
      const d = Math.hypot(dx, dy)
      if (d <= 1e-4) {
        b.x = s.x
        b.y = s.y
        continue
      }
      const speed = Math.min(TRAY_SLIDE_MAX, TRAY_SLIDE_K * d + TRAY_SLIDE_MIN)
      const step = Math.min(d, speed * dt)
      b.x += (dx / d) * step
      b.y += (dy / d) * step
      if (step > 1e-5) moving = true
    }
    return moving
  }

  /**
   * 每帧驱动（挂在 Container 的 frame hook 上）。
   * 返回 true 表示还有球在动 —— 调用方据此续 lastEventTime，
   * 否则球全静止 60s 后容器会停 render，动画被冻住。
   */
  update(dt: number, balls: any[], replayMode: boolean): boolean {
    // 复位自愈（两种模式共用）：球被重新摆回台面（respot / 新一局 / 回放 seek
    // 倒退）就撤掉它的代理球，否则会有一颗球同时出现在台面和通道里。
    // v2.1.10：State.Falling 阶段也由代理球接管（统一一次连续下落），不能移除。
    for (const [ball, a] of this.anims) {
      if (ball.state !== State.InPocket && ball.state !== State.Falling) {
        this.removeAnim(ball, a)
      }
    }

    // v1.18.19：回放里**不自动扫描登记**。回放 seek 到中后段时，十几颗球在同一
    // 帧里都是 InPocket，若照常扫描会一次性登记十几条完整回球动画（从袋口重新
    // 滚一遍），正是 v1.15.x 记下的「幽灵球」。改为由 FramePlayer 在连续播放
    // 跨过入袋帧时逐颗调用 registerFromReplay()，这里只负责推进。
    if (!replayMode) {
      for (const ball of balls) {
        // v2.1.10：从 State.Falling 开始就登记代理球，接管整段下落（见 ballmesh.ts）。
        const inHole =
          ball.state === State.InPocket || ball.state === State.Falling
        if (inHole && !this.anims.has(ball)) this.register(ball)
      }
    }

    let active = false
    const pos = new Vector3()
    const sdt = dt * this.timeScale

    for (const a of this.anims.values()) {
      a.t += sdt
      const t = a.t - a.delay
      if (t <= 0) {
        a.mesh.visible = false
        active = true
        continue
      }
      a.mesh.visible = true

      if (a.phase === "route") {
        this.routePos(a, t, pos)
        // 滚动：路径段都带水平位移，按位移方向自转（掉进网兜那段也滚）
        this.tmpDir.subVectors(pos, a.prev)
        const ds = this.tmpDir.length()
        if (ds > 1e-6) {
          this.tmpDir.multiplyScalar(1 / ds)
          this.tmpAxis.copy(this.upAxis).cross(this.tmpDir)
          if (this.tmpAxis.lengthSq() > 1e-8) {
            this.tmpAxis.normalize()
            a.mesh.rotateOnWorldAxis(this.tmpAxis, ds / R)
          }
        }
        a.mesh.position.copy(pos)
        a.prev.copy(pos)

        if (t >= a.total) {
          // 入槽：从落球口接着落，之后由三角槽位接管（不横向瞬移）
          a.phase = "tray"
          a.body = {
            x: MOUTH_X,
            y: a.side * MOUTH_Y,
          }
          a.mesh.position.set(a.body.x, a.body.y, trayBallZ(a.body.x) + a.dz)
          a.prev.copy(a.mesh.position)
        } else {
          active = true
        }
        continue
      }

      // 槽内：位置由 stepTrayDocks 统一推进
      active = true
    }

    // 槽内三角码放统一推进（所有球一起排序分配槽位）
    const stillMoving = this.stepTrayDocks(sdt)
    for (const a of this.anims.values()) {
      if (a.phase !== "tray") continue
      const b = a.body!
      // 位移自转
      this.tmpDir.set(b.x - a.prev.x, b.y - a.prev.y, 0)
      const ds = this.tmpDir.length()
      if (ds > 1e-6) {
        this.tmpDir.multiplyScalar(1 / ds)
        this.tmpAxis.copy(this.upAxis).cross(this.tmpDir)
        if (this.tmpAxis.lengthSq() > 1e-8) {
          this.tmpAxis.normalize()
          a.mesh.rotateOnWorldAxis(this.tmpAxis, ds / R)
        }
      }
      // 即使已停稳也要同步位置（盘里球数变化时会重新分配槽位）
      const bz = trayBallZ(b.x) + a.dz
      a.mesh.position.set(b.x, b.y, bz)
      a.prev.set(b.x, b.y, bz)
      if (stillMoving) {
        active = true
      } else {
        a.done = true
      }
    }

    return active
  }
}
