/**
 * 室内基础构件：地板 / 四面墙 / 顶棚 / 三头台球吊灯。
 *
 * 3D 环境搭建（Request D-v3 / D-v4）拆分子模块之一；对外入口见 ../sceneenvironment.ts。
 */

import {
  BoxGeometry,
  BufferGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Texture,
  Vector3,
} from "three"
import {
  AoCtx,
  IndoorPalette,
  bakeIndoor,
  envFogEnabled,
  envMaterial,
  mergeColored,
} from "./bake"
import { INDOOR_CEIL_Z, ROOM_FLOOR_Z, ROOM_HX, ROOM_HY } from "./spec"

/**
 * v1.3.96：`emissive()` / `emissiveMix()` 已随 office（屏幕）、cybercafe
 * （灯带 / 机箱侧透 / 霓虹）两个场景一并删除 —— 室内场景里需要自发光的
 * 地方（吊灯发光面、灯罩顶面）直接用 `(out: Color) => out.setRGB(...)`
 * 更直白，不必再走「后处理 rgb 数组」这条路。
 */

/**
 * 地板：一张细分平面 + 顶点色拼花。
 *
 * 不用贴图是有原因的 —— 环境物体统一走 MeshBasicMaterial + vertexColors +
 * toneMapped:false，光照已经烘进顶点色；贴图要在**线性空间**与光照相乘，
 * 和这套显示空间模型对不上（实测同亮度会差 40%）。拼花靠顶点插值出来反而
 * 更抗锯齿：瞄准视角下地面是极端掠射，远处一行像素跨好几块地砖，贴图必然
 * 摩尔纹，顶点插值只是渐变成一片中间色。
 */
export function buildIndoorFloor(
  pal: IndoorPalette,
  /**
   * v1.3.84l：可选细节贴图。
   *
   * 与地形带同一套机制（见 `TerrainStyle.map`）：顶点色已是烘焙好的
   * 最终显示色，贴图只当细节层，**必须接近白**（明度 ≥0.8，见
   * `interiortexturefactory.ts` 的铁律）。
   *
   * 默认 null —— 不传就是原来的行为，其余调用点（含将来的新场景）不受影响。
   *
   * `repeat` 由调用方按平面实际尺寸设置：`PlaneGeometry(12, 8, …)` 的 uv
   * 是线性铺满 [0,1] 的，所以 `repeat = 尺寸 / 期望周期`。注意 `repeat`
   * 是**贴图自身**的属性，不同 repeat 必须各自预建一张，**不得 clone**。
   */
  map?: Texture | null,
  /**
   * v1.3.85：AO 上下文。传入时地板几何会被注册为**遮挡体**（供上方家具
   * 计算遮蔽），同时地板自身也走 AO 烘焙 —— 但地板法线朝上，`expose=0`
   * 会把它豁免掉，所以地板的观感不受影响。
   */
  ao?: AoCtx
): Mesh {
  const geo = new PlaneGeometry(ROOM_HX * 2, ROOM_HY * 2, 150, 100)
  // PlaneGeometry 默认就在 XY 平面、法线 +Z —— Z-up 世界里这正是地板，无需旋转
  geo.translate(0, 0, ROOM_FLOOR_Z)
  // 注册为遮挡体必须在烘焙**之前**（此时 geo 已是最终世界坐标）

  bakeIndoor(
    geo,
    pal,
    (out, P) => pal.floor(out, P.x, P.y, Math.sqrt(P.x * P.x + P.y * P.y)),
    undefined,
    ao
  )
  const m = new Mesh(
    geo,
    // v1.3.85：换成受光材质，与墙/顶棚/家具走同一条 PBR 路径。
    // 此前这里是独立的 MeshBasicMaterial —— 若不改，会出现「墙受光、地面
    // 不受光」的割裂：地面亮度与墙面脱节，且在 NoToneMapping 下差异直接
    // 暴露（地面比墙面亮一档）。
    // `map` 是贴图细节层，在 PBR 的 map_fragment 里同样走 sRGB→linear，
    // 与 basic 行为一致，无需特殊处理。
    new MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0,
      toneMapped: false,
      fog: envFogEnabled,
      ...(map ? { map } : {}),
    })
  )
  m.name = "IndoorFloor"
  // v1.3.98：地板不接收实时阴影 —— 掠射角下阴影贴图采样在地板上留波浪状
  // acne（A/B 探针实锤），而参考图的桌影/家具影本就是弥散软影，已直接
  // 烘进 roomFloor 顶点色（blob 系列），实时阴影只剩家具/桌体自身受光。
  m.receiveShadow = false
  return m
}

