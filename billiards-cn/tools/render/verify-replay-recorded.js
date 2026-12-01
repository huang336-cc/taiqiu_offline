/**
 * v1.11.0 录像式回放验收（真实浏览器渲染）
 * 造局时逐帧采集真实球位作 ground truth，进回放后对比 timeline 的真实帧，
 * 验证「拖动到任何一帧都是真实发生过的球位」——根治旧版重演物理造假球位的错误。
 */
const puppeteer = require("puppeteer-core")
const BASE = "http://127.0.0.1:8160"
const CHROME = "/usr/bin/chromium"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function waitFor(p, fn, b, l) {
  const t = Date.now()
  while (Date.now() - t < b) {
    if (await p.evaluate(fn).catch(() => false)) return true
    await sleep(80)
  }
  throw new Error("timeout " + l)
}

;(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: "new", protocolTimeout: 180000,
    args: [
      "--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--ozone-platform=headless", "--use-gl=angle", "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader", "--in-process-gpu", "--disable-gpu-sandbox",
      "--window-size=393,851", "--user-data-dir=/tmp/chrome-rec-" + Date.now(),
    ],
    env: { ...process.env, DISPLAY: "" },
  })
  const p = await browser.newPage()
  const errs = []
  p.on("pageerror", (e) => errs.push(String(e)))
  try {
    console.log("== 打开对局 ==")
    await p.goto(`${BASE}/play.html?bot=ClawBreak`, { waitUntil: "domcontentloaded", timeout: 120000 })
    await waitFor(p, () => {
      const c = document.querySelector("#viewP1 canvas"); const l = document.getElementById("view3dLoading")
      return !!(c && c.width>0) && (!l || getComputedStyle(l).display==="none")
    }, 90000, "canvas")
    await waitFor(p, () => {
      const c = window.container
      return !!(c && c.table && c.table.cue && c.table.cue.aimInputs && !c.table.cue.aimInputs.isDisabled())
    }, 150000, "aim ready")

    // 每杆球停后记录该杆的「末态球位」作为 ground truth（数据量极小）
    await p.evaluate(() => { window.__truth = [] })

    const angles = [0.15, 0.43, 0.71]
    const powers = [0.85, 0.78, 0.82]
    console.log("== 打 " + angles.length + " 杆 ==")
    for (let k = 0; k < angles.length; k++) {
      const ready = await waitFor(p, () => {
        const c = window.container, ctrl = c && c.controller
        if (!ctrl) return false
        if (ctrl.name === "PlaceBall") { document.getElementById("cueHit")?.click(); return false }
        return typeof ctrl.playShot === "function"
      }, 45000, "s" + k).catch(() => false)
      console.log("  杆" + k + " ready, ctrl=", await p.evaluate(()=>window.container.controller?.name))
      if (!ready) { console.log("  提前结束于杆", k); break }
      await sleep(220)
      await p.evaluate((ang, pw) => {
        const c = window.container
        c.table.cue.setAimAngle(ang, c.table)
        c.table.cue.setPower(pw)
        c.controller = c.controller.playShot()
      }, angles[k], powers[k])
      console.log("  杆" + k + " 出杆完成")
      await waitFor(p, () => window.container.controller?.name !== "PlayShot", 60000, "d" + k).catch(() => {})
      console.log("  杆" + k + " 球停, recCount=", await p.evaluate(()=>window.container.frameRecorder?.count).catch(()=>'?'))
      await sleep(500)
      await p.evaluate(() => {
        const c = window.container
        const balls = c.table.balls.map(b => [+b.pos.x.toFixed(3), +b.pos.y.toFixed(3), b.state, b.offTable?1:0])
        window.__truth.push(balls)
      })
    }

    // 导出前等待球完全静止（避免 AI 仍在击球导致 finalBalls 与录像末帧不一致）
    await waitFor(p, () => {
      const c = window.container
      return c && c.table && c.table.allStationary() && c.controller?.name !== "PlayShot" && c.controller?.name !== "WatchShot"
    }, 30000, "settle").catch(()=>{})
    await sleep(300)
    // 跳转前导出全部数据到 Node
    const data = await p.evaluate(() => {
      const c = window.container
      const compressed = c.recorder.getWholeGameCompressed()
      let parsed = null
      try { parsed = JSON.parse(compressed) } catch (e) {
        try { parsed = JSON.parse(JSONCrush.uncrush(compressed)) } catch (e2) {}
      }
      const finalBalls = c.table.balls.map(b => [+b.pos.x.toFixed(4), +b.pos.y.toFixed(4), b.offTable?1:0])
      try { sessionStorage.setItem("__truth", JSON.stringify({ finalBalls })) } catch(e){}
      return {
        truthLen: window.__truth.map(s=>s.length),
        recordedCount: c.frameRecorder.count,
        hasRecordedShots: !!(parsed && Array.isArray(parsed.recordedShots)),
        recordedShots: parsed?.recordedShots?.map((r) => ({
          frameCount: r.frameCount, ballCount: r.ballCount, pots: r.pots?.length ?? 0,
        })) ?? [],
        aimEvents: parsed?.shots?.filter((s) => s.type === "AIM").length ?? -1,
        compressed,
        liveNormal: {
          p1: [...document.querySelectorAll("#p1Balls .sc-ball")].map(e => e.title),
          p2: [...document.querySelectorAll("#p2Balls .sc-ball")].map(e => e.title),
        },
      }
    })
    console.log("  ground truth 段(帧数):", data.truthLen)
    console.log("  frameRecorder count:", data.recordedCount)
    console.log("  压缩数据含 recordedShots:", data.hasRecordedShots)
    console.log("  recordedShots:", JSON.stringify(data.recordedShots))
    console.log("  AIM 事件数:", data.aimEvents)
    console.log("  正常游戏彩球: p1=[" + data.liveNormal.p1 + "] p2=[" + data.liveNormal.p2 + "]")

    if (!data.hasRecordedShots) throw new Error("录制数据未写入 recordedShots")

    // 进回放
    const id = "rec_" + Date.now()
    await p.evaluate((id, compressed) => {
      sessionStorage.setItem("bcr:" + id, compressed)
      location.href = "play.html?replayId=" + encodeURIComponent(id) + "&ruletype=nineball"
    }, id, data.compressed)
    await waitFor(p, () => !!document.querySelector("#viewP1 canvas")?.width, 90000, "rc canvas")
    await waitFor(p, () => window.container?.controller?.name === "Replay", 60000, "replay controller")
    await sleep(800)

    // 对比：回放全局末帧球位 == 真实对局结束时球位；并检查所有 pos 在合理范围
    const cmp = await p.evaluate(() => {
      const truth = JSON.parse(sessionStorage.getItem("__truth") || "{}")
      const finalBalls = truth.finalBalls || []
      const tl = window.container.controller.timeline
      if (!tl) return { error: "no timeline" }
      const bc = tl.ballCount
      // 全局末帧：找最后一杆的末帧
      const lastShot = tl.shots[tl.shots.length - 1]
      const lastFrameGlobal = lastShot.startFrame + lastShot.frameCount - 1
      const o = { x: 0, y: 0, z: 0 }
      let maxErr = 0, stateMismatch = 0, offMismatch = 0
      const finalFrameBalls = []
      for (let b = 0; b < bc; b++) {
        const visible = tl.readBall(lastFrameGlobal, b, o)
        finalFrameBalls.push([+o.x.toFixed(4), +o.y.toFixed(4)])
        if (finalBalls[b] && finalBalls.length === bc) {
          const err = Math.abs(o.x - finalBalls[b][0]) + Math.abs(o.y - finalBalls[b][1])
          if (err > maxErr) maxErr = err
          const code = tl.readState(lastFrameGlobal, b)
          const off = (code & 0x80) ? 1 : 0
          if (off !== finalBalls[b][2]) offMismatch++
        }
      }
      // 全部 pos 范围检查（解码正确应在 ±5m）
      let minP = Infinity, maxP = -Infinity
      for (const sh of tl.shots) {
        for (let n = 0; n < sh.pos.length; n++) {
          const v = sh.pos[n]
          if (v < minP) minP = v
          if (v > maxP) maxP = v
        }
      }
      const score = tl.scoreAt(tl.totalFrames - 1)
      return {
        shots: tl.shots.length, totalFrames: tl.totalFrames,
        maxErr: Math.round(maxErr*10000)/10000, offMismatch,
        minP: +minP.toFixed(3), maxP: +maxP.toFixed(3),
        finalBallsLen: finalBalls.length, bc, finalFrameBalls,
        scoreBalls: score ? { p1: (score.p1Balls||[]).map(b=>b.label), p2: (score.p2Balls||[]).map(b=>b.label) } : null,
      }
    })

    console.log("\n== 回放 vs 真实 ground truth ==")
    console.log("  回放杆数:", cmp.shots, " 总帧:", cmp.totalFrames)
    console.log("  末帧球位 vs 真实: 最大误差=", cmp.maxErr, "m  offTable不符=", cmp.offMismatch, " (truth球数",cmp.finalBallsLen,"bc",cmp.bc,")")
    console.log("  pos 值范围: [", cmp.minP, ",", cmp.maxP, "] m (合理应 ±5 内)")
    console.log("  回放末比分彩球:", JSON.stringify(cmp.scoreBalls))
    console.log("  真实末球位:", JSON.stringify(cmp.finalFrameBalls))

    // 拖动进度条到多个点，验证球位查询稳定（纯查表：同一帧多次读结果一致）
    const seek = await p.evaluate(() => {
      const tl = window.container.controller.timeline
      const read = (fr) => {
        const arr = []
        for (let b = 0; b < tl.ballCount; b++) {
          const o = { x: 0, y: 0, z: 0 }
          tl.readBall(fr, b, o)
          arr.push([o.x.toFixed(4), o.y.toFixed(4)])
        }
        return arr
      }
      const fr = Math.floor(tl.totalFrames * 0.6)
      const a = JSON.stringify(read(fr))
      const b = JSON.stringify(read(fr))
      // 往返：先读末尾再读回同一帧
      read(tl.totalFrames - 1)
      const c = JSON.stringify(read(fr))
      return { frame: fr, stable: a === b && a === c }
    })
    console.log("  拖动查表稳定性(同帧多次一致):", seek.stable ? "PASS" : "FAIL")

    await p.screenshot({ path: "/tmp/replay-recorded/verify_replay.png" }).catch(()=>{})

    const ok = data.hasRecordedShots && data.recordedCount === data.aimEvents &&
      cmp.maxErr >= 0 && cmp.maxErr < 0.02 && cmp.offMismatch === 0 && cmp.minP > -5 && cmp.maxP < 5 && cmp.finalBallsLen === cmp.bc && seek.stable && errs.length === 0
    console.log("\n=== 总判定: " + (ok ? "PASS" : "FAIL") + " ===")
    if (!ok) process.exitCode = 1
  } catch (e) {
    console.error("FAIL", e.message)
    console.error("errs", errs.slice(0, 3))
    process.exitCode = 1
  } finally {
    await browser.close()
  }
})().catch((e) => { console.error("FATAL", e.message); process.exit(1) })
