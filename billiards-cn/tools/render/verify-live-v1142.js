/**
 * v1.14.2 验收（**线上站点** · 真实浏览器）
 *
 *  A. 回球路径：必须「走满金色轨道 → 端部转弯 → 落盘」，不能半路斜飞
 *     - min x ≤ −1.50（旧版在半路 x≈−1.34 就拐弯，永远到不了端部）
 *     - 长边滑行段 y 稳定在 ±0.715
 *     - 从 y≈0.70 降到 0.20 的耗时 ≥ 0.35s（旧版写死 0.22s，肉眼是「飞」）
 *     - 相邻帧最大位移 < 0.12m（无瞬移跳变）
 *     - 终点落在集球盘包围盒内
 *  B. 回放界面：无「回放」标签；退出按钮固定在右上角；比分卡 / 进度条文字为白色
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
      "--window-size=844,390", "--user-data-dir=/tmp/chrome-v1142-" + Date.now(),
    ],
    env: { ...process.env, DISPLAY: "" },
  })
  const p = await br.newPage()
  await p.setViewport({ width: 844, height: 390, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
  const errs = []
  p.on("pageerror", (e) => errs.push(String(e)))
  try {
    // 领分享码 cookie（线上站点无 cookie 会被拦）
    await p.goto(`${BASE}/${SC}`, { waitUntil: "domcontentloaded", timeout: 120000 })
    await sleep(800)
    await p.goto(`${BASE}/play.html?bot=ClawBreak`, { waitUntil: "domcontentloaded", timeout: 120000 })
    await waitFor(p, () => { const c = document.querySelector("#viewP1 canvas"); return !!(c && c.width > 0) }, 90000, "canvas")
    await waitFor(p, () => {
      const c = window.container
      return !!(c && c.table && c.table.cue && c.table.cue.aimInputs && !c.table.cue.aimInputs.isDisabled())
    }, 150000, "aim")
    await sleep(2200)

    // ============ A. 回球路径 ============
    console.log("\n[A] 回球路径：走满轨道 → 端部转弯 → 落盘")
    // 用固定 dt 手动驱动 ballReturn.update —— headless SwiftShader 帧率约 1fps，
    // 靠 rAF 采样会漏掉整段动画（上一轮只采到 6 帧、全是静止点）。
    const tr = await p.evaluate(() => {
      const c = window.container
      const t = c.table
      const R = t.balls[0].ballmesh.mesh.geometry.parameters.radius
      const PY = 21 * R + 1.6 * R
      // 中袋球（y≈0）最能暴露「横移飞过去」：它要横跨 0.7m 才到长边轨道
      const b = t.balls.find((x) => x.id === 2)
      b.pos.set(0, PY, 0)
      b.vel.set(0, 0.02, 0)
      const STEP = 1 / 512
      for (let k = 0; k < 400; k++) { try { t.advance(STEP) } catch (e) { break } }
      t.updateBallMesh(STEP)

      const g = c.view.scene.getObjectByName("BallReturn")
      const out = []
      const dt = 1 / 60
      let el = 0
      for (let i = 0; i < 900; i++) {
        const act = c.ballReturn.update(dt, t.balls, false)
        el += dt
        let found = null
        g.traverse((o) => {
          if (o.isMesh && o.visible && !found) {
            found = [+o.position.x.toFixed(4), +o.position.y.toFixed(4), +o.position.z.toFixed(4)]
          }
        })
        if (found) out.push({ t: Math.round(el * 1000), p: found })
        if (!act && out.length > 10) break
      }
      return out
    })
    console.log(`  采样 ${tr.length} 帧（固定 dt=1/60）`)
    require("fs").writeFileSync("/tmp/v1142_trace.json", JSON.stringify(tr))

    const pts = tr.map((r) => r.p)
    const minX = Math.min(...pts.map((q) => q[0]))
    const maxStep = (() => {
      let mx = 0
      for (let i = 1; i < pts.length; i++) {
        const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2])
        if (d > mx) mx = d
      }
      return mx
    })()
    // 长边滑行：y≈0.715 且 |x|>0.5
    const railPts = pts.filter((q) => Math.abs(q[1] - 0.715) < 0.03 && Math.abs(q[0]) > 0.5)
    // 转向耗时：y 从 >0.70 第一次跌破 0.70，到跌破 0.20
    const iTop = tr.findIndex((r) => Math.abs(r.p[1]) > 0.70 && r.p[0] < -1.0)
    const iBot = tr.findIndex((r) => iTop >= 0 && Math.abs(r.p[1]) < 0.20)
    const turnMs = iTop >= 0 && iBot > iTop ? tr[iBot].t - tr[iTop].t : -1
    const end = pts[pts.length - 1]

    console.log(`  minX=${minX.toFixed(3)}  maxStep=${maxStep.toFixed(3)}m  长边采样=${railPts.length}  转向耗时=${turnMs}ms`)
    console.log(`  终点=${JSON.stringify(end)}`)

    check("走满轨道（min x ≤ −1.50）", minX <= -1.50, `minX=${minX.toFixed(3)}`)
    check("长边滑行段存在（y≈0.715，≥5 帧）", railPts.length >= 5, `${railPts.length} 帧`)
    check("端部转弯不是瞬移（≥350ms）", turnMs >= 350, `${turnMs}ms`)
    check("无瞬移跳变（相邻帧 < 0.12m）", maxStep < 0.12, `${maxStep.toFixed(3)}m`)
    check("终点落在集球盘内", end[0] > TRAY.x0 && end[0] < TRAY.x1 && end[1] > TRAY.y0 && end[1] < TRAY.y1 && end[2] > TRAY.z0 && end[2] < TRAY.z1, JSON.stringify(end))

    // 轨迹打点取证
    await p.evaluate((trace) => {
      const c = window.container
      const sc = c.view.scene
      const src = c.table.balls[0].ballmesh.mesh
      for (let i = 0; i < trace.length; i += 4) {
        const m = src.clone()
        m.position.set(trace[i].p[0], trace[i].p[1], trace[i].p[2])
        m.scale.setScalar(0.95)
        m.visible = true
        m.name = "traceDot" + i
        sc.add(m)
      }
    }, tr)

    const shoot = async (pos, look, fov, out, up) => {
      await p.evaluate((a) => {
        const cam = window.container.view.camera
        cam.mode = () => {
          cam.camera.fov = a.fov
          cam.camera.updateProjectionMatrix()
          cam.camera.up.set(a.up ? a.up[0] : 0, a.up ? a.up[1] : 0, a.up ? a.up[2] : 1)
          cam.camera.position.set(a.pos[0], a.pos[1], a.pos[2])
          cam.camera.lookAt(a.look[0], a.look[1], a.look[2])
        }
      }, { pos, look, fov, up })
      await sleep(700)
      await p.screenshot({ path: out })
    }
    // 从桌底往上看 x-y 平面：长边直行 → 端部拐弯 一目了然
    await shoot([-1.62, -1.28, -0.92], [-1.30, 0.34, -0.42], 52, "/tmp/v1142_trace_top.png", [0, 0, 1])
    await shoot([-2.45, 0.62, -0.95], [-1.36, 0.12, -0.40], 40, "/tmp/v1142_trace_obl.png")

    // ============ B. 回放界面 ============
    console.log("\n[B] 回放界面：无「回放」标签 / 退出按钮右上角 / 白字")
    const ui = await p.evaluate(() => {
      const bar = document.getElementById("replaySeekBar")
      const exit = document.getElementById("replayExitBtn")
      bar.hidden = false
      exit.hidden = false
      document.body.classList.add("replay-mode")
      const br_ = exit.getBoundingClientRect()
      const cs = getComputedStyle
      const label = document.querySelector(".replay-seek-label")
      const scLabel = document.querySelector(".sc-player-label")
      const scCard = document.getElementById("scoreCard")
      const pauseBtn = document.getElementById("replayPauseBtn")
      return {
        hasLabel: !!label,
        exitRect: { top: Math.round(br_.top), right: Math.round(window.innerWidth - br_.right), w: Math.round(br_.width), h: Math.round(br_.height) },
        exitParent: exit.parentElement?.tagName,
        exitPos: cs(exit).position,
        exitZ: cs(exit).zIndex,
        scoreColor: cs(scLabel).color,
        scoreBg: cs(scCard).backgroundImage.slice(0, 60),
        pauseColor: cs(pauseBtn).color,
        barBg: cs(bar).backgroundColor,
      }
    })
    console.log("  " + JSON.stringify(ui))
    check("「回放」标签已删除", ui.hasLabel === false)
    check("退出按钮挂在 body 顶层（不受 backdrop-filter 困住）", ui.exitParent === "BODY", String(ui.exitParent))
    check("退出按钮 fixed 定位", ui.exitPos === "fixed", ui.exitPos)
    check("退出按钮贴近右上角（top≤24 / right≤24）", ui.exitRect.top <= 24 && ui.exitRect.right <= 24, JSON.stringify(ui.exitRect))
    check("比分卡文字为白色", /rgb\(\s*255,\s*255,\s*255\s*\)/.test(ui.scoreColor), ui.scoreColor)
    check("进度条按钮文字为白色", /rgb\(\s*255,\s*255,\s*255\s*\)/.test(ui.pauseColor), ui.pauseColor)

    await p.screenshot({ path: "/tmp/v1142_replayui.png" })

    // 退出回放：非回放模式下按钮必须彻底不显示（JS 有 setAttribute("hidden")，
    // CSS 另有 body:not(.replay-mode) 兜底 —— 这里只摘掉 hidden 属性、保留类移除，
    // 验证的是「即使 JS 漏了也不会露在右上角」）。
    const afterExit = await p.evaluate(() => {
      const exit = document.getElementById("replayExitBtn")
      exit.removeAttribute("hidden")
      document.body.classList.remove("replay-mode")
      return {
        display: getComputedStyle(exit).display,
        barHidden: document.getElementById("replaySeekBar").hasAttribute("hidden"),
      }
    })
    console.log("  退出后:", JSON.stringify(afterExit))
    check("退出回放后按钮不显示（CSS 兜底）", afterExit.display === "none", JSON.stringify(afterExit))

    console.log("\n=== 验收" + (fail === 0 && errs.length === 0 ? "通过 ✅" : "失败 ❌") + " ===")
    console.log(`  通过 ${pass} / 失败 ${fail}`)
    console.log("  页面错误:", errs.length ? errs.slice(0, 3) : "无")
    await br.close()
    process.exit(fail === 0 && errs.length === 0 ? 0 : 1)
  } catch (e) {
    console.error("异常:", e.message, errs.slice(0, 3))
    await br.close()
    process.exit(2)
  }
})()
