/**
 * 触发浏览器/WebView 下载一个文本（或任意字符串）内容。
 * 离线单机环境下，文件通过 Blob + <a download> 写入系统下载目录。
 * 若环境不支持（例如部分老版本 WebView 在 file:// 下忽略 a.download），
 * 返回 false，调用方应改用 IndexedDB 等持久化兜底。
 */

export interface SaveTextResult {
  ok: boolean
  /** 人类可读的保存位置（用于提示用户到底导出到了哪里）。 */
  where: string
  /** 原生/浏览器返回的错误信息（失败时）。 */
  error?: string
}

function downloadViaAnchor(filename: string, text: string, mime: string): boolean {
  try {
    const blob = new Blob([text], { type: mime })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = filename
    a.style.display = "none"
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    return true
  } catch (e) {
    console.error("downloadText failed", e)
    return false
  }
}

/**
 * v2.0.36：优先走安卓壳的原生保存桥（window.__save.saveText），
 * 把文件写入系统「下载」目录并返回真实路径；浏览器环境回退 a[download]。
 * 旧版安卓 WebView 没有任何 download listener，Blob 下载会静默失败，
 * 所以这里不能只返回 true 就完事 —— 必须让用户知道文件去了哪里。
 */
export function saveTextFile(
  filename: string,
  text: string,
  mime = "application/octet-stream"
): SaveTextResult {
  try {
    const bridge = (globalThis as unknown as { __save?: { saveText?: (f: string, t: string, m: string) => string } })
      .__save
    if (bridge && typeof bridge.saveText === "function") {
      const raw = String(bridge.saveText(filename, text, mime) ?? "")
      if (raw.startsWith("OK|")) return { ok: true, where: raw.slice(3) }
      if (raw.startsWith("ERR|")) {
        const err = raw.slice(4)
        const fallbackOk = downloadViaAnchor(filename, text, mime)
        return fallbackOk
          ? { ok: true, where: "浏览器默认下载目录" }
          : { ok: false, where: "", error: err }
      }
      return { ok: true, where: "系统下载目录" }
    }
  } catch (e) {
    console.warn("[download] native save failed, fallback to anchor:", e)
  }
  const ok = downloadViaAnchor(filename, text, mime)
  return { ok, where: ok ? "浏览器默认下载目录" : "" }
}

export function downloadText(
  filename: string,
  text: string,
  mime = "application/octet-stream"
): boolean {
  return saveTextFile(filename, text, mime).ok
}
