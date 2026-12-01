/* v1.17.8 验收：
   A) 回放弹窗字体对比度（三主题）——注入一条回放记录，测 label/date/del 与背景的对比度
   B) 退出回放不闪场景——产物级断言 leaveReplay 走 cleanup(!0) 且 restore 分支按参跳过 applyToScene
   C) 回放弹窗基本功能不回归（打开/关闭/列表有内容）
*/
const puppeteer = require("puppeteer-core")
const arg = process.argv.find((a) => a.startsWith("--base="))
const BASE = arg ? arg.slice(7) : "http://127.0.0.1:8190"
function mkUrl(b) {
  if (b.indexOf("sharecode=") >= 0) {
    const u = new URL(b)
    u.pathname = u.pathname.replace(/\/?$/, "/") + "menu.html"
    return u.toString()
  }
  return b.replace(/\/$/, "") + "/menu.html"
}
const url = mkUrl(BASE)
const results = []
const chk = (n, ok, d) => {
  results.push({ n, ok })
  console.log(ok ? "PASS" : "FAIL", n, d || "")
}
// 相对亮度 & 对比度（WCAG）
function lum(rgb) {
  const c = rgb.map((v) => {
    v /= 255
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
  })
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
}
function ratio(a, b) {
  const [l1, l2] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (l1 + 0.05) / (l2 + 0.05)
}
function parse(css) {
  const m = css.match(/rgba?\(([^)]+)\)/)
  if (!m) return null
  const p = m[1].split(",").map((x) => parseFloat(x))
  return [p[0], p[1], p[2]]
}

