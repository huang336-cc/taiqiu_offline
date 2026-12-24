/**
 * v2.6.0：高频主题截图回归（真实 Chromium，5 套主题 × 首页/帮助页）。
 * 用法：node tools/render/verify-themes.js [--out=/tmp/theme-regression]
 * 断言：无 pageerror / console error，主题 data-ui-theme 生效、强调色与背景色有效且各主题有差异。
 */
const http = require("node:http")
const fs = require("node:fs")
const path = require("node:path")
const puppeteer = require("puppeteer-core")

const DIST = path.resolve(__dirname, "../../dist")
const OUT = (() => {
  const a = process.argv.find((x) => x.startsWith("--out="))
  return a ? a.slice(6) : "/tmp/taiqiu-theme-regression"
})()
const THEMES = ["felt", "ivory", "midnight", "mist", "abyss"]
const PAGES = ["menu.html", "help.html"]
const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml",
  ".ogg": "audio/ogg", ".mp3": "audio/mpeg", ".glb": "model/gltf-binary",
  ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf",
}

const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname).replace(/^\/+/, "")
  const file = path.join(DIST, rel)
  fs.readFile(file, (e, b) => {
    if (e) { res.writeHead(404).end("not found"); return }
    res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream" })
    res.end(b)
  })
})

;(async () => {
  fs.mkdirSync(OUT, { recursive: true })
  await new Promise((r) => server.listen(0, "127.0.0.1", r))
  const port = server.address().port
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/google-chrome", headless: "new",
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--ozone-platform=headless", "--window-size=1200,540"],
    defaultViewport: { width: 1200, height: 540, deviceScaleFactor: 1 },
  })
  const errors = []
  const fingerprints = new Set()
  let shots = 0
  try {
    const page = await browser.newPage()
    page.on("pageerror", (e) => errors.push("pageerror: " + e.message))
    const IGNORE_404 = ["favicon.ico", "previews/scene-min.jpg"]
    page.on("response", (r) => {
      if (r.status() === 404 && !IGNORE_404.some((x) => r.url().includes(x))) {
        errors.push("404: " + r.url())
      }
    })
    page.on("console", (m) => {
      if (m.type() === "error" && !/Failed to load resource: the server responded with a status of 404/.test(m.text())) {
        errors.push("console: " + m.text())
      }
    })
    for (const p of PAGES) {
      for (const t of THEMES) {
        await page.goto(`http://127.0.0.1:${port}/${p}?theme=${t}`, { waitUntil: "networkidle0" })
        // help.html 是 iframe：主题由父页 postMessage 写入，这里模拟父页下发
        if (p === "help.html") {
          await page.evaluate((theme) => document.documentElement.setAttribute("data-ui-theme", theme), t)
        }
        await new Promise((r) => setTimeout(r, 260))
        const info = await page.evaluate(() => {
          const root = document.documentElement
          const cs = getComputedStyle(root)
          return {
            theme: root.getAttribute("data-ui-theme"),
            accent: cs.getPropertyValue("--ui-accent").trim(),
            bg: cs.getPropertyValue("--ui-page").trim(),
            i18n: typeof window.BilliardsI18n?.t === "function",
          }
        })
        if (info.theme !== t) errors.push(`${p}?theme=${t} 实际主题为 ${info.theme}`)
        if (!info.accent || !info.bg || info.bg === "rgba(0, 0, 0, 0)") {
          errors.push(`${p}?theme=${t} 主题色或背景无效: ${JSON.stringify(info)}`)
        }
        if (!info.i18n) errors.push(`${p}?theme=${t} 共享 i18n 未加载`)
        fingerprints.add(t + ":" + info.accent)
        await page.screenshot({ path: path.join(OUT, `${p.replace(".html", "")}_${t}.png`) })
        shots++
      }
    }
  } finally {
    await browser.close()
    server.close()
  }
  console.log(`主题截图回归：${shots} 张，5 套主题，${fingerprints.size} 组主题指纹，错误 ${errors.length}`)
  if (errors.length) { for (const e of errors.slice(0, 10)) console.error("  ✗ " + e); process.exit(1) }
  if (fingerprints.size < THEMES.length) { console.error("  ✗ 主题强调色未产生足够差异"); process.exit(1) }
  console.log("✓ 高频主题截图回归通过，输出目录：" + OUT)
})().catch((e) => { console.error(e); process.exit(1) })
