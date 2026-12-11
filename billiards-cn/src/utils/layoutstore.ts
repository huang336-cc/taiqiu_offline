/**
 * 自由训练布局存档（v2.0.0）
 * ----------------------------------------------------------------------------
 * 把当前台面上的球位存进 localStorage，供「保存 / 恢复」用。
 *
 * 存的是**球号 + 坐标**，不是 Ball 实例 —— 恢复时按球号重新取/建球，
 * 这样即使中间加过球、删过球也能正确还原。
 *
 * 多槽位（上限 MAX_SLOTS），满了之后保存会覆盖最旧的一个。
 */

export interface LayoutBall {
  /** 0 = 母球，1~15 = 号码球 */
  label: number
  x: number
  y: number
}

export interface LayoutSlot {
  id: string
  name: string
  balls: LayoutBall[]
  savedAt: number
}

const STORAGE_KEY = "billiards_cn_layouts_v1"

/** 最多保留几个布局槽位。 */
export const MAX_SLOTS = 5

interface StoredData {
  slots: LayoutSlot[]
}

function read(): StoredData {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY)
    if (!raw) return { slots: [] }
    const parsed = JSON.parse(raw) as StoredData
    if (!parsed || !Array.isArray(parsed.slots)) return { slots: [] }
    // 过滤掉结构不完整的条目，避免一条脏数据让整个列表不可用
    return {
      slots: parsed.slots.filter(
        (s) =>
          s &&
          typeof s.id === "string" &&
          typeof s.name === "string" &&
          Array.isArray(s.balls)
      ),
    }
  } catch {
    return { slots: [] }
  }
}

function write(data: StoredData): boolean {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(data))
    return true
  } catch (e) {
    console.warn("[LayoutStore] 写入失败", e)
    return false
  }
}

function makeId(): string {
  return `L${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`
}

export class LayoutStore {
  /** 全部槽位，按保存时间从新到旧。 */
  static list(): LayoutSlot[] {
    return read()
      .slots.slice()
      .sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0))
  }

  static get(id: string): LayoutSlot | undefined {
    return read().slots.find((s) => s.id === id)
  }

  /** 最近保存的一个（没有则 undefined）。 */
  static latest(): LayoutSlot | undefined {
    return LayoutStore.list()[0]
  }

  /**
   * 新建一个槽位。已满则覆盖最旧的一个。
   * @returns 新槽位；写入失败时返回 undefined
   */
  static save(name: string, balls: LayoutBall[]): LayoutSlot | undefined {
    const data = read()
    const slot: LayoutSlot = {
      id: makeId(),
      name: name.trim() || `布局 ${data.slots.length + 1}`,
      balls: balls.map((b) => ({ label: b.label, x: b.x, y: b.y })),
      savedAt: Date.now(),
    }
    data.slots.push(slot)
    if (data.slots.length > MAX_SLOTS) {
      // 淘汰最旧的
      data.slots.sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0))
      data.slots = data.slots.slice(0, MAX_SLOTS)
    }
    return write(data) ? slot : undefined
  }

  /** 用新球位覆盖已有槽位（保持 id 与名称）。 */
  static overwrite(id: string, balls: LayoutBall[]): boolean {
    const data = read()
    const slot = data.slots.find((s) => s.id === id)
    if (!slot) return false
    slot.balls = balls.map((b) => ({ label: b.label, x: b.x, y: b.y }))
    slot.savedAt = Date.now()
    return write(data)
  }

  static rename(id: string, name: string): boolean {
    const data = read()
    const slot = data.slots.find((s) => s.id === id)
    if (!slot) return false
    slot.name = name.trim() || slot.name
    return write(data)
  }

  static remove(id: string): boolean {
    const data = read()
    const before = data.slots.length
    data.slots = data.slots.filter((s) => s.id !== id)
    if (data.slots.length === before) return false
    return write(data)
  }

  static clear(): void {
    write({ slots: [] })
  }
}
