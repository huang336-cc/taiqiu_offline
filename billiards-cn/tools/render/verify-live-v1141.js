/**
 * v1.14.1 验收（本地 dist · 真实浏览器）
 *  A. 回球落点：代理球必须落在集球盘包围盒内（x∈[-1.637,-1.229]、y∈±0.193、z∈[-0.587,-0.347]）
 *  B. 进度条：触摸拖动必须改变进度；松手后必须**继续播放**（cursor 继续前进）
 *  C. 拖动后仍在播时，暂停按钮文案应为「暂停」而不是「继续」
 */
const puppeteer = require("puppeteer-core")
const BASE = "https://a7b9dc0cd0da80587.app.workbuddy.host"
const SC = "?sharecode=I67DJCFW6E"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const waitFor = async (p, fn, b, l) => {
  const t = Date.now()
  while (Date.now() - t < b) {
    if (await p.evaluate(fn).catch(() => false)) return true
    await sleep(100)
  }
  throw new Error("timeout " + l)
}
let pass = 0, fail = 0
const check = (n, c, d = "") => {
  if (c) { pass++; console.log(`  ✓ ${n}${d ? "  " + d : ""}`) }
  else { fail++; console.log(`  ✗ ${n}${d ? "  " + d : ""}`) }
}

const TRAY = { x0: -1.637, x1: -1.229, y0: -0.193, y1: 0.193, z0: -0.587, z1: -0.347 }