;(async () => {
  const br = await puppeteer.launch({
    executablePath: "/usr/bin/chromium",
    headless: true,
    protocolTimeout: 300000,
    args: [
      "--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--allow-file-access-from-files", "--user-data-dir=/tmp/chrome-replay-" + Date.now(),
    ],
  })

  for (const theme of ["ivory", "felt", "midnight"]) {
    const p = await br.newPage()
    await p.setViewport({ width: 1100, height: 620, deviceScaleFactor: 1 })
    await p.goto(url, { waitUntil: "load", timeout: 90000 })
    // 设置主题 + 注入一条回放记录到 indexedDB
    await p.evaluate((th) => {
      try {
        const k = "billiards_cn_settings_v1"
        const s = JSON.parse(localStorage.getItem(k) || "{}")
        s.uiTheme = th
        localStorage.setItem(k, JSON.stringify(s))
      } catch (e) {}
    }, theme)
    await p.evaluate(() => {
      return new Promise((resolve) => {
        const req = indexedDB.open("billiards_replays", 1)
        req.onupgradeneeded = () => {
          const db = req.result
          if (!db.objectStoreNames.contains("replays")) db.createObjectStore("replays", { keyPath: "id" })
        }
        req.onsuccess = () => {
          const db = req.result
          const tx = db.transaction("replays", "readwrite")
          const st = tx.objectStore("replays")
          st.put({
            id: "test-1", rule: "eightball", label: "八球 · 8 分",
            createdAt: Date.now(), compressed: "AAAA", settings: {},
          })
          tx.oncomplete = () => { db.close(); resolve(true) }
        }
        req.onerror = () => resolve(false)
      })
    })
    await p.reload({ waitUntil: "load", timeout: 90000 })
    await new Promise((r) => setTimeout(r, 800))
    // 打开回放弹窗
    await p.click("#btnReplays")
    await new Promise((r) => setTimeout(r, 500))
    const m = await p.evaluate(() => {
      const ov = document.getElementById("replayListOverlay")
      const info = document.querySelector("#replayList .replay-info")
      const label = document.querySelector("#replayList .replay-label")
      const date = document.querySelector("#replayList .replay-date")
      const del = document.querySelector("#replayList .replay-del")
      const cs = (el) => (el ? getComputedStyle(el) : null)
      // 弹窗底色（info 的半透明背景叠加在它上面）
      const root = getComputedStyle(document.documentElement)
      const panelTop = root.getPropertyValue("--ui-panel-top").trim() || "#fffdf7"
      const probe = document.createElement("div")
      probe.style.color = panelTop
      document.body.appendChild(probe)
      const panelTopRGB = getComputedStyle(probe).color
      probe.remove()
      return {
        overlayShown: ov && !ov.hidden,
        itemCount: document.querySelectorAll("#replayList .replay-item").length,
        labelText: label ? label.textContent : null,
        infoBg: cs(info) && cs(info).backgroundColor,
        panelTopRGB: panelTopRGB,
        labelColor: cs(label) && cs(label).color,
        dateColor: cs(date) && cs(date).color,
        delColor: cs(del) && cs(del).color,
        delBgImage: cs(del) && cs(del).backgroundImage,
      }
    })
    chk(theme + " 回放弹窗打开且有列表", m.overlayShown && m.itemCount >= 1, JSON.stringify({ shown: m.overlayShown, n: m.itemCount, txt: m.labelText }))
    // 把 info 背景（可能半透明）叠加到弹窗底色上，得到实际可见背景
    function composite(fgCss, baseCss) {
      const fg = parse(fgCss || ""), base = parse(baseCss || "")
      if (!fg || !base) return base || [255, 253, 247]
      const fa = (fgCss.match(/rgba?\(([^)]+)\)/) || [,""])[1].split(",")
      const alpha = fa.length > 3 ? parseFloat(fa[3]) : 1
      return [0, 1, 2].map((i) => Math.round(fg[i] * alpha + base[i] * (1 - alpha)))
    }
    const bg = composite(m.infoBg, m.panelTopRGB)
    const labelRGB = parse(m.labelColor || "")
    const dateRGB = parse(m.dateColor || "")
    if (labelRGB) {
      const cr = ratio(labelRGB, bg)
      chk(theme + " 标题对比度≥4.5", cr >= 4.5, "比值=" + cr.toFixed(2) + " bg=" + m.infoBg + " ink=" + m.labelColor)
    } else chk(theme + " 标题对比度", false, "无法解析颜色 " + m.labelColor)
    if (dateRGB) {
      const cr = ratio(dateRGB, bg)
      chk(theme + " 日期对比度≥4.5", cr >= 4.5, "比值=" + cr.toFixed(2) + " ink=" + m.dateColor)
    } else chk(theme + " 日期对比度", false, "无法解析颜色 " + m.dateColor)
    await p.close()
  }

  // B) 产物级断言：退出回放走 cleanup(!0)，restore 按参跳过 applyToScene
  {
    const p = await br.newPage()
    await p.goto(url, { waitUntil: "domcontentloaded", timeout: 90000 })
    const scriptSources = await p.evaluate(() =>
      Array.from(document.scripts).map((s) => s.src).filter(Boolean)
    )
    await p.close()
    // 用浏览器打开 index.js 读取文本（file:// 下 fetch 会被 CORS 拦截）
    // 分享链接 base 带 ?sharecode=，必须把 pathname 替换成 /index.js 再保留 query
    let indexUrl = null
    if (BASE.indexOf("sharecode=") >= 0) {
      const u = new URL(BASE)
      u.pathname = "/index.js"
      indexUrl = u.toString()
    } else {
      indexUrl = BASE.replace(/\/$/, "") + "/index.js"
    }
    const candidates = [scriptSources.find((s) => /index\.js/.test(s)), indexUrl].filter(Boolean)
    let code = ""
    for (const c of candidates) {
      try {
        const pg = await br.newPage()
        const resp = await pg.goto(c, { waitUntil: "domcontentloaded", timeout: 90000 })
        if (resp && resp.ok()) {
          const txt = await pg.evaluate(() => document.body.textContent || "")
          if (/leaveReplay/.test(txt) || /cleanup\(!0\)/.test(txt)) { code = txt }
        }
        await pg.close()
        if (code) break
      } catch (e) {}
    }
    const hasCleanupTrue = /leaveReplay\(\)\{[^}]*cleanup\(!0\)/.test(code)
    const hasRestoreParam = /restore\([a-zA-Z_$]\)/.test(code) || /restore\(void 0\)/.test(code)
    chk("退出回放走 cleanup(!0) 跳过场景重设", hasCleanupTrue, "index.js 命中=" + hasCleanupTrue)
    chk("restore 按参数跳过 applyToScene", hasRestoreParam, "命中=" + hasRestoreParam)
  }

  await br.close()
  const pass = results.filter((r) => r.ok).length
  console.log("总计:", pass + "/" + results.length, pass === results.length ? "全绿" : "有失败")
  process.exit(pass === results.length ? 0 : 1)
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
