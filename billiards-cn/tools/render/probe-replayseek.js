/**
 * 诊断：回放进度条为什么拖不动。
 * 1) 造局 → 进回放
 * 2) 命中测试：进度条中心点上到底是哪个元素
 * 3) 真实鼠标按下+拖动，观察 value / cursorMs 是否变化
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
      "--window-size=420,880", "--user-data-dir=/tmp/chrome-rsk-" + Date.now(),
    ],
    env: { ...process.env, DISPLAY: "" },
  })
  const p = await br.newPage()
  const errs = []
  p.on("pageerror", (e) => errs.push(String(e)))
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
    console.log("  回放数据", data.length, "字节")

    const id = "rsk_" + Date.now()
    await p.evaluate((id, c) => {
      sessionStorage.setItem("bcr:" + id, c)
      location.href = `play.html?replayId=${encodeURIComponent(id)}&ruletype=nineball`
    }, id, data)
    await waitFor(p, () => !!(document.querySelector("#viewP1 canvas") || {}).width, 90000, "rcanvas")
    await waitFor(p, () => window.container?.controller?.name === "Replay", 60000, "rctrl")
    await sleep(1200)

    const box = await p.evaluate(() => {
      const el = document.getElementById("replaySeek")
      const bar = document.getElementById("replaySeekBar")
      const r = el.getBoundingClientRect()
      const cx = r.x + r.width / 2, cy = r.y + r.height / 2
      const hit = document.elementFromPoint(cx, cy)
      const stack = document.elementsFromPoint(cx, cy).slice(0, 6).map((e) => `${e.tagName}#${e.id}.${e.className}`)
      const cs = getComputedStyle(el)
      const bs = getComputedStyle(bar)
      return {
        rect: { x: r.x, y: r.y, w: r.width, h: r.height },
        hit: `${hit?.tagName}#${hit?.id}.${hit?.className}`,
        stack,
        barHidden: bar.hidden,
        barDisplay: bs.display,
        barZ: bs.zIndex,
        elPointer: cs.pointerEvents,
        elTouch: cs.touchAction,
        value: el.value,
        bodyClass: document.body.className,
        totalMs: window.container.controller.timeline?.totalMs,
        paused: window.container.controller.player?.paused,
      }
    })
    console.log("  进度条:", JSON.stringify(box, null, 1))

    // 真实鼠标拖动：从 20% 拖到 70%
    const y = box.rect.y + box.rect.h / 2
    const x0 = box.rect.x + box.rect.w * 0.2
    const x1 = box.rect.x + box.rect.w * 0.7
    await p.mouse.move(x0, y)
    await p.mouse.down()
    const afterDown = await p.evaluate(() => document.getElementById("replaySeek").value)
    for (let i = 1; i <= 10; i++) {
      await p.mouse.move(x0 + ((x1 - x0) * i) / 10, y)
      await sleep(30)
    }
    const duringDrag = await p.evaluate(() => ({
      v: document.getElementById("replaySeek").value,
      cursor: Math.round(window.container.controller.player.cursorMs),
      paused: window.container.controller.player.paused,
    }))
    await p.mouse.up()
    await sleep(400)
    const afterUp = await p.evaluate(() => ({
      v: document.getElementById("replaySeek").value,
      cursor: Math.round(window.container.controller.player.cursorMs),
      paused: window.container.controller.player.paused,
      frac: +window.container.controller.player.fraction.toFixed(3),
    }))
    // 松手后再等 1 秒，看是否继续播放（用户诉求）
    await sleep(1200)
    const later = await p.evaluate(() => ({
      cursor: Math.round(window.container.controller.player.cursorMs),
      paused: window.container.controller.player.paused,
    }))

    console.log("  按下瞬间 value:", afterDown)
    console.log("  拖动中:", JSON.stringify(duringDrag))
    console.log("  松手后:", JSON.stringify(afterUp))
    console.log("  1.2 秒后:", JSON.stringify(later))
    console.log("  pageerror:", errs.slice(0, 3))
    await p.screenshot({ path: "/tmp/replayseek.png" })
    await br.close()
  } catch (e) {
    console.error("异常:", e.message, errs.slice(0, 3))
    await br.close()
    process.exit(2)
  }
})()