/**
 * 四面墙 + 踢脚线。
 *
 * 只把竖向 26 段里的一半压在 0.5m 以下（真正入画的地方），更高的部分
 * 在两种相机下都不入画，细分纯属浪费。
 */
export function buildIndoorWalls(pal: IndoorPalette, ao?: AoCtx): Mesh {
  const H = INDOOR_CEIL_Z - ROOM_FLOOR_Z
  const ax = new Vector3()
  const ay = new Vector3(0, 0, 1)
  const az = new Vector3()
  const specs: { onX: boolean; sign: number; len: number }[] = [
    { onX: true, sign: 1, len: ROOM_HY * 2 },
    { onX: true, sign: -1, len: ROOM_HY * 2 },
    { onX: false, sign: 1, len: ROOM_HX * 2 },
    { onX: false, sign: -1, len: ROOM_HX * 2 },
  ]
  const geos: BufferGeometry[] = []
  for (const w of specs) {
    const g = new PlaneGeometry(w.len, H, Math.round(w.len * 8), 26)
    // 把法线转到朝向房间内侧，同时保证基是右手系（否则背面剔除会翻掉整面墙）
    if (w.onX) {
      ax.set(0, w.sign > 0 ? -1 : 1, 0)
      az.set(w.sign > 0 ? -1 : 1, 0, 0)
    } else {
      ax.set(w.sign > 0 ? 1 : -1, 0, 0)
      az.set(0, w.sign > 0 ? -1 : 1, 0)
    }
    g.applyMatrix4(new Matrix4().makeBasis(ax, ay, az))
    g.translate(
      w.onX ? w.sign * ROOM_HX : 0,
      w.onX ? 0 : w.sign * ROOM_HY,
      ROOM_FLOOR_Z + H / 2
    )
    const ni = g.index ? g.toNonIndexed() : g
    if (ni !== g) g.dispose()
    bakeIndoor(
      ni,
      pal,
      (out, P) => pal.wall(out, P.z - ROOM_FLOOR_Z, w.onX ? P.y : P.x, w.onX),
      undefined,
      ao
    )
    geos.push(ni)
  }
  // v1.3.97：墙改用不受光的 MeshBasicMaterial —— 顶点色（albedo×AMB）就是
  // 最终显示色。PBR 材质下实时方向光/半球光会给不同朝向的墙不同的 N·L，
  // 导致「转身看，四面墙颜色不一样」；Basic 材质 + 无灯烘焙让四面墙在
  // 任意视角、任意机位下严格同色，正符合「统一纯色浅米色」的要求。
  const m = new Mesh(mergeColored(geos), envMaterial())
  m.name = "IndoorWalls"
  return m
}

/** 顶棚。永远不入画，但俯视相机在层高之上，不藏起来会直接把房间看穿 */
export function buildIndoorCeiling(pal: IndoorPalette): Group {
  const g = new Group()
  g.name = "CeilingGroup"
  const geo = new PlaneGeometry(ROOM_HX * 2, ROOM_HY * 2, 32, 22)
  geo.rotateX(Math.PI) // 法线 +Z → −Z，朝下
  geo.translate(0, 0, INDOOR_CEIL_Z)
  bakeIndoor(geo, pal, (out, P) => pal.ceil(out, P.x, P.y))
  // v1.3.97：顶棚与墙同理由 Basic 材质呈现（永远不入画，颜色无所谓，但保持一致）
  const m = new Mesh(geo, envMaterial())
  m.name = "Ceiling"
  g.add(m)
  return g
}

