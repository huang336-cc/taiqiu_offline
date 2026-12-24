/**
 * 室内家具几何原语与道具收集器（Props）。
 *
 * 3D 环境搭建（Request D-v3 / D-v4）拆分子模块之一；对外入口见 ../sceneenvironment.ts。
 */

import {
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Mesh,
  Vector3,
} from "three"
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js"
import {
  AoCtx,
  IndoorPalette,
  bakeIndoor,
  envMaterial,
  mergeColored,
} from "./bake"
import { KEEPOUT_X, KEEPOUT_Y } from "./spec"

/** 直立盒子：X=宽 Y=长 Z=高，原点在**底面**中心（方便直接按地板高度摆放） */
export function boxGeo(w: number, l: number, h: number): BufferGeometry {
  /**
   * v1.3.85：细分尝试已回退。
   *
   * 曾按尺寸给盒子加 1~4 段面内细分，期望靠「顶点更多 → 面内出现光照
   * 渐变」来消除色块感。**实测无效**（room_free_subdiv.png 与
   * room_free_pbr.png 逐像素无差异）。
   *
   * 原因：`bakeIndoor` 的 `nd` 只与**法线方向**有关（`N·L`），而同一个
   * 盒面的所有顶点法线完全相同 —— 细分后每个顶点算出的 `ndc` 仍是同一个
   * 值，面内自然没有渐变。顶点数不是瓶颈，**光照模型才是**。
   * 保留 1 段以免白白增加顶点数。
   */
  const g = new BoxGeometry(w, l, h)
  g.translate(0, 0, h / 2)
  return g
}

/** 立柱/圆台：沿 Z 轴竖立，原点在底面中心 */
export function cylGeo(
  rTop: number,
  rBot: number,
  h: number,
  seg = 10
): BufferGeometry {
  const g = new CylinderGeometry(rTop, rBot, h, seg, 1)
  g.rotateX(Math.PI / 2)
  g.translate(0, 0, h / 2)
  return g
}

/**
 * v1.6.0（3D 美化 P3）：圆角盒（软包家具的核心几何）。
 *
 * 为什么必须用圆角而不是平盒子：`boxGeo` 的六个面各自法线恒定，bakeIndoor
 * 的 `N·L` 逐顶点相同 → 一个面就是一整块纯色，视觉上就是"积木"。
 * 圆角盒在棱边处法线连续变化，顶点色随之渐变，直接得到软包沙发那种
 * 「受光面亮、转角暗」的立体转折 —— 这是几何层面的差异，不是贴图能补的。
 *
 * 半径自动夹取到短边的 49%，避免零件过薄时几何自交。
 */
export function roundedBoxGeo(
  w: number,
  l: number,
  h: number,
  r: number,
  seg = 3
): BufferGeometry {
  const maxR = Math.min(w, l, h) * 0.49
  const g = new RoundedBoxGeometry(w, l, h, seg, Math.min(r, maxR))
  g.translate(0, 0, h / 2)
  return g
}

/** 横置圆柱：轴向沿局部 X（家具的"卷边/抱枕柱"等） */
export function cylGeoX(r: number, len: number, seg = 14): BufferGeometry {
  const g = new CylinderGeometry(r, r, len, seg, 1)
  g.rotateZ(Math.PI / 2)
  return g
}

/**
 * 道具收集器：把一堆小几何体烘好顶点色后合并成**一个** Mesh。
 *
 * 家具场有几十个零件（桌腿 / 椅爪 / 灯杆 / 书本），每个一个 Mesh 就是几十个
 * draw call。合并后只剩一次 draw call，顶点色还完全可控。
 */
export class Props {
  private geos: BufferGeometry[] = []
  constructor(
    private pal: IndoorPalette,
    /** v1.3.85：AO 上下文（缺省时不计算遮蔽，行为与改造前一致） */
    private ao?: AoCtx
  ) {}

  add(
    g: BufferGeometry,
    x: number,
    y: number,
    z: number,
    rotZ: number,
    color: number | ((out: Color) => void),
    post?: (rgb: number[], p: Vector3) => void
  ): Props {
    // 禁区安全网：瞄准相机绕球公转的区域（|x|<2.2 且 |y|<1.75 是它的
    // 保守外包矩形）里不许有任何道具。宁可少摆一件，也不能让道具挡在
    // 相机和球之间 —— 丢掉比穿模好排查得多。
    if (Math.abs(x) < KEEPOUT_X && Math.abs(y) < KEEPOUT_Y) {
      g.dispose()
      return this
    }
    if (rotZ) g.rotateZ(rotZ)
    g.translate(x, y, z)
    let fn: (out: Color) => void
    if (typeof color === "function") {
      fn = color
    } else {
      const c = new Color(color)
      fn = (out: Color) => out.copy(c)
    }
    bakeIndoor(
      g,
      this.pal,
      (out, _p, _i) => fn(out),
      post ? (rgb, p, _i) => post(rgb, p) : undefined,
      this.ao
    )
    const ni = g.index ? g.toNonIndexed() : g
    if (ni !== g) g.dispose()
    this.geos.push(ni)
    return this
  }

  mesh(name: string): Mesh {
    const m = new Mesh(mergeColored(this.geos), envMaterial({ roughness: 0.9 }))
    m.name = name
    m.castShadow = false
    m.receiveShadow = false
    return m
  }
}
