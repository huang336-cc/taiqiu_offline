import { getUID } from "./uid"
import { saveReplayHandoff } from "./replay-store"

/**
 * 回放数据「经 sessionStorage 传递」工具。
 *
 * 背景：v1.2.4 及之前，回放靠 `index.html?state=<超长压缩串>` 跳转，
 * 完整对局的压缩串远超 Android WebView 对 URL 长度的限制，被截断后
 * 只回放出前几个球（用户反馈「只会回放到第 6 个球」）。
 *
 * 这里改为把完整压缩串写入 sessionStorage，URL 只带一个短 replayId，
 * 由 BrowserContainer 启动时从 sessionStorage 读回，彻底规避 URL 截断。
 *
 * v2.1.5：sessionStorage 配额仅 ~5MB，且每次打开回放都会留下一个 bcr: 键
 * 从不清理，累积后连短局回放都写不进去（用户反馈「回放数据过大，无法在本机
 * 打开」）。现在：① 跳转前先清掉旧的 bcr: 键；② 仍写不下时把数据交接给
 * IndexedDB（__handoff__ 记录），回放页启动前异步预载进内存缓存。
 */
const BCR_PREFIX = "bcr:"

/** 内存缓存：大回放经 IndexedDB 交接后由回放页启动前预载到这里 */
let prefetchedReplay: { id: string; data: string } | null = null

/** 清理旧的回放交接键，避免 sessionStorage 被历史回放占满 */
export function clearReplaySession(): void {
  try {
    const keys: string[] = []
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i)
      if (k && k.indexOf(BCR_PREFIX) === 0) keys.push(k)
    }
    for (const k of keys) sessionStorage.removeItem(k)
  } catch {
    /* sessionStorage 不可用时忽略 */
  }
}

/** 回放页启动前把 IndexedDB 读出的交接数据放进内存缓存 */
export function primeReplayCache(id: string, data: string): void {
  prefetchedReplay = { id, data }
}

/** 把完整回放压缩串存入 sessionStorage（失败则写 IndexedDB 交接），并跳转到回放页 */
export function storeReplayAndNavigate(
  compressed: string,
  ruletype = "nineball"
): void {
  const id = getUID() + "_" + Date.now()
  clearReplaySession()
  let stored = false
  try {
    sessionStorage.setItem(BCR_PREFIX + id, compressed)
    stored = true
  } catch (e) {
    console.error("[replay-nav] sessionStorage 写入失败，改用 IndexedDB 交接", e)
  }
  const url = `play.html?replayId=${encodeURIComponent(
    id
  )}&ruletype=${encodeURIComponent(ruletype)}`
  if (stored) {
    globalThis.location.href = url
    return
  }
  saveReplayHandoff(id, compressed)
    .then(() => {
      globalThis.location.href = url
    })
    .catch((err) => {
      console.error("[replay-nav] IndexedDB 交接写入失败", err)
      try {
        alert("回放数据过大，无法在本机打开。")
      } catch {
        /* 忽略 */
      }
    })
}

/** 从 sessionStorage（或 IndexedDB 预载缓存）读回指定 replayId 的完整回放压缩串 */
export function readReplayFromStorage(replayId: string | null): string | null {
  if (!replayId) return null
  try {
    const stored = sessionStorage.getItem(BCR_PREFIX + replayId)
    if (stored) return stored
  } catch {
    /* 继续尝试内存缓存 */
  }
  if (prefetchedReplay && prefetchedReplay.id === replayId) {
    return prefetchedReplay.data
  }
  return null
}

/** 从 `?state=` 形式的回放 URL 中提取完整压缩串（未截断的 JS 字符串） */
export function extractStateFromReplayUrl(url: string): string | null {
  try {
    const params = new URL(url).searchParams
    return params.get("state")
  } catch {
    return null
  }
}
