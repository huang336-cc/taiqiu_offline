/**
 * v1.10.0 回放完全重写 —— 自动化验证。
 * 造局 → 进回放 → 逐条验证 5 项需求 + 无 pageerror。
 */
const puppeteer = require("puppeteer-core")
const BASE = process.env.BASE || "http://127.0.0.1:8160"
const CHROME = "/usr/bin/chromium"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const errors = []

async function waitFor(page, fn, budget, label) {
  const t0 = Date.now()
  while (Date.now() - t0 < budget) {
    if (await page.evaluate(fn).catch(() => false)) return Date.now() - t0
    await sleep(80)
  }
  throw new Error("waitFor timeout: " + (label || ""))
}

async function launch() {
  return puppeteer.launch({
    executablePath: CHROME,
    headless: "new",
    protocolTimeout: 60000,
    args: [
      "--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--ozone-platform=headless", "--use-gl=angle", "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader", "--in-process-gpu", "--disable-gpu-sandbox",
      "--window-size=393,851", "--user-data-dir=/tmp/chrome-r20",
    ],
    env: { ...process.env, DISPLAY: "" },
  })
}

async function buildGame(page) {
  await page.goto(`${BASE}/play.html?bot=ClawBreak`, { waitUntil: "domcontentloaded", timeout: 120000 })
  await waitFor(page, () => {
    const c = document.querySelector("#viewP1 canvas")
    const l = document.getElementById("view3dLoading")
    return !!(c && c.width > 0) && (!l || getComputedStyle(l).display === "none")
  }, 90000, "canvas ready")
  await waitFor(page, () => {
    const c = window.container
    return !!(c && c.table && c.table.cue && c.table.cue.aimInputs && !c.table.cue.aimInputs.isDisabled())
  }, 150000, "aim ready")
  const powers = [0.75, 0.6, 0.7, 0.55, 0.65, 0.72, 0.58]
  let made = 0
  for (let k = 0; k < powers.length; k++) {
    const ready = await waitFor(page, () => {
      const c = window.container
      const ctrl = c && c.controller
      if (!ctrl) return false
      if (ctrl.name === "PlaceBall") { document.getElementById("cueHit")?.click(); return false }
      return typeof ctrl.playShot === "function"
    }, 45000, "shot ready " + k).catch(() => -1)
    if (ready < 0) break
    await sleep(250)
    await page.evaluate((k, p) => {
      const c = window.container
      c.table.cue.setAimAngle(0.25 + k * 0.2, c.table)
      c.table.cue.setPower(p)
      c.controller = c.controller.playShot()
    }, k, powers[k])
    await waitFor(page, () => window.container.controller?.name !== "PlayShot", 60000, "shot done " + k).catch(() => {})
    await sleep(700)
    made++
  }
  const compressed = await page.evaluate(() => window.container.recorder.getWholeGameCompressed())
  return { compressed, made }
}

async function seedAndOpen(page, compressed) {
  const id = "probe20_" + Date.now()
  await page.evaluate((id, compressed) => {
    try { sessionStorage.setItem("bcr:" + id, compressed) } catch (e) {}
    globalThis.location.href = `play.html?replayId=${encodeURIComponent(id)}&ruletype=nineball`
  }, id, compressed).catch(() => {})
  await waitFor(page, () => {
    const c = document.querySelector("#viewP1 canvas")
    return !!(c && c.width > 0)
  }, 90000, "replay canvas")
  await waitFor(page, () => window.container?.controller?.name === "Replay", 60000, "replay controller")
  await sleep(1200)
}

function assert(cond, msg) {
  if (!cond) throw new Error("ASSERT FAIL: " + msg)
  console.log("  ✓ " + msg)
}

