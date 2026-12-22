/**
 * 离线回放本地仓库（IndexedDB）。
 * 与 dist/menu-cn.js 中手维护的读取逻辑共用同一 DB 名 / 表名 / keyPath，
 * 因此「游戏内保存」与「主菜单我的回放」共享同一数据源。
 */

const DB_NAME = "billiards_replays"
const STORE = "replays"
const DB_VERSION = 1
/** v2.1.5：回放数据超过 sessionStorage 配额时的交接记录（同库固定 key，列表过滤掉） */
export const REPLAY_HANDOFF_ID = "__handoff__"

export interface SavedReplay {
  id: string
  rule: string
  compressed: string
  createdAt: number
  score: number
  label: string
  /** v2.0.13：录像的游戏时长（毫秒，各杆物理时长累加），回放列表显示用。旧录像无此字段。 */
  durationMs?: number
  /** v2.3.10：整局回放小字备注（菜单回放列表点击备注编辑，最多 12 字）。 */
  note?: string
}

export function openReplayDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) {
      reject(new Error("IndexedDB not supported"))
      return
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "id" })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export async function saveReplayToDB(r: SavedReplay): Promise<void> {
  const db = await openReplayDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite")
    tx.objectStore(STORE).put(r)
    tx.oncomplete = () => {
      db.close()
      resolve()
    }
    tx.onerror = () => {
      db.close()
      reject(tx.error)
    }
  })
}

export async function listReplaysFromDB(): Promise<SavedReplay[]> {
  const db = await openReplayDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly")
    const req = tx.objectStore(STORE).getAll()
    req.onsuccess = () => {
      db.close()
      const list = (req.result as SavedReplay[]) || []
      list.sort((a, b) => b.createdAt - a.createdAt)
      resolve(list)
    }
    req.onerror = () => {
      db.close()
      reject(req.error)
    }
  })
}

/**
 * v2.1.5：把待播放的回放数据暂存到 IndexedDB（覆盖固定 key）。
 * sessionStorage 配额仅 ~5MB，长局回放（或历史 bcr: 键累积占满）写入会抛
 * QuotaExceededError；IndexedDB 配额大得多，用它作为大回放的交接通道。
 */
export async function saveReplayHandoff(
  forId: string,
  compressed: string
): Promise<void> {
  const db = await openReplayDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite")
    tx.objectStore(STORE).put({
      id: REPLAY_HANDOFF_ID,
      forId,
      compressed,
      createdAt: Date.now(),
    })
    tx.oncomplete = () => {
      db.close()
      resolve()
    }
    tx.onerror = () => {
      db.close()
      reject(tx.error)
    }
  })
}

/** v2.1.5：读取与 forId 匹配的交接回放数据；不匹配/不存在返回 null */
export async function readReplayHandoff(
  forId: string
): Promise<string | null> {
  const db = await openReplayDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly")
    const req = tx.objectStore(STORE).get(REPLAY_HANDOFF_ID)
    req.onsuccess = () => {
      db.close()
      const rec = req.result as
        | { id: string; forId?: string; compressed?: string }
        | undefined
      resolve(
        rec && rec.forId === forId && typeof rec.compressed === "string"
          ? rec.compressed
          : null
      )
    }
    req.onerror = () => {
      db.close()
      reject(req.error)
    }
  })
}

export async function deleteReplayFromDB(id: string): Promise<void> {
  const db = await openReplayDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite")
    tx.objectStore(STORE).delete(id)
    tx.oncomplete = () => {
      db.close()
      resolve()
    }
    tx.onerror = () => {
      db.close()
      reject(tx.error)
    }
  })
}
