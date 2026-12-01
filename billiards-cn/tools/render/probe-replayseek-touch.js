/**
 * 诊断 2：手机横屏 + 真实触摸事件（CDP Input.dispatchTouchEvent）拖回放进度条。
 * 用例：844x390（接近用户截图比例）、pointer 与 touch 两条路径各拖一次。
 */
const puppeteer = require("puppeteer-core")
const BASE = "http://127.0.0.1:8161"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const waitFor = async (p, fn, b, l) => {
  const t = Date.now()
  while (Date.now() - t < b) {
    if (await p.evaluate(fn).catch(() => false)) return true
    await sleep(100)
  }
  throw new Error("timeout " + l)
}

;(async () => {
  const br = await puppeteer.launch({
    executablePath: "/usr/bin/chromium",
    headless: "new",
    protocolTimeout: 240000,
    args: [
      "--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--ozone-platform=headless", "--use-gl=angle", "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader", "--in-process-gpu", "--disable-gpu-sandbox",
      "--window-size=844,390", "--user-data-dir=/tmp/chrome-ts-" + Date.now(),
    ],
    env: { ...process.env, DISPLAY: "" },
  })
  const p = await br.newPage()
  await p.setViewport({ width: 844, height: 390, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
  const errs = []
  p.on("pageerror", (e) => errs.push(String(e)))
  const cdp = await p.target().createCDPSession()
  try {
    console.log("== 造局 ==")
    await p.goto(`${BASE}/play.html?bot=ClawBreak`, { waitUntil: "domcontentloaded", timeout: 120000 })
    await waitFor(p, () => { const c = document.querySelector("#viewP1 canvas"); return !!(c && c.width > 0) }, 90000, "canvas")
    await waitFor(p, () => {
      const c = window.container
      return !!(c && c.table && c.table.cue && c.table.cue.aimInputs && !c.table.cue.aimInputs.isDisabled())
    }, 150000, "aim")
    for (let k = 0; k < 3; k++) {
      const ready = await waitFor(p, () => {
        const c = window.container, ctrl = c && c.controller
        if (!ctrl) return false
        if (ctrl.name === "PlaceBall") { document.getElementById("cueHit")?.click(); return false }
        return typeof ctrl.playShot === "function"
      }, 45000, "s" + k).catch(() => false)
      if (!ready) break
      await sleep(250)
      await p.evaluate((k) => {
        const c = window.container
        c.table.cue.setAimAngle(0.2 + k * 0.3, c.table)
        c.table.cue.setPower(0.8)
        c.controller = c.controller.playShot()
      }, k)
      await waitFor(p, () => window.container.controller?.name !== "PlayShot", 60000, "d" + k).catch(() => {})
      await sleep(500)
    }
    const data = await p.evaluate(() => window.container.recorder.getWholeGameCompressed())
    const id = "ts_" + Date.now()
    await p.evaluate((id, c) => {
      sessionStorage.setItem("bcr:" + id, c)
      location.href = `play.html?replayId=${encodeURIComponent(id)}&ruletype=nineball`
    }, id, data)
    await waitFor(p, () => !!(document.querySelector("#viewP1 canvas") || {}).width, 90000, "rcanvas")
    await waitFor(p, () => window.container?.controller?.name === "Replay", 60000, "rctrl")
    await sleep(1200)

    const geo = await p.evaluate(() => {
      const el = document.getElementById("replaySeek")
      const r = el.getBoundingClientRect()
      const cy = r.y + r.height / 2
      const hit = document.elementFromPoint(r.x + r.width / 2, cy)
      return {
        x: r.x, y: r.y, w: r.width, h: r.height,
        hit: `${hit?.tagName}#${hit?.id}.${hit?.className}`,
        vh: innerHeight, vw: innerWidth,
      }
    })
    console.log("  进度条几何:", JSON.stringify(geo))

    const drag = async (label, useTouch) => {
      const y = geo.y + geo.h / 2
      const x0 = geo.x + geo.w * 0.25
      const x1 = geo.x + geo.w * 0.72
      const before = await p.evaluate(() => ({
        v: document.getElementById("replaySeek").value,
        c: Math.round(window.container.controller.player.cursorMs),
      }))
      if (useTouch) {
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x0, y }] })
        for (let i = 1; i <= 8; i++) {
          await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x0 + ((x1 - x0) * i) / 8, y }] })
          await sleep(40)
        }
        const mid = await p.evaluate(() => ({
          v: document.getElementById("replaySeek").value,
          c: Math.round(window.container.controller.player.cursorMs),
        }))
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
        console.log(`  [${label}] before=${JSON.stringify(before)} mid=${JSON.stringify(mid)}`)
      } else {
        await p.mouse.move(x0, y)
        await p.mouse.down()
        for (let i = 1; i <= 8; i++) {
          await p.mouse.move(x0 + ((x1 - x0) * i) / 8, y)
          await sleep(40)
        }
        const mid = await p.evaluate(() => ({
          v: document.getElementById("replaySeek").value,
          c: Math.round(window.container.controller.player.cursorMs),
        }))
        await p.mouse.up()
        console.log(`  [${label}] before=${JSON.stringify(before)} mid=${JSON.stringify(mid)}`)
      }
      await sleep(500)
      const after = await p.evaluate(() => ({
        v: document.getElementById("replaySeek").value,
        c: Math.round(window.container.controller.player.cursorMs),
        paused: window.container.controller.player.paused,
      }))
      await sleep(1000)
      const later = await p.evaluate(() => ({
        c: Math.round(window.container.controller.player.cursorMs),
        paused: window.container.controller.player.paused,
      }))
      console.log(`  [${label}] after=${JSON.stringify(after)} 1s后=${JSON.stringify(later)}`)
    }

    await drag("touch", true)
    // 复位到开头再试鼠标
    await p.evaluate(() => window.container.controller.player.seekFraction(0.1))
    await sleep(300)
    await drag("mouse", false)
    console.log("  pageerror:", errs.slice(0, 3))
    await br.close()
  } catch (e) {
    console.error("异常:", e.message, errs.slice(0, 3))
    await br.close()
    process.exit(2)
  }
})()