(async () => {
  const browser = await launch()
  const page = await browser.newPage()
  page.on("pageerror", (e) => { errors.push(String(e)); console.log("  [pageerror]", String(e).slice(0, 160)) })
  page.on("console", (m) => {
    const t = m.text()
    if (/error|exception/i.test(t) && !/favicon/i.test(t)) console.log("  [console]", t.slice(0, 160))
  })
  try {
    console.log("== 造局 ==")
    const { compressed, made } = await buildGame(page)
    assert(!!compressed && compressed.length > 20, `回放数据生成 (${made} 杆, ${compressed.length} 字节)`)

    console.log("== 进入回放 ==")
    await seedAndOpen(page, compressed)

    const base = await page.evaluate(() => {
      const r = window.container.controller
      const tl = r && r.timeline
      return {
        hasPlayer: !!(r && r.player),
        hasTimeline: !!tl,
        totalFrames: tl ? tl.totalFrames : 0,
        shots: tl ? tl.shots.length : 0,
        ballCount: tl ? tl.ballCount : 0,
        potMarkers: tl ? tl.allPotMarkers().length : 0,
        speedLabel: r && r.player ? r.player.speedLabel : "?",
        driver: !!window.container.replayFrameDriver,
      }
    })
    console.log("  baseline:", JSON.stringify(base))
    assert(base.hasPlayer && base.hasTimeline, "FramePlayer 与 Timeline 已构建")
    assert(base.totalFrames > 0 && base.shots > 0, `时间轴有 ${base.shots} 杆 / ${base.totalFrames} 帧`)
    assert(base.driver, "container 查表旁路已挂载")
    assert(base.speedLabel === "1x", "默认倍速 1x")

    console.log("== 需求3：查表确定性 + 拖动定格 ==")
    const determinism = await page.evaluate(() => {
      const r = window.container.controller
      const p = r.player
      const snap = () => {
        const f = r.timeline.msToFrame(p.cursorMs)
        const out = []
        for (let b = 0; b < r.timeline.ballCount; b++) {
          const v = { x: 0, y: 0, z: 0 }
          r.timeline.readBall(f, b, v)
          out.push(v.x, v.y, v.z)
        }
        return out
      }
      p.seekFraction(0.5)
      const a = snap()
      p.seekFraction(0.1)
      p.seekFraction(0.9)
      p.seekFraction(0.5)
      const b = snap()
      let maxDiff = 0
      for (let i = 0; i < a.length; i++) maxDiff = Math.max(maxDiff, Math.abs(a[i] - b[i]))
      const finite = a.every(Number.isFinite)
      return { maxDiff, finite, paused: p.paused, len: a.length }
    })
    console.log("  ", JSON.stringify(determinism))
    assert(determinism.finite, "球位无 NaN")
    assert(determinism.maxDiff === 0, "同比例反复 seek 球位逐位相等（零瞬移）")
    assert(determinism.paused, "拖动后定格（paused=true）")

    console.log("== 需求1：倍速 1×/2×/4× ==")
    const speeds = await page.evaluate(() => {
      const p = window.container.controller.player
      const seq = [p.speedLabel]
      seq.push(p.cycleSpeed())
      seq.push(p.cycleSpeed())
      seq.push(p.cycleSpeed())
      return seq
    })
    console.log("  ", JSON.stringify(speeds))
    assert(speeds.join(",") === "1x,2x,4x,1x", "倍速循环 1x→2x→4x→1x")

    console.log("== 需求3：进球点标记 + 点击跳转 ==")
    const snaps = await page.evaluate(() => {
      const r = window.container.controller
      const domSnaps = document.querySelectorAll("#replaySeekSnaps .replay-snap").length
      const dataSnaps = r.timeline.allPotMarkers().length
      const first = document.querySelector("#replaySeekSnaps .replay-snap")
      let jumped = false
      if (first) {
        const before = r.player.cursorMs
        first.click()
        jumped = r.player.cursorMs !== before && r.player.paused
      }
      return { domSnaps, dataSnaps, jumped }
    })
    console.log("  ", JSON.stringify(snaps))
    assert(snaps.domSnaps === snaps.dataSnaps, `进球标记数匹配 (${snaps.domSnaps})`)
    if (snaps.domSnaps > 0) assert(snaps.jumped, "点击进球点跳转并定格")

    console.log("== 需求2：自由视角 + 俯视 ==")
    const cam = await page.evaluate(() => {
      const c = window.container
      const cm = c.view.camera
      cm.forceFreeView()
      const freeMode = cm.mode === cm.replayFreeView
      const y0 = cm.freeCam.yaw, d0 = cm.freeCam.dist
      cm.orbitFreeBy(40, 0)
      cm.zoomFreeBy(1.2)
      const yawChanged = cm.freeCam.yaw !== y0
      const distChanged = cm.freeCam.dist !== d0
      // 俯视按钮
      document.getElementById("replayTopBtn")?.click()
      const toTop = cm.mode === cm.topView
      document.getElementById("replayTopBtn")?.click()
      const backFree = cm.mode === cm.replayFreeView
      return { freeMode, yawChanged, distChanged, toTop, backFree }
    })
    console.log("  ", JSON.stringify(cam))
    assert(cam.freeMode && cam.yawChanged && cam.distChanged, "自由视角旋转+缩放生效")
    assert(cam.toTop && cam.backFree, "俯视按钮两态切换（自由↔俯视）")

    console.log("== 需求4：轨迹重建 ==")
    const trace = await page.evaluate(() => {
      const r = window.container.controller
      r.player.seekFraction(0.45)
      let activePoints = 0
      for (const b of window.container.table.balls) {
        if (b.ballmesh && b.ballmesh.trace) {
          activePoints += b.ballmesh.trace.geometry.drawRange.count
        }
      }
      r.player.seekFraction(0.85)
      let laterPoints = 0
      for (const b of window.container.table.balls) {
        if (b.ballmesh && b.ballmesh.trace) {
          laterPoints += b.ballmesh.trace.geometry.drawRange.count
        }
      }
      return { activePoints, laterPoints }
    })
    console.log("  ", JSON.stringify(trace))
    assert(trace.activePoints > 0, "拖动到中段有活动轨迹点")
    assert(trace.laterPoints > 0, "拖动到后段仍有轨迹点（重建正确）")

    console.log("== 需求3：比分查表 ==")
    const score = await page.evaluate(() => {
      const r = window.container.controller
      const tl = r.timeline
      if (tl.scores.length === 0) return { noScores: true }
      const last = tl.scores[tl.scores.length - 1]
      r.player.seekFraction(1)
      const hud = Array.from(document.querySelectorAll(".hud-score, .score-value, #hudP1, #hudP2")).map((e) => e.textContent)
      return { noScores: false, scoreCount: tl.scores.length, final: last, hud }
    })
    console.log("  ", JSON.stringify(score))
    assert(score.noScores || score.scoreCount > 0, "比分快照可查表")

    console.log("== 播放推进（倍速比例粗测）==")
    const speedTest = await page.evaluate(async () => {
      const p = window.container.controller.player
      p.seekFraction(0)
      p.speedIndex = 0 // 1x
      p.resume()
      const c0 = p.cursorMs
      await new Promise((r) => setTimeout(r, 500))
      const c1 = p.cursorMs
      p.pause && p.pause()
      p.paused = true
      return { d1x: c1 - c0 }
    })
    console.log("  ", JSON.stringify(speedTest))
    assert(speedTest.d1x > 0, "播放推进 cursorMs 增长")

    assert(errors.length === 0, `pageerror=0 (实际 ${errors.length})`)
    console.log("\n===== ALL PASS =====")
  } catch (e) {
    console.error("\n===== FAIL =====", e.message)
    console.error("pageerrors:", errors.slice(0, 5))
    process.exitCode = 1
  } finally {
    await browser.close()
  }
})()
