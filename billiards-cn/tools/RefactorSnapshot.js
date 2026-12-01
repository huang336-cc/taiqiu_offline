/**
 * 重构行为快照（方案 A：纯前端拆分的安全网）。
 *
 * 目的：拆分 TS 大文件前后，用同一脚本抓取「结构性信号」并对比，
 * 确保拆分只改代码组织、不改运行时行为。刻意不用像素截图，
 * 避免 headless swiftshader 的渲染抖动造成误报。
 *
 * 抓取信号：
 *   - pageerror / console error / requestfailed
 *   - 首页 menu.html：版本、主题按钮数、关键 DOM.id 集合、屏幕数
 *   - 对局页 play.html：__bc 是否就绪、构造函数暴露、WebGL canvas 是否创建
 *   - dist 下所有 .js/.css/.html 的 SHA-1（作为产物指纹基线）
 *
 * 用法：
 *   node tools/RefactorSnapshot.js <dist目录> <输出json>
 * 例：
 *   node tools/RefactorSnapshot.js dist /tmp/snap-before.json
 */
const fs = require("fs")
const path = require("path")
const crypto = require("crypto")
const puppeteer = require("puppeteer-core")
const os = require("os")

const DIST = path.resolve(process.argv[2] || "dist")
const OUT = path.resolve(process.argv[3] || "/tmp/refactor-snapshot.json")
const CHROME = "/usr/bin/google-chrome"

function sha1(buf) {
  return crypto.createHash("sha1").update(buf).digest("hex")
}

function walk(dir, exts, base, acc) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name)
    const st = fs.statSync(p)
    if (st.isDirectory()) {
      if (name === "models" || name === "assets" || name === "previews" || name === "sfx" || name === "sounds") continue
      walk(p, exts, base, acc)
    } else if (exts.some((e) => name.endsWith(e))) {
      acc[path.relative(base, p)] = sha1(fs.readFileSync(p))
    }
  }
}

async function inspectPage(browser, url, probe) {
  const page = await browser.newPage()
  await page.setViewport({ width: 1200, height: 700, deviceScaleFactor: 1 })
  const errors = []
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message))
  page.on("console", (m) => {
    if (m.type() === "error") errors.push("console.error: " + m.text())
  })
  page.on("requestfailed", (r) =>
    errors.push("reqfail: " + r.url() + " :: " + (r.failure() && r.failure().errorText))
  )
  let result
  try {
    await page.goto(url, { waitUntil: "load", timeout: 60000 })
  } catch (e) {
    errors.push("goto: " + e.message)
  }
  // 给脚本一点启动时间
  await new Promise((r) => setTimeout(r, 2500))
  result = await page.evaluate(probe).catch((e) => ({ probeError: e.message }))
  await page.close()
  return { errors, result }
}

async function main() {
  const fingerprint = {}
  walk(DIST, [".js", ".css", ".html"], DIST, fingerprint)

  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: "new",
    args: [
      "--no-sandbox",
      "--hide-scrollbars",
      "--disable-dev-shm-usage",
      "--no-zygote",
      "--ozone-platform=headless",
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--user-data-dir=/tmp/chrome-refactor-snap-v2",
      "--in-process-gpu",
      "--disable-gpu-sandbox",
      "--allow-file-access-from-files",
    ],
    env: { ...process.env, DISPLAY: "" },
  })

  const menu = await inspectPage(browser, `file://${DIST}/menu.html`, () => {
    const q = (s) => document.querySelectorAll(s).length
    return {
      version: window.__BILLIARDS_VERSION__ || null,
      themeDots: q("button.theme-dot"),
      screens: q("main.screen"),
      modeCards: q("#modeGrid button"),
      opponentSegs: q("#opponentSeg button"),
      hasStart: !!document.getElementById("btnStart"),
      hasLanEntry: !!document.getElementById("btnLanEntry"),
      dataTheme: document.documentElement.getAttribute("data-ui-theme"),
    }
  })

  const play = await inspectPage(browser, `file://${DIST}/play.html?debug=1`, () => {
    const bc = globalThis.__bc
    return {
      hasBc: !!bc,
      hasPocketGeometry: !!(bc && bc.PocketGeometry),
      hasExitToMenu: typeof globalThis.__onExitToMenu === "function",
      canvasCount: document.querySelectorAll("canvas").length,
      webglCanvas: (() => {
        const c = document.querySelector("canvas")
        return !!(c && (c.getContext("webgl2") || c.getContext("webgl")))
      })(),
    }
  })

  await browser.close()

  const snap = {
    dist: DIST,
    generated: new Date().toISOString(),
    fingerprint,
    menu,
    play,
  }
  fs.writeFileSync(OUT, JSON.stringify(snap, null, 2))
  console.log("快照写入:", OUT)
  console.log("menu:", JSON.stringify(menu.result), "errors:", menu.errors.length)
  console.log("play:", JSON.stringify(play.result), "errors:", play.errors.length)
  console.log("产物指纹文件数:", Object.keys(fingerprint).length)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