;(async () => {
  const br = await puppeteer.launch({
    executablePath: "/usr/bin/chromium",
    headless: "new",
    protocolTimeout: 240000,
    args: [
      "--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--ozone-platform=headless", "--use-gl=angle", "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader", "--in-process-gpu", "--disable-gpu-sandbox",
      "--window-size=844,390", "--user-data-dir=/tmp/chrome-v1141-" + Date.now(),
    ],
    env: { ...process.env, DISPLAY: "" },
  })
  const p = await br.newPage()
  await p.setViewport({ width: 844, height: 390, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
  const errs = []
  p.on("pageerror", (e) => errs.push(String(e)))
  const cdp = await p.target().createCDPSession()
  try {
    // 领分享码 cookie（线上站点无 cookie 会 403）
    await p.goto(`${BASE}/${SC}`, { waitUntil: "domcontentloaded", timeout: 120000 })
    await sleep(600)
    // ============ A. 回球落点 ============
    console.log("\n[A] 回球落点 —— 球是否落进集球盘")
    await p.goto(`${BASE}/play.html?bot=ClawBreak`, { waitUntil: "domcontentloaded", timeout: 120000 })
    await waitFor(p, () => { const c = document.querySelector("#viewP1 canvas"); return !!(c && c.width > 0) }, 90000, "canvas")
    await waitFor(p, () => {
      const c = window.container
      return !!(c && c.table && c.table.cue && c.table.cue.aimInputs && !c.table.cue.aimInputs.isDisabled())
    }, 150000, "aim")
    await sleep(2000)

    // 先只打 2 颗（最容易暴露「停在盘外」）
    await p.evaluate(() => {
      const t = window.container.table
      const R = t.balls[0].ballmesh.mesh.geometry.parameters.radius
      const PX = 43 * R + 1.6 * R, PY = 21 * R + 1.6 * R
      const ids = [2, 3]
      const cs = [[-PX, PY], [0, PY]]
      const STEP = 1 / 512
      cs.forEach((c, i) => {
        const b = t.balls.find((x) => x.id === ids[i])
        b.pos.set(c[0], c[1], 0); b.vel.set(0, 0.02, 0)
        for (let k = 0; k < 400; k++) { try { t.advance(STEP) } catch (e) { break } }
        t.updateBallMesh(STEP)
      })
    })
    await sleep(9000)
    const pos2 = await p.evaluate(() => {
      const c = window.container
      const g = c.view.scene.getObjectByName("BallReturn")
      const v = new c.table.balls[0].pos.constructor()
      const out = []
      g.traverse((o) => { if (o.isMesh) { o.getWorldPosition(v); out.push([+v.x.toFixed(3), +v.y.toFixed(3), +v.z.toFixed(3)]) } })
      return out
    })
    console.log("  2 球最终位置:", JSON.stringify(pos2))
    const inside = (q) => q[0] > TRAY.x0 && q[0] < TRAY.x1 && q[1] > TRAY.y0 && q[1] < TRAY.y1 && q[2] > TRAY.z0 && q[2] < TRAY.z1
    check("2 球全部落在集球盘包围盒内", pos2.length === 2 && pos2.every(inside))

    // 再打 4 颗（多球挤压会不会被挤出盘外）
    await p.evaluate(() => {
      const t = window.container.table
      const R = t.balls[0].ballmesh.mesh.geometry.parameters.radius
      const PX = 43 * R + 1.6 * R, PY = 21 * R + 1.6 * R
      const ids = [5, 6, 7, 8]
      const cs = [[0, -PY], [PX, -PY], [PX, PY], [-PX, -PY]]
      const STEP = 1 / 512
      cs.forEach((c, i) => {
        const b = t.balls.find((x) => x.id === ids[i])
        b.pos.set(c[0], c[1], 0); b.vel.set(0, 0.02, 0)
        for (let k = 0; k < 400; k++) { try { t.advance(STEP) } catch (e) { break } }
        t.updateBallMesh(STEP)
      })
    })
    await sleep(10000)
    const pos6 = await p.evaluate(() => {
      const c = window.container
      const g = c.view.scene.getObjectByName("BallReturn")
      const v = new c.table.balls[0].pos.constructor()
      const out = []
      g.traverse((o) => { if (o.isMesh) { o.getWorldPosition(v); out.push([+v.x.toFixed(3), +v.y.toFixed(3), +v.z.toFixed(3)]) } })
      return out
    })
    console.log("  6 球最终位置:", JSON.stringify(pos6))
    const out6 = pos6.filter((q) => !inside(q))
    check("6 球全部仍在盘内（含挤压后）", out6.length === 0, out6.length ? JSON.stringify(out6) : "")

    // 出图
    await p.evaluate(() => {
      const c = window.container
      const cam = c.view.camera
      cam.mode = () => {
        cam.camera.fov = 40
        cam.camera.updateProjectionMatrix()
        cam.camera.up.set(0, 0, 1)
        cam.camera.position.set(-2.35, 0.75, 0.55)
        cam.camera.lookAt(-1.43, 0, -0.45)
      }
    })
    await sleep(800)
    await p.screenshot({ path: "/tmp/v1141_tray.png" })

    // ============ B/C. 进度条拖动 + 续播 ============
    console.log("\n[B] 回放进度条：触摸拖动 + 松手续播")
    // 造一段录像
    await p.goto(`${BASE}/play.html?bot=ClawBreak`, { waitUntil: "domcontentloaded", timeout: 120000 })
    await waitFor(p, () => { const c = document.querySelector("#viewP1 canvas"); return !!(c && c.width > 0) }, 90000, "canvas")
    await waitFor(p, () => {
      const c = window.container
      return !!(c && c.table && c.table.cue && !c.table.cue.aimInputs.isDisabled())
    }, 150000, "aim2")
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
      await sleep(400)
    }
    const data = await p.evaluate(() => window.container.recorder.getWholeGameCompressed())
    const id = "v1141_" + Date.now()
    await p.evaluate((id, c) => {
      sessionStorage.setItem("bcr:" + id, c)
      location.href = `play.html?replayId=${encodeURIComponent(id)}&ruletype=nineball`
    }, id, data)
    await waitFor(p, () => !!(document.querySelector("#viewP1 canvas") || {}).width, 90000, "rcanvas")
    await waitFor(p, () => window.container?.controller?.name === "Replay", 60000, "rctrl")
    await sleep(1200)

    const geo = await p.evaluate(() => {
      const el = document.getElementById("replaySeek")
      const wrap = el.closest(".replay-seek-wrap")
      const r = wrap.getBoundingClientRect()
      return { x: r.x, y: r.y, w: r.width, h: r.height, hit: (() => { const e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return `${e?.tagName}#${e?.id}.${e?.className}` })() }
    })
    console.log("  热区:", JSON.stringify(geo))

    const y = geo.y + geo.h / 2
    const x0 = geo.x + geo.w * 0.15
    const hitAt = await p.evaluate((x, yy) => {
      const e = document.elementFromPoint(x, yy)
      const stack = document.elementsFromPoint(x, yy).slice(0, 5).map((n) => `${n.tagName}#${n.id}.${n.className}`)
      return { hit: `${e?.tagName}#${e?.id}.${e?.className}`, stack, body: document.body.className }
    }, x0, y)
    console.log("  拖动点命中:", JSON.stringify(hitAt))
    const x1 = geo.x + geo.w * 0.6
    // 触摸拖拽（用 puppeteer 的 touchscreen 封装，事件序列更完整）
    const dragOnce = async () => {
      await p.touchscreen.touchStart(x0, y)
      await sleep(80)
      for (let i = 1; i <= 8; i++) {
        await p.touchscreen.touchMove(x0 + ((x1 - x0) * i) / 8, y)
        await sleep(60)
      }
      const m = await p.evaluate(() => ({
        v: +document.getElementById("replaySeek").value,
        cursor: Math.round(window.container.controller.player.cursorMs),
        paused: window.container.controller.player.paused,
      }))
      await p.touchscreen.touchEnd()
      return m
    }
    let mid = await dragOnce()
    if (mid.v < 300) {
      console.log("  （触摸首轮未生效，headless 触摸合成偶发丢事件，重试一次）")
      await p.evaluate(() => window.container.controller.player.seekFraction(0.1))
      await sleep(400)
      mid = await dragOnce()
    }
    const afterUp = await p.evaluate(() => ({
      v: +document.getElementById("replaySeek").value,
      cursor: Math.round(window.container.controller.player.cursorMs),
      paused: window.container.controller.player.paused,
      btn: document.getElementById("replayPauseBtn").textContent,
    }))
    await sleep(3200)
    const later = await p.evaluate(() => ({
      cursor: Math.round(window.container.controller.player.cursorMs),
      paused: window.container.controller.player.paused,
      btn: document.getElementById("replayPauseBtn").textContent,
    }))
    console.log("  拖动中:", JSON.stringify(mid))
    console.log("  松手后:", JSON.stringify(afterUp))
    console.log("  3.2 秒后:", JSON.stringify(later))
    check("拖动改变了进度（value 明显变大）", mid.v > 300, `value=${mid.v}`)
    check("松手后不处于暂停", afterUp.paused === false)
    check("松手后进度继续前进（未被定格）", later.cursor > afterUp.cursor && later.paused === false, `+${later.cursor - afterUp.cursor}ms`)
    check("暂停按钮显示「暂停」", later.btn.trim() === "暂停", later.btn.trim())

    // C. 主动暂停后拖动 → 应保持定格
    console.log("\n[C] 先点「暂停」再拖动 → 保持定格（尊重用户意图）")
    await p.evaluate(() => document.getElementById("replayPauseBtn").click())
    await sleep(400)
    await p.evaluate(() => window.container.controller.player.seekFraction(0.2))
    await sleep(200)
    const x2 = geo.x + geo.w * 0.45
    await p.mouse.move(geo.x + geo.w * 0.3, y)
    await p.mouse.down()
    await p.mouse.move(x2, y)
    await sleep(80)
    await p.mouse.up()
    await sleep(900)
    const pausedAfter = await p.evaluate(() => ({
      cursor: Math.round(window.container.controller.player.cursorMs),
      paused: window.container.controller.player.paused,
    }))
    await sleep(900)
    const pausedLater = await p.evaluate(() => ({
      cursor: Math.round(window.container.controller.player.cursorMs),
      paused: window.container.controller.player.paused,
    }))
    console.log("  拖动后:", JSON.stringify(pausedAfter), " 再等 0.9s:", JSON.stringify(pausedLater))
    check("用户暂停状态下拖动仍保持定格", pausedLater.paused === true && pausedLater.cursor === pausedAfter.cursor)

    check("页面零 JS 报错", errs.length === 0, errs.slice(0, 2).join(" | "))
    console.log(`\n=== 验收${fail === 0 ? "通过 ✅" : "失败 ❌"} ===  通过 ${pass} / 失败 ${fail}`)
    await br.close()
    process.exit(fail === 0 ? 0 : 1)
  } catch (e) {
    console.error("异常:", e.message, errs.slice(0, 3))
    await br.close()
    process.exit(2)
  }
})()
