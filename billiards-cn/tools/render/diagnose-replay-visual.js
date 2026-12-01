process.stdout.write("BOOT\n")
/**
 * 回放视觉诊断：用真实对局数据 + 真实 HUD 文本 + 截图，实证比分同步与轨迹问题。
 * 不做内部状态"自我安慰式"断言，只读用户真正看得见的东西。
 */
const puppeteer = require("puppeteer-core")
const fs = require("fs")
const BASE = process.env.BASE || "http://127.0.0.1:8160"
const CHROME = "/usr/bin/chromium"
const SHOTDIR = "/tmp/replay-diag"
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
  console.log("[launch] starting with minimal args")
  const b = await puppeteer.launch({
    executablePath: CHROME, headless: "new", protocolTimeout: 60000,
    args: ["--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--ozone-platform=headless", "--use-gl=angle", "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader", "--in-process-gpu", "--disable-gpu-sandbox",
      "--window-size=393,851", "--user-data-dir=/tmp/chrome-diag-" + Date.now()],
    env: { ...process.env, DISPLAY: "" },
  })
  console.log("[launch] ok")
  return b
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
  const powers = [0.75, 0.6, 0.7, 0.55, 0.65, 0.72]
  for (let k = 0; k < powers.length; k++) {
    console.log("    shot", k, "of", powers.length)
    const ready = await waitFor(page, () => {
      const c = window.container; const ctrl = c && c.controller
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
    await sleep(600)
  }
  return await page.evaluate(() => window.container.recorder.getWholeGameCompressed())
}
async function seedAndOpen(page, compressed) {
  const id = "diag_" + Date.now()
  await page.evaluate((id, compressed) => {
    try { sessionStorage.setItem("bcr:" + id, compressed) } catch (e) {}
    globalThis.location.href = `play.html?replayId=${encodeURIComponent(id)}&ruletype=nineball`
  }, id, compressed).catch(() => {})
  await waitFor(page, () => !!document.querySelector("#viewP1 canvas")?.width, 90000, "replay canvas")
  await waitFor(page, () => window.container?.controller?.name === "Replay", 60000, "replay controller")
  await sleep(1200)
}
const hudRead = () => ({
  p1: document.getElementById("p1Score")?.textContent,
  p2: document.getElementById("p2Score")?.textContent,
});

(async () => {
  console.log("[main] enter")
  fs.mkdirSync(SHOTDIR, { recursive: true })
  const browser = await launch()
  const page = await browser.newPage()
  page.on("pageerror", (e) => { errors.push(String(e)); console.log("  [pageerror]", String(e).slice(0, 160)) })
  try {
    console.log("== 造局 ==")
    const compressed = await buildGame(page)
    console.log("  回放数据", compressed.length, "字节")
    console.log("== 进入回放 ==")
    await seedAndOpen(page, compressed)

    // ---- 提取时间轴结构：每杆进球帧 + 比分快照帧 ----
    const struct = await page.evaluate(() => {
      const r = window.container.controller
      const tl = r.timeline
      const shots = tl.shots.map((s, i) => ({
        i, start: s.startFrame, frames: s.frameCount,
        pots: s.potFrames.map((p) => p.globalFrame),
        owner: s.owner, scoreAfter: s.scoreAfter ? { ...s.scoreAfter } : null,
      }))
      const scores = tl.scores.map((s) => ({ start: s.startFrame, p1: s.p1, p2: s.p2, b: s.b }))
      return { totalFrames: tl.totalFrames, shots, scores }
    })
    console.log("== 时间轴结构 ==")
    console.log("  总帧:", struct.totalFrames, "| 杆数:", struct.shots.length, "| 比分快照数:", struct.scores.length)
    console.log("  比分快照帧:", struct.scores.map((s) => s.start).join(","))

    // ---- 核心实证 1：进球帧处 scoreAt 是否已反映"该杆结束后的比分" ----
    // 直接比较：进球帧 f 的 scoreAt vs 杆末帧的 scoreAt。若相等 → 比分在进球
    // 当刻就同步了；若进球帧仍是旧比分 → 存在延迟。
    console.log("== 实证1：进球帧比分同步性 ==")
    const scoreSync = await page.evaluate(() => {
      const tl = window.container.controller.timeline
      const rows = []
      tl.shots.forEach((s, i) => {
        if (!s.potFrames.length) return
        const lastPot = Math.max(...s.potFrames.map((p) => p.globalFrame))
        const rodEnd = s.startFrame + s.frameCount - 1
        const atPot = tl.scoreAt(lastPot)
        const atRodEnd = tl.scoreAt(rodEnd)
        const key = (x) => x ? `${x.p1}:${x.p2}` : "null"
        rows.push({
          shot: i, lastPot, rodEnd,
          atPot: key(atPot), atRodEnd: key(atRodEnd),
          synced: key(atPot) === key(atRodEnd),
        })
      })
      return rows
    })
    if (scoreSync.length === 0) {
      console.log("  ⚠ 本局没有进球")
    } else {
      let syncedCount = 0
      for (const r of scoreSync) {
        if (r.synced) syncedCount++
        console.log(`  杆${r.shot} 最后进球@${r.lastPot} vs 杆末@${r.rodEnd}: 进球帧比分 ${r.atPot} / 杆末比分 ${r.atRodEnd} ${r.synced ? "✓同步" : "✗延迟"}`)
      }
      console.log(`  → ${syncedCount}/${scoreSync.length} 杆在进球当刻比分已同步`)
    }

    // ---- 核心实证 2：拖到"进球帧+1"，读真实 HUD 文本，对比杆末应有比分 ----
    console.log("== 实证2：拖到进球帧后，真实 HUD 文本 vs 应有比分 ==")
    const scoreSync2 = await page.evaluate(() => {
      const tl = window.container.controller.timeline
      const rows = []
      tl.shots.forEach((s, i) => {
        if (!s.potFrames.length) return
        const lastPot = Math.max(...s.potFrames.map((p) => p.globalFrame))
        const rodEnd = s.startFrame + s.frameCount - 1
        const atRodEnd = tl.scoreAt(rodEnd)
        rows.push({ shot: i, frame: Math.min(tl.totalFrames-1, lastPot+1),
          expect: atRodEnd ? `${atRodEnd.p1}:${atRodEnd.p2}` : "null" })
      })
      return rows.slice(0, 5)
    })
    for (const t of scoreSync2) {
      const frac = t.frame / struct.totalFrames
      await page.evaluate((f) => window.container.controller.player.seekFraction(f), frac)
      await sleep(220)
      const hud = await page.evaluate(hudRead)
      const ok = `${hud.p1}:${hud.p2}` === t.expect
      console.log(`  杆${t.shot} 拖到进球后帧${t.frame}(${(frac*100).toFixed(0)}%): HUD ${hud.p1}:${hud.p2} / 应有 ${t.expect} ${ok ? "✓" : "✗不同步"}`)
      await page.screenshot({ path: `${SHOTDIR}/shot${t.shot}.png` })
    }

    // ---- 核心实证 3：轨迹点数 + 轨迹端点是否贴合球位 ----
    console.log("== 实证3：轨迹端点 vs 球位 一致性 ==")
    const traceCheck = await page.evaluate(() => {
      const r = window.container.controller
      const tl = r.timeline
      const p = r.player
      const out = []
      for (const frac of [0.15, 0.45, 0.75]) {
        p.seekFraction(frac)
        const frame = tl.msToFrame(p.cursorMs)
        const loc = tl.locate(frame)
        let worst = 0
        if (loc) {
          const n = tl.ballCount
          const lastLocal = Math.min(loc.localFrame, loc.shot.frameCount - 1)
          for (let b = 0; b < n; b++) {
            const trace = window.container.table.balls[b]?.ballmesh?.trace
            if (!trace) continue
            const cnt = trace.geometry.drawRange.count
            if (cnt < 2) continue
            // 轨迹最后一个点的世界坐标
            const arr = trace.geometry.attributes.position.array
            const li = (cnt - 1) * 3
            const tx = arr[li], ty = arr[li+1], tz = arr[li+2]
            // 该球当前帧实际球位
            const base = (lastLocal * n + b) * 3
            const bx = loc.shot.pos[base], by = loc.shot.pos[base+1], bz = loc.shot.pos[base+2]
            const d = Math.hypot(tx-bx, ty-by, tz-bz)
            worst = Math.max(worst, d)
          }
        }
        out.push({ frac, frame, worstEndpointDist: worst })
      }
      return out
    })
    traceCheck.forEach((t) => console.log(`  ${(t.frac*100).toFixed(0)}% 帧${t.frame}: 轨迹终点与球位最大偏差 ${t.worstEndpointDist.toFixed(3)} ${t.worstEndpointDist > 0.2 ? "← 轨迹与球位不符!" : "OK"}`))

    // 截图：中段全景
    await page.evaluate(() => window.container.controller.player.seekFraction(0.5))
    await sleep(250)
    await page.screenshot({ path: `${SHOTDIR}/mid_full.png` })

    console.log("\n== 结论数据已存", SHOTDIR, "==")
    console.log("pageerrors:", errors.length)
  } catch (e) {
    console.error("FAIL:", e.message)
    console.error("pageerrors:", errors.slice(0, 5))
    process.exitCode = 1
  } finally {
    await browser.close()
  }
})()
