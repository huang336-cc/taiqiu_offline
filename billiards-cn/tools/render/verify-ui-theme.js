/**
 * v1.16.0 全界面主题验收：真实 Chromium 渲染，逐屏截图三套主题。
 * 覆盖：首页大厅、设置二级屏、对局 HUD、帮助 iframe。
 * 用 localStorage 写入 uiTheme 后 reload，模拟真实用户主题切换。
 */
const puppeteer = require("puppeteer-core")
const fs = require("fs")
const path = require("path")

const BASE = (() => {
  const hit = process.argv.find((a) => a.startsWith("--base="))
  return hit ? hit.split("=")[1] : "http://127.0.0.1:8190"
})()
const OUT = (() => {
  const hit = process.argv.find((a) => a.startsWith("--out="))
  return hit ? hit.split("=")[1] : "/workspace/ui-theme-verify"
})()
const THEMES = ["ivory", "felt", "midnight"]
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function waitFor(p, fn, budget, label) {
  const t = Date.now()
  while (Date.now() - t < budget) {
    try { if (await p.evaluate(fn)) return true } catch (e) {}
    await sleep(120)
  }
  throw new Error("timeout: " + label)
}

async function setTheme(p, theme) {
  await p.evaluate((t) => {
    const k = "billiards_cn_settings_v1"
    let o = {}
    try { o = JSON.parse(localStorage.getItem(k) || "{}") } catch (e) {}
    o.uiTheme = t
    localStorage.setItem(k, JSON.stringify(o))
  }, theme)
}

;(async () => {
  fs.mkdirSync(OUT, { recursive: true })
  const br = await puppeteer.launch({
    executablePath: "/usr/bin/chromium",
    headless: false,
    protocolTimeout: 300000,
    args: [
      "--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--window-size=1280,720",
      "--user-data-dir=/tmp/chrome-uiverify-" + Date.now(),
    ],
  })
  const p = await br.newPage()
  await p.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 })

  const report = { themes: {}, errors: [] }
  p.on("pageerror", (e) => report.errors.push(String(e.message)))

  for (const theme of THEMES) {
    report.themes[theme] = {}

    // ---------- 首页大厅 ----------
    await p.goto(`${BASE}/menu.html?sharecode=I67DJCFW6E`, { waitUntil: "load", timeout: 60000 })
    await setTheme(p, theme)
    await p.reload({ waitUntil: "load", timeout: 60000 })
    await waitFor(p, () => document.documentElement.getAttribute("data-ui-theme") != null, 20000, "menu theme attr")
    await sleep(1200)
    const menuState = await p.evaluate(() => ({
      theme: document.documentElement.getAttribute("data-ui-theme"),
      homeTheme: document.documentElement.getAttribute("data-home-theme"),
      activeSeg: Array.from(document.querySelectorAll("[data-theme-value].active")).map((b) => b.getAttribute("data-theme-value")),
      screen: document.querySelector(".screen.active")?.id || null,
      hasHeader: !!document.querySelector(".app"),
    }))
    report.themes[theme].menu = menuState
    await p.screenshot({ path: path.join(OUT, `${theme}-01-lobby.png`) })

    // ---------- 设置二级屏 ----------
    // 尝试点击设置齿轮 / 设置入口
    const opened = await p.evaluate(() => {
      const btns = Array.from(document.querySelectorAll("button, [role=button], .icon-btn, #btnSettings"))
      const b = btns.find((x) => /设置|setting|gear/i.test((x.id||"") + " " + (x.textContent||"") + " " + (x.getAttribute("aria-label")||"")))
      if (b) { b.click(); return b.id || b.textContent.trim().slice(0, 12) }
      return null
    })
    await sleep(700)
    const screenNow = await p.evaluate(() => document.querySelector(".screen.active")?.id || null)
    report.themes[theme].settings = { clicked: opened, screen: screenNow }
    await p.screenshot({ path: path.join(OUT, `${theme}-02-settings.png`) })

    // ---------- 对局 HUD ----------
    await p.goto(`${BASE}/play.html?debug=1&practice&ruletype=nineball&sharecode=I67DJCFW6E&_=${Date.now()}`, { waitUntil: "load", timeout: 90000 })
    await waitFor(p, () => {
      const c = globalThis.__bc && globalThis.__bc.container
      return !!(c && c.view && c.view.scene)
    }, 90000, "play scene")
    await sleep(1800)
    const playState = await p.evaluate(() => ({
      theme: document.documentElement.getAttribute("data-ui-theme"),
      hasPanel: !!document.querySelector(".panel"),
      hasScore: !!document.querySelector(".score-card"),
    }))
    report.themes[theme].play = playState
    await p.screenshot({ path: path.join(OUT, `${theme}-03-play.png`) })

    // ---------- 帮助 iframe ----------
    const helpOpened = await p.evaluate(() => {
      const b = document.querySelector("#menu") || Array.from(document.querySelectorAll("button")).find((x) => /菜单|menu|设置/i.test((x.id||"")+(x.textContent||"")))
      if (b) { b.click(); return true }
      return false
    })
    await sleep(900)
    const helpState = await p.evaluate(() => {
      const ov = document.querySelector("#helpOverlay")
      const f = document.querySelector("#helpOverlay iframe")
      let iframeTheme = null
      try { iframeTheme = f && f.contentDocument && f.contentDocument.documentElement.getAttribute("data-ui-theme") } catch (e) {}
      return { helpOpened: !!ov && ov.offsetHeight > 0, iframeTheme }
    })
    report.themes[theme].help = { clicked: helpOpened, ...helpState }
    await p.screenshot({ path: path.join(OUT, `${theme}-04-help.png`) })
  }

  fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report, null, 2))
  await br.close()
})().catch((e) => { console.error(e); process.exit(1) })
