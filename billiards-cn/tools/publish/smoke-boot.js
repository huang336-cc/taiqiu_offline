#!/usr/bin/env node
/**
 * 启动冒烟门禁（v2.5.1 事故后补）。
 *
 * 背景：v2.5.0 合入分支后，src/index.ts 里新增的 `let bootLod = 3` 声明晚于
 * `initialise()` 调用，运行到 `bootLod = settings.lod` 时抛 TDZ ReferenceError，
 * 整个 3D 初始化中断；tsc / lint / jest / harness 全绿，线上却只剩静态 HUD 与纯色背景。
 *
 * 本门禁在投放前用真实 Chrome（SwiftShader 软渲染）打开本地构建好的 play.html，
 * 断言：
 *   1) 无 pageerror、无 `[boot] 初始化失败` 控制台报错；
 *   2) canvas 存在且尺寸 > 0；
 *   3) `__bc.container.view.renderer` / `table` 就绪且球数 > 0；
 *   4) WebGL 中心像素可读且画面非单一纯色（排除初始化中断后的纯色底）。
 * 任一失败即 exit 1，中止发布。
 *
 * 用法：
 *   node smoke-boot.js [--dist=dist] [--timeout=60000]
 *   node smoke-boot.js --url=https://example.com/play.html?debug=1
 */
"use strict"

const http = require("node:http")
const fs = require("node:fs")
const path = require("node:path")
const { spawnSync } = require("node:child_process")
const puppeteer = require(path.resolve(__dirname, "../../node_modules/puppeteer-core"))

function arg(name, def) {
  const hit = process.argv.slice(2).find((a) => a === `--${name}` || a.startsWith(`--${name}=`))
  if (!hit) return def
  const i = hit.indexOf("=")
  return i < 0 ? true : hit.slice(i + 1)
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".glb": "model/gltf-binary",
  ".mp3": "audio/mpeg",
  ".woff2": "font/woff2",
}

function serve(dist) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let rel
      try {
        rel = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname)
      } catch {
        res.writeHead(400).end()
        return
      }
      if (rel === "/") rel = "/play.html"
      const file = path.join(dist, path.normalize(rel).replace(/^(\.\.[/\\])+/, ""))
      if (!file.startsWith(dist + path.sep) && file !== dist) {
        res.writeHead(403).end()
        return
      }
      fs.readFile(file, (err, buf) => {
        if (err) {
          res.writeHead(404).end("not found")
          return
        }
        res.writeHead(200, { "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream" })
        res.end(buf)
      })
    })
    server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port }))
  })
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

