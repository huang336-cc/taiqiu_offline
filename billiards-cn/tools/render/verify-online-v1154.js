/**
 * v1.15.4：回放进度条「实机可点/可拖 + 拖动后续播」验收。
 *
 * 全程用真实触摸事件（CDP Input.dispatchTouchEvent，pointerType=touch）打在
 * 进度条上 —— 不是直接调用 seekFraction，因为用户反馈的是「手指按下去没反应」，
 * 必须验证命中测试与指针链路，而不是验证 API。
 */
const puppeteer = require("puppeteer-core")
const fs = require("fs")
const BASE = process.env.BASE || "https://a7b9dc0cd0da80587.app.workbuddy.host"
const SC = "?sharecode=I67DJCFW6E"
const CHROME = "/usr/bin/chromium"
const OUT = "/workspace"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const results = []
function check(name, ok, detail) {
  results.push({ name, ok, detail })
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`)
}
async function waitFor(p, fn, budget, label) {
  const t = Date.now()
  while (Date.now() - t < budget) {
    if (await p.evaluate(fn).catch(() => false)) return true
    await sleep(100)
  }
  throw new Error("timeout " + label)
}

;(async () => {
  const br = await puppeteer.launch({
    executablePath: CHROME,
    headless: false,
    protocolTimeout: 300000,
    args: [
      "--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--window-size=900,440", "--user-data-dir=/tmp/chrome-seek-" + Date.now(),
    ],
  })
  const p = await br.newPage()
  await p.setViewport({ width: 880, height: 420, isMobile: true, hasTouch: true, deviceScaleFactor: 1 })
  const errs = []
  p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)))
  const cdp = await p.target().createCDPSession()

  async function touch(type, points) {
    await cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points })
  }
  async function tapAt(x, y) {
    await touch("touchStart", [{ x, y, radiusX: 6, radiusY: 6, force: 1 }])
    await sleep(60)
    await touch("touchEnd", [])
    await sleep(120)
  }

  console.log("== 造局 ==")
  await p.goto(`${BASE}/play.html?bot=ClawBreak&_=${Date.now()}${"&"}sharecode=I67DJCFW6E`, { waitUntil: "domcontentloaded", timeout: 120000 })
  const C = "globalThis.__bc?.container || window.container"
  await waitFor(p, new Function(`const c=${C};return !!(c&&c.table)`), 120000, "table")
  await waitFor(p, new Function(`const c=${C};return !!(c&&c.table&&c.table.cue&&c.table.cue.aimInputs&&!c.table.cue.aimInputs.isDisabled())`), 150000, "aim")

  const powers = [0.85, 0.78, 0.82, 0.75, 0.8]
  for (let k = 0; k < powers.length; k++) {
    const ready = await waitFor(p, new Function(`
      const c=${C}, ctrl=c&&c.controller
      if(!ctrl) return false
      if(ctrl.name==="PlaceBall"){document.getElementById("cueHit")?.click();return false}
      return typeof ctrl.playShot==="function"
    `), 45000, "shot" + k).catch(() => false)
    if (!ready) break
    await sleep(250)
    await p.evaluate(new Function(`const c=${C};c.table.cue.setAimAngle(${0.15 + k * 0.26},c.table);c.table.cue.setPower(${powers[k]});c.controller.playShot()`))
    await waitFor(p, new Function(`const c=${C};return c.controller?.name!=="PlayShot"`), 60000, "done" + k).catch(() => {})
    await sleep(500)
  }
  const compressed = await p.evaluate(new Function(`const c=${C};return c.recorder.getWholeGameCompressed()`))
  console.log("  回放数据", compressed.length, "字节")

  console.log("== 进回放 ==")
  const id = "seek_" + Date.now()
  await p.evaluate(new Function(`try{sessionStorage.setItem("bcr:${id}", ${JSON.stringify(compressed)})}catch(e){}`))
  await p.goto(`${BASE}/play.html?replayId=${encodeURIComponent(id)}&ruletype=nineball&sharecode=I67DJCFW6E&_=${Date.now()}`, { waitUntil: "domcontentloaded", timeout: 120000 })
  await waitFor(p, new Function(`const c=${C};return c?.controller?.name==="Replay"`), 90000, "replay")
  await sleep(1600)

  // ---- 1. DOM 尺寸 ----
  const geo = await p.evaluate(() => {
    const wrap = document.querySelector(".replay-seek-wrap")
    const input = document.getElementById("replaySeek")
    const bar = document.getElementById("replaySeekBar")
    const btn = document.getElementById("replayPauseBtn")
    let thumbW = "n/a"
    for (const sh of Array.from(document.styleSheets)) {
      let rules = []
      try { rules = Array.from(sh.cssRules) } catch (e) { continue }
      for (const r of rules) {
        const t = r.cssText || ""
        if (t.includes("::-webkit-slider-thumb")) {
          const m = t.match(/width:\s*([0-9.]+)px/)
          if (m) thumbW = m[1] + "px"
        }
      }
    }
    const r = (el) => {
      if (!el) return null
      const b = el.getBoundingClientRect()
      return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }
    }
    return {
      wrap: r(wrap), input: r(input), bar: r(bar), pauseBtn: r(btn),
      wrapStyleH: wrap ? getComputedStyle(wrap).height : null,
      thumbW,
    }
  })
  console.log("  DOM:", JSON.stringify(geo))
  check("进度条容器高度 ≥ 40px", geo.wrap && geo.wrap.h >= 40, `${geo.wrap?.h}px`)
  check("暂停按钮高度 ≥ 36px", geo.pauseBtn && geo.pauseBtn.h >= 36, `${geo.pauseBtn?.h}px`)
  check("滑块尺寸 = 24px", String(geo.thumbW) === "24px", String(geo.thumbW))

  const seekRect = geo.wrap
  const midY = seekRect.y + seekRect.h / 2
  const xAt = (f) => Math.round(seekRect.x + seekRect.w * f)

  const state = () => p.evaluate(new Function(`const c=${C};const pl=c.controller.player;return {paused:pl.paused, finished:pl.finished, frac:+pl.fraction.toFixed(4), t:Math.round(pl.cursorMs)}`))

  // 确保在播
  let s0 = await state()
  if (s0.paused) {
    await p.evaluate(new Function(`const c=${C};c.controller.player.resume();c.controller.syncPauseBtn?.()`))
    await sleep(700)
    s0 = await state()
  }
  check("回放初始在播放", !s0.paused, `frac=${s0.frac}`)

  // ---- 2. 热区：在轨道中心上方 22px（视觉上已离开 9px 轨道）点击，应能跳转 ----
  const yAbove = Math.round(midY - 22)
  const before2 = await state()
  await tapAt(xAt(0.45), yAbove)
  await sleep(500)
  const after2 = await state()
  check(
    "轨道上方 22px 处点击可跳转（热区够大）",
    Math.abs(after2.frac - 0.45) < 0.08 && Math.abs(after2.t - before2.t) > 200,
    `${before2.frac} → ${after2.frac}`
  )
  check("点击跳转后仍在播放（拖动前在播）", !after2.paused, `paused=${after2.paused}`)

  // ---- 3. 真实拖动：touchStart → 多次 move → touchEnd ----
  const t3a = await state()
  await touch("touchStart", [{ x: xAt(0.2), y: midY, radiusX: 6, radiusY: 6, force: 1 }])
  for (let i = 1; i <= 6; i++) {
    const f = 0.2 + (0.55 * i) / 6
    await touch("touchMove", [{ x: xAt(f), y: midY, radiusX: 6, radiusY: 6, force: 1 }])
    await sleep(90)
  }
  const mid3 = await state()
  await touch("touchEnd", [])
  await sleep(700)
  const t3b = await state()
  await sleep(700)
  const t3c = await state()
  check("拖动过程进度实时跟随", mid3.frac > 0.55 && mid3.frac < 0.9, `拖动中 frac=${mid3.frac}`)
  check("松手后落点正确", Math.abs(t3b.frac - 0.75) < 0.1, `frac=${t3b.frac}`)
  check("松手后继续播放（未停住）", !t3b.paused && t3c.t > t3b.t + 100, `paused=${t3b.paused}, t ${t3b.t}→${t3c.t}`)

  await p.screenshot({ path: `${OUT}/replay-seek-portrait.png` })

  // ---- 4. 用户主动暂停后拖动：应保持定格 ----
  await p.evaluate(new Function(`document.getElementById("replayPauseBtn")?.click()`))
  await sleep(300)
  const paused0 = await state()
  await touch("touchStart", [{ x: xAt(0.35), y: midY, radiusX: 6, radiusY: 6, force: 1 }])
  for (let i = 1; i <= 4; i++) {
    await touch("touchMove", [{ x: xAt(0.35 + 0.05 * i), y: midY, radiusX: 6, radiusY: 6, force: 1 }])
    await sleep(80)
  }
  await touch("touchEnd", [])
  await sleep(500)
  const paused1 = await state()
  check("拖动前已暂停 → 拖动后保持定格", paused0.paused && paused1.paused, `paused ${paused0.paused}→${paused1.paused}`)

  // ---- 5. 拖到最末尾：停结尾，不从头重播 ----
  await touch("touchStart", [{ x: seekRect.x + seekRect.w - 1, y: midY, radiusX: 6, radiusY: 6, force: 1 }])
  await sleep(120)
  await touch("touchEnd", [])
  await sleep(600)
  const endS = await state()
  await sleep(500)
  const endS2 = await state()
  check("拖到末尾停在结尾（不自动重播）", endS.finished && endS.paused && Math.abs(endS.frac - 1) < 0.001 && endS2.t >= endS.t - 50, `frac=${endS.frac}, finished=${endS.finished}`)

  // ---- 6. 点进球吸附点：跳转后继续播 ----
  const snap = await p.evaluate(() => {
    const el = document.querySelector(".replay-snap")
    if (!el) return null
    const b = el.getBoundingClientRect()
    return { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2), n: document.querySelectorAll(".replay-snap").length }
  })
  if (snap) {
    // 先回到开头并在播
    await p.evaluate(new Function(`const c=${C};c.controller.player.seekFraction(0.02);c.controller.player.resume();c.controller.syncPauseBtn?.()`))
    await sleep(600)
    await tapAt(snap.x, snap.y)
    await sleep(600)
    const snapS = await state()
    await sleep(500)
    const snapS2 = await state()
    check(`点进球吸附点后继续播放（共 ${snap.n} 个点）`, !snapS.paused && snapS2.t > snapS.t + 50, `frac=${snapS.frac}, paused=${snapS.paused}`)
  }

  await p.screenshot({ path: `${OUT}/replay-seek-end.png` })

  if (errs.length) console.log("pageerrors:", errs.slice(0, 3))
  const pass = results.filter((r) => r.ok).length
  console.log(`\n=== ${pass}/${results.length} 通过 ===`)
  await br.close()
  process.exit(pass === results.length ? 0 : 1)
})().catch((e) => { console.error("FATAL", e.message); process.exit(2) })