/**
 * v1.6.0（3D 美化 P3）：台球桌正上方**三头吊灯**（台球厅的灵魂灯具）。
 *
 * ## 为什么必须补这盏灯
 *
 * 此前「中央顶光」只是 ROOM_PAL.lamps 里一条**烘焙用的假光源**
 * （pos [0,0,2.30]，无实体灯具）—— 画面里桌上空无一物，房间像
 * 「家具摆在没有灯的空盒子里」。真实台球厅视觉的第一识别元素就是
 * 悬在球桌正上方的长条吊灯。
 *
 * ## 挂在哪
 *
 * 必须挂进 `CeilingGroup`：俯视相机升到层高（2.85）之上时该组整体
 * 隐藏，吊灯随之消失，**不会挡住俯视看球桌的视线**（这是硬约束）。
 *
 * ## 材质
 *
 * 与房间其它道具一致：烘焙顶点色 + MeshBasicMaterial（不受光、
 * toneMapped:false）。灯罩内胆用近白色表达「灯亮着」，黄铜杆用低亮度
 * 铜色。真正的照明与阴影由 view.ts 的 SpotLight 承担（见 indoorTable）。
 */
export function buildBilliardLamp(pal: IndoorPalette): Mesh {
  const geos: BufferGeometry[] = []
  const push = (
    g: BufferGeometry,
    color: number | ((out: Color) => void)
  ): void => {
    bakeIndoor(g, pal, (out) => {
      if (typeof color === "function") color(out)
      else out.setHex(color)
    })
    const ni = g.index ? g.toNonIndexed() : g
    if (ni !== g) g.dispose()
    geos.push(ni)
  }

  const BRASS = 0x8a6a3c
  const BRASS_D = 0x6d5330
  const SHADE_OUT = 0xe8dcc2 // 奶白灯罩外壁（受房间光，亮度中等）

  // ① 吸顶盘（贴天花板 z=2.85）
  const canopy = new CylinderGeometry(0.085, 0.1, 0.05, 16)
  canopy.translate(0, 0, 2.82)
  push(canopy, BRASS_D)

  // ② 中吊杆：吸顶盘 → 横杆（z 2.80 → 2.44）
  const rod = new CylinderGeometry(0.011, 0.011, 0.36, 8)
  rod.translate(0, 0, 2.62)
  push(rod, BRASS_D)

  // ③ 黄铜横杆（沿 X，跨度 1.34m —— 覆盖 2.54m 球桌的长度方向中部）
  const bar = new BoxGeometry(1.34, 0.042, 0.042)
  bar.translate(0, 0, 2.44)
  push(bar, BRASS)

  // ④ 三头灯罩 + 悬杆
  const headX = [-0.6, 0, 0.6]
  for (const x of headX) {
    const stem = new CylinderGeometry(0.009, 0.009, 0.1, 8)
    stem.translate(x, 0, 2.39)
    push(stem, BRASS_D)

    // 灯罩：上窄下宽的开口锥（真实台球灯罩形制），罩口朝下
    const shade = new CylinderGeometry(0.075, 0.175, 0.17, 20, 1, true)
    shade.translate(x, 0, 2.25)
    push(shade, SHADE_OUT)

    // 罩口内胆：一片朝下的发光圆盘，代表灯泡光
    const glow = new CircleGeometry(0.16, 20)
    glow.rotateX(Math.PI) // 法线朝下
    glow.translate(x, 0, 2.168)
    push(glow, (out) => out.setRGB(1, 0.965, 0.88))

    // 罩顶封盖（避免从上方看进罩内是空心）
    const cap = new CircleGeometry(0.078, 16)
    cap.translate(x, 0, 2.335)
    push(cap, SHADE_OUT)
  }

  const m = new Mesh(mergeColored(geos), envMaterial())
  m.name = "billiardLamp"
  m.castShadow = false
  m.receiveShadow = false
  return m
}