;(async () => {
  const timeout = Number(arg("timeout", 60000))
  const dist = path.resolve(arg("dist", path.resolve(__dirname, "../../dist")))
  let url = arg("url", "")
  let closer = () => {}

  if (!url) {
    if (!fs.existsSync(path.join(dist, "play.html"))) {
      throw new Error(`找不到 ${path.join(dist, "play.html")}`)
    }
    const { server, port } = await serve(dist)
    closer = () => new Promise((r) => server.close(r))
    url = `http://127.0.0.1:${port}/play.html?debug=1&ruletype=eightball&bot=ClawBreak&practice=true`
  }

  let browser
  try {
    browser = await puppeteer.launch({
      executablePath: "/usr/bin/google-chrome",
      headless: "new",
      args: [
        "--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage",
        "--no-zygote", "--ozone-platform=headless",
        "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
        "--in-process-gpu", "--disable-gpu-sandbox",
        "--user-data-dir=/tmp/chrome-smoke-boot-" + Date.now(),
        "--window-size=1280,800",
      ],
      env: { ...process.env, DISPLAY: "" },
      defaultViewport: { width: 1280, height: 800 },
    })
    const page = await browser.newPage()
    const errors = []
    page.on("pageerror", (e) => errors.push("PAGEERROR: " + (e.stack || String(e))))
    page.on("console", async (m) => {
      if (m.type() !== "error") return
      const parts = await Promise.all(m.args().map((a) =>
        a.evaluate((x) => (x && x.stack) ? x.stack : String(x)).catch(() => a.toString())))
      errors.push("CONSOLE_ERROR: " + parts.join(" | "))
    })

    await page.goto(url, { waitUntil: "domcontentloaded", timeout })
    const fatalError = () => errors.some((e) => /\[boot\]\s*初始化失败/.test(e) || e.startsWith("PAGEERROR:"))
    let ready = false
    const deadline = Date.now() + timeout
    while (Date.now() < deadline && !ready && !fatalError()) {
      ready = await page.evaluate(() => {
        const c = globalThis.__bc && globalThis.__bc.container
        return !!(c && c.view && c.view.renderer && c.table && c.table.balls && c.table.balls.length > 0)
      }).catch(() => false)
      if (!ready) await sleep(300)
    }
    // 给首帧渲染留时间
    if (!fatalError()) await sleep(1800)

    const state = await page.evaluate(() => {
      const c = globalThis.__bc && globalThis.__bc.container
      const canvas = globalThis.document.querySelector("canvas")
      return {
        hasCanvas: !!canvas,
        canvas: canvas ? { w: canvas.width, h: canvas.height } : null,
        hasRenderer: !!(c && c.view && c.view.renderer),
        balls: c && c.table && c.table.balls ? c.table.balls.length : 0,
        sceneChildren: c && c.view && c.view.scene ? c.view.scene.children.length : 0,
      }
    })

    // WebGL 默认 preserveDrawingBuffer=false，readPixels 在帧后读到全 0；
    // 改为截取 canvas 区域的实际合成画面，统计颜色数与标准差来识别纯色/黑屏。
    let pixels = { colors: 0, stddev: 0, error: null }
    const shot = path.join("/tmp", `smoke-boot-${process.pid}.png`)
    try {
      const handle = await page.$("canvas")
      if (handle) {
        await handle.screenshot({ path: shot })
        const py = "import json,sys,collections\n" +
          "from PIL import Image\n" +
          "im=Image.open(sys.argv[1]).convert('RGB').resize((160,90))\n" +
          "px=list(im.getdata())\n" +
          "cs=collections.Counter(px)\n" +
          "mean=[sum(p[i] for p in px)/len(px) for i in range(3)]\n" +
          "var=sum(sum((p[i]-mean[i])**2 for i in range(3)) for p in px)/(3*len(px))\n" +
          "print(json.dumps({'colors':len(cs),'stddev':round(var**0.5,2)}))\n"
        const r = spawnSync("python3", ["-c", py, shot], { encoding: "utf-8", timeout: 30000 })
        if (r.status !== 0) throw new Error(r.stderr.trim() || "Pillow 分析失败")
        pixels = { ...JSON.parse(r.stdout.trim()), error: null }
      }
    } catch (e) {
      pixels.error = String(e.message)
    } finally {
      fs.rmSync(shot, { force: true })
    }

    const bootFail = errors.some((e) => /\[boot\]\s*初始化失败/.test(e))
    const checks = [
      ["无 [boot] 初始化失败", !bootFail],
      ["无 pageerror / console error", errors.length === 0],
      ["3D 初始化就绪（renderer + 球）", ready && state.hasRenderer && state.balls > 0],
      ["canvas 存在且尺寸 > 0", state.hasCanvas && state.canvas.w > 0 && state.canvas.h > 0],
      ["场景非空且画面非纯色", state.sceneChildren > 0 && pixels.colors >= 20 && pixels.stddev >= 3 && !pixels.error],
    ]

    console.log("=== 启动冒烟门禁 ===")
    console.log("URL:", url)
    console.log("STATE", JSON.stringify({ ...state, pixels }))
    for (const [name, ok] of checks) console.log(`${ok ? "PASS" : "FAIL"}  ${name}`)
    if (errors.length) console.log("ERRORS\n" + errors.slice(0, 5).join("\n"))
    const failed = checks.filter(([, ok]) => !ok)
    if (failed.length) {
      console.error(`启动冒烟门禁失败：${failed.length}/${checks.length} 项未通过，禁止发布。`)
      process.exitCode = 1
    } else {
      console.log(`启动冒烟门禁通过：${checks.length}/${checks.length}`)
    }
  } finally {
    if (browser) await browser.close()
    await closer()
  }
})().catch((e) => {
  console.error("启动冒烟门禁异常：", e.stack || e)
  process.exit(1)
})
