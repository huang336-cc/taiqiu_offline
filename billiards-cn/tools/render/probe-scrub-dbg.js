/**
 * 定位：为什么 .replay-seek-wrap 上的 pointerdown 没生效。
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
      "--window-size=844,390", "--user-data-dir=/tmp/chrome-dbg-" + Date.now(),
    ],
    env: { ...process.env, DISPLAY: "" },
  })
  const p = await br.newPage()
  await p.setViewport({ width: 844, height: 390, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
  try {
    await p.goto(`${BASE}/play.html?bot=ClawBreak`, { waitUntil: "domcontentloaded", timeout: 120000 })
    await waitFor(p, () => { const c = document.querySelector("#viewP1 canvas"); return !!(c && c.width > 0) }, 90000, "canvas")
    await waitFor(p, () => {
      const c = window.container
      return !!(c && c.table && c.table.cue && !c.table.cue.aimInputs.isDisabled())
    }, 150000, "aim")
    await sleep(1500)
    for (let k = 0; k < 2; k++) {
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
        c.table.cue.setAimAngle(0.3 + k * 0.4, c.table)
        c.table.cue.setPower(0.75)
        c.controller = c.controller.playShot()
      }, k)
      await waitFor(p, () => window.container.controller?.name !== "PlayShot", 60000, "d" + k).catch(() => {})
      await sleep(400)
    }
    const data = await p.evaluate(() => window.container.recorder.getWholeGameCompressed())
    const id = "dbg_" + Date.now()
    await p.evaluate((id, c) => {
      sessionStorage.setItem("bcr:" + id, c)
      location.href = `play.html?replayId=${encodeURIComponent(id)}&ruletype=nineball`
    }, id, data)
    await waitFor(p, () => !!(document.querySelector("#viewP1 canvas") || {}).width, 90000, "rcanvas")
    await waitFor(p, () => window.container?.controller?.name === "Replay", 60000, "rctrl")
    await sleep(1200)

    const dbg = await p.evaluate(() => {
      const ctrl = window.container.controller
      const el = document.getElementById("replaySeek")
      const wrap = el.closest(".replay-seek-wrap")
      window.__log = []
      ;["pointerdown", "pointermove", "pointerup", "mousedown", "touchstart", "click"].forEach((t) => {
        wrap.addEventListener(t, (e) => window.__log.push(`${t}:${(e.target.id || e.target.tagName)}`), true)
      })
      return {
        hasCtrl: !!ctrl,
        ctrlName: ctrl?.name,
        scrubWrapSet: !!(ctrl && ctrl.scrubWrap),
        sameNode: !!(ctrl && ctrl.scrubWrap === wrap),
        cs: {
          inputPE: getComputedStyle(el).pointerEvents,
          wrapTA: getComputedStyle(wrap).touchAction,
          wrapH: wrap.getBoundingClientRect().height,
        },
        btn: document.getElementById("replayPauseBtn")?.textContent,
        totalMs: Math.round(ctrl?.timeline?.totalMs || 0),
        cursor: Math.round(ctrl?.player?.cursorMs || 0),
      }
    })
    console.log("状态:", JSON.stringify(dbg, null, 1))

    // 1) 合成事件
    const synth = await p.evaluate(() => {
      const wrap = document.querySelector(".replay-seek-wrap")
      const r = wrap.getBoundingClientRect()
      const before = +document.getElementById("replaySeek").value
      wrap.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, clientX: r.left + r.width * 0.5, clientY: r.top + r.height / 2, pointerId: 1, pointerType: "mouse" }))
      wrap.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true, clientX: r.left + r.width * 0.5, clientY: r.top + r.height / 2, pointerId: 1, pointerType: "mouse" }))
      return { before, after: +document.getElementById("replaySeek").value, log: window.__log.slice(0, 8) }
    })
    console.log("合成事件:", JSON.stringify(synth))

    // 2) 真实鼠标
    const rect = await p.evaluate(() => {
      const r = document.querySelector(".replay-seek-wrap").getBoundingClientRect()
      return { x: r.x, y: r.y, w: r.width, h: r.height }
    })
    const y = rect.y + rect.h / 2
    await p.mouse.move(rect.x + rect.w * 0.2, y)
    await p.mouse.down()
    await p.mouse.move(rect.x + rect.w * 0.55, y, { steps: 6 })
    await p.mouse.up()
    await sleep(400)
    const real = await p.evaluate(() => ({
      v: +document.getElementById("replaySeek").value,
      cursor: Math.round(window.container.controller.player.cursorMs),
      paused: window.container.controller.player.paused,
      log: window.__log.slice(0, 12),
    }))
    console.log("真实鼠标:", JSON.stringify(real))

    // 3) 触摸
    const cdp = await p.target().createCDPSession()
    await p.evaluate(() => { window.__log = [] })
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: rect.x + rect.w * 0.25, y }] })
    await sleep(60)
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: rect.x + rect.w * 0.7, y }] })
    await sleep(60)
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
    await sleep(400)
    const touch = await p.evaluate(() => ({
      v: +document.getElementById("replaySeek").value,
      cursor: Math.round(window.container.controller.player.cursorMs),
      log: window.__log.slice(0, 12),
    }))
    console.log("触摸:", JSON.stringify(touch))
    await br.close()
  } catch (e) {
    console.error("异常:", e.message)
    await br.close()
    process.exit(2)
  }
})()
