/**
 * 球杆主题贴图工厂（对外入口）。
 *
 * v2.6.3：原 3,102 行单文件按职责拆分为 ./cue/*：
 *   - texture-kit.ts   画布常量 / 随机源 / 通用绘制工具
 *   - grips.ts         握把材质绘制（14 种）
 *   - caps.ts          杆尾端盖造型（17 种）
 *   - classic.ts       6 款经典主题（杆身 + 杆尾）
 *   - premium-shafts-a/b.ts  12 款特色球杆皮肤 · 杆身
 *   - premium-butts.ts 12 款特色球杆皮肤 · 杆尾
 *   - enhance.ts       v1.4.3 统一视觉增强层（接缝接环 / 轴向形体 / 周向光照）
 * 本文件只保留缓存、对外接口与主题分发逻辑，导出面与拆分前完全一致。
 */

import { getCueTheme } from "../utils/settings"
import { Texture } from "three"
import {
  buildAzure,
  buildAzureButt,
  buildDragon,
  buildDragonButt,
  buildMinions,
  buildMinionsButt,
  buildPeppa,
  buildPeppaButt,
  buildQilin,
  buildQilinButt,
  buildUltraman,
  buildUltramanButt,
} from "./cue/classic"
import { enhance } from "./cue/enhance"
import {
  buildBingjingxuepoButt,
  buildFengyuliujinButt,
  buildJinhuofengfengButt,
  buildMoyunlongqueButt,
  buildNihongsuguangButt,
  buildQianliyanshanButt,
  buildQingzhutingfengButt,
  buildWanxiangquanzhangButt,
  buildXinghedanmangButt,
  buildXukonglilieButt,
  buildYouciyeyingButt,
  buildYuntianghuanmengButt,
} from "./cue/premium-butts"
import {
  buildFengyuliujinShaft,
  buildMoyunlongqueShaft,
  buildNihongsuguangShaft,
  buildQianliyanshanShaft,
  buildQingzhutingfengShaft,
  buildXinghedanmangShaft,
} from "./cue/premium-shafts-a"
import {
  buildBingjingxuepoShaft,
  buildJinhuofengfengShaft,
  buildWanxiangquanzhangShaft,
  buildXukonglilieShaft,
  buildYouciyeyingShaft,
  buildYuntianghuanmengShaft,
} from "./cue/premium-shafts-b"
import { finalize } from "./cue/texture-kit"

const cache = new Map<string, Texture>()

// ==================== 对外接口 ====================

/** 杆身贴图（cueShaft） */
export function getCueTexture(themeId: string): Texture | null {
  // v1.22.1：无贴图主题由「随台面」改为「经典原木素杆」（natural）
  if (themeId === "natural") return null
  if (cache.has(themeId)) return cache.get(themeId)!
  const raw = build(themeId)
  if (!raw) return null
  // v1.4.3：接缝接环 + 轴向形体 + 周向定向光照
  const tex = enhance(raw, themeId, "shaft")
  finalize(tex)
  cache.set(themeId, tex)
  return tex
}

/** 杆尾贴图（cueButt）：握把 + 杆尾装饰 + 端盖 */
export function getCueButtTexture(themeId: string): Texture | null {
  if (themeId === "natural") return null
  const key = "butt:" + themeId
  if (cache.has(key)) return cache.get(key)!
  const raw = buildButt(themeId)
  if (!raw) {
    // 未单独绘制杆尾的主题沿用整根统一贴图，行为不变
    return getCueTexture(themeId)
  }
  const tex = enhance(raw, themeId, "butt")
  finalize(tex)
  cache.set(key, tex)
  return tex
}

function build(themeId: string): Texture | null {
  const kind = getCueTheme(themeId).kind
  switch (kind) {
    case "dragon":
      return buildDragon()
    case "azure":
      return buildAzure()
    case "minions":
      return buildMinions()
    case "peppa":
      return buildPeppa()
    case "qilin":
      return buildQilin()
    case "ultraman":
      return buildUltraman()
    case "moyunlongque":
      return buildMoyunlongqueShaft()
    case "qingzhutingfeng":
      return buildQingzhutingfengShaft()
    case "fengyuliujin":
      return buildFengyuliujinShaft()
    case "qianliyanshan":
      return buildQianliyanshanShaft()
    case "xinghedanmang":
      return buildXinghedanmangShaft()
    case "nihongsuguang":
      return buildNihongsuguangShaft()
    case "xukonglilie":
      return buildXukonglilieShaft()
    case "youciyeying":
      return buildYouciyeyingShaft()
    case "jinhuofengfeng":
      return buildJinhuofengfengShaft()
    case "yuntianghuanmeng":
      return buildYuntianghuanmengShaft()
    case "bingjingxuepo":
      return buildBingjingxuepoShaft()
    case "wanxiangquanzhang":
      return buildWanxiangquanzhangShaft()
    default:
      return null
  }
}

function buildButt(themeId: string): Texture | null {
  const kind = getCueTheme(themeId).kind
  switch (kind) {
    case "dragon":
      return buildDragonButt()
    case "azure":
      return buildAzureButt()
    case "minions":
      return buildMinionsButt()
    case "peppa":
      return buildPeppaButt()
    case "qilin":
      return buildQilinButt()
    case "ultraman":
      return buildUltramanButt()
    case "moyunlongque":
      return buildMoyunlongqueButt()
    case "qingzhutingfeng":
      return buildQingzhutingfengButt()
    case "fengyuliujin":
      return buildFengyuliujinButt()
    case "qianliyanshan":
      return buildQianliyanshanButt()
    case "xinghedanmang":
      return buildXinghedanmangButt()
    case "nihongsuguang":
      return buildNihongsuguangButt()
    case "xukonglilie":
      return buildXukonglilieButt()
    case "youciyeying":
      return buildYouciyeyingButt()
    case "jinhuofengfeng":
      return buildJinhuofengfengButt()
    case "yuntianghuanmeng":
      return buildYuntianghuanmengButt()
    case "bingjingxuepo":
      return buildBingjingxuepoButt()
    case "wanxiangquanzhang":
      return buildWanxiangquanzhangButt()
    default:
      return null
  }
}
