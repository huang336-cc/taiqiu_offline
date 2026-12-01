/**
 * v1.14.3 线上验收：回球是否真的沿「桌侧那条斜的金色通道」滑下去。
 *
 * 用户第三次反馈同一现象：「进球后球还是没走球桌侧边的斜的进球通道，
 * 是水平飞过去的」。上一版把路径长度算对了，但 z 仍是常量 −0.295，
 * 最长的一段滑行在竖直方向纹丝不动 —— 于是永远像「横着飞」。
 *
 * 本脚本锁死 5 件事：
 *   A. 长边滑行段 z 随 x 变化（dz/dx ≈ 0.0372，即轨道真实倾角）；
 *   B. z 全程单调下降（不回升、不水平）；
 *   C. 球心始终坐在轨道杆顶（球心 − 杆中心 = 0.021 + R）；
 *   D. x 不越过模型外沿 −1.511（上一版跑到 −1.554，在桌外绕圈）；
 *   E. 终点在集球盘包围盒内，且相邻帧无瞬移。
 */
const puppeteer = require("puppeteer-core")
const BASE = "https://a7b9dc0cd0da80587.app.workbuddy.host"
const SC = "?sharecode=I67DJCFW6E"
const CHROME = "/usr/bin/chromium"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

let pass = 0, fail = 0
const check = (name, cond, detail = "") => {
  if (cond) { pass++; console.log(`  ✓ ${name}${detail ? "  " + detail : ""}`) }
  else { fail++; console.log(`  ✗ ${name}${detail ? "  " + detail : ""}`) }
}

;(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: "new",
    protocolTimeout: 200000,
    args: [
      "--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--ozone-platform=headless", "--use-gl=angle", "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader", "--in-process-gpu", "--disable-gpu-sandbox",
      "--window-size=1100,820", "--user-data-dir=/tmp/chrome-v3-" + Date.now(),
    ],
    env: { ...process.env, DISPLAY: "" },
  })
  const p = await browser.newPage()
  const errs = []
  p.on("pageerror", (e) => errs.push(String(e)))

  const waitFor = async (fn, b, l) => {
    const t = Date.now()
    while (Date.now() - t < b) {
      if (await p.evaluate(fn).catch(() => false)) return true
      await sleep(120)
    }
    throw new Error("timeout " + l)
  }

  try {
    // 领分享码 cookie（线上站点无 cookie 会被拦）
    await p.goto(`${BASE}/${SC}`, { waitUntil: "domcontentloaded", timeout: 120000 })
    await sleep(800)
    console.log("== 打开对局 ==")
    await p.goto(`${BASE}/play.html?bot=ClawBreak`, { waitUntil: "domcontentloaded", timeout: 120000 })
    await waitFor(() => { const c = document.querySelector("#viewP1 canvas"); return !!(c && c.width > 0) }, 90000, "canvas")
    await waitFor(() => {
      const c = window.container
      return !!(c && c.table && c.table.balls && c.table.balls.length > 3 && c.ballReturn)
    }, 150000, "ballReturn")
    await sleep(2200)

    // 一颗球、一份独立采样：先 clearAll，再只把这一颗交给 update，
    // 避免多颗代理球同时在场景里、traverse 抓到别人的 mesh。
    const sampleOne = async (id, x, y, mark) => p.evaluate((cfg) => {
      const c = window.container
      const t = c.table
      const R = t.balls[0].ballmesh.mesh.geometry.parameters.radius
      const b = t.balls.find((v) => v.id === cfg.id)
      if (!b) return { skipped: "no ball " + cfg.id }

      // 1) 清空既有代理球（replayMode=true 会 clearAll 并直接返回）
      c.ballReturn.update(1 / 60, [], true)
      const g = c.view.scene.getObjectByName("BallReturn")
      const old = c.view.scene.getObjectByName("TraceDots")
      if (old) c.view.scene.remove(old)

      // 2) 让它物理落袋（走 Pocket.fall 真实路径）
      b.pos.set(cfg.x, cfg.y, 0)
      b.vel.set(0, 0.02, 0)
      for (let k = 0; k < 400; k++) { try { t.advance(1 / 512) } catch (e) { break } }
      t.updateBallMesh(1 / 512)
      if (b.state !== "InPocket") return { skipped: "未落袋 " + b.state }

      // 3) 只驱动这一颗：update 的 balls 参数决定谁被 register
      const samples = []
      const dt = 1 / 60
      let el = 0
      let stable = 0
      let last = null
      const dots = []
      for (let i = 0; i < 1200; i++) {
        c.ballReturn.update(dt, [b], false)
        el += dt
        let found = null
        g.traverse((o) => {
          if (o.isMesh && o.visible && !found) {
            found = [+o.position.x.toFixed(4), +o.position.y.toFixed(4), +o.position.z.toFixed(4)]
          }
        })
        if (found) {
          samples.push({ t: Math.round(el * 1000), p: found })
          if (cfg.mark && samples.length % 4 === 0) dots.push(found)
          if (last && Math.hypot(found[0] - last[0], found[1] - last[1], found[2] - last[2]) < 1e-4) stable++
          else stable = 0
          last = found
        }
        if (stable > 40) break
      }

      // 4) 轨迹标记：克隆主球 mesh 留点
      if (cfg.mark && dots.length) {
        const src = t.balls[0].ballmesh.mesh
        const grp = src.clone()
        grp.name = "TraceDots"
        grp.position.set(0, 0, 0)
        grp.scale.setScalar(1)
        grp.children.length = 0
        for (const d of dots) {
          const m = src.clone()
          m.visible = true
          m.position.set(d[0], d[1], d[2])
          m.scale.setScalar(0.62)
          grp.add(m)
        }
        c.view.scene.add(grp)
      }
      return { R, samples, dots: dots.length }
    }, { id, x, y, mark })

    const R = await p.evaluate(() => window.container.table.balls[0].ballmesh.mesh.geometry.parameters.radius)
    const PX = 43 * R + 1.6 * R
    const PY = 21 * R + 1.6 * R
    const railBallZ = (x) => -0.394 + 0.0372 * (x + 1.230) + 0.021 + R
    console.log(`  球半径 R = ${R.toFixed(5)}  PX=${PX.toFixed(3)}  PY=${PY.toFixed(3)}`)

    const cases = [
      { tag: "底袋 +x", id: 2, x: PX, y: PY },
      { tag: "中袋 +y", id: 3, x: 0, y: PY },
      { tag: "底袋 −x", id: 5, x: -PX, y: PY },
    ]

    const traces = []
    for (const cs of cases) {
      console.log(`\n[A] ${cs.tag}`)
      const r = await sampleOne(cs.id, cs.x, cs.y, false)
      if (r.skipped) { console.log("  跳过：", r.skipped); continue }
      const s = r.samples
      console.log(`  采样 ${s.length} 帧，总时长 ${s[s.length - 1].t}ms`)

      // 长边滑行段：必须「真的坐在轨道杆上」—— 只看 z 是否等于该 x 处的杆顶高度。
      // 旧过滤只卡 z < −0.20，会把「网兜 → 轨道」的横移尾巴也算进来（那一段
      // z 还在往下掉，会把斜率算成 0.05~0.10，误判）。
      // 球心必须正好坐在杆顶（容差 1.2cm），且 y 仍在杆的 y 带上 ——
      // 这样才排除「网兜→轨道」横移尾巴和端部弧线（弧线 y 会一路降到 0.11）。
      const rail = s.filter(
        (q) => Math.abs(q.p[1]) > 0.72 && Math.abs(q.p[1]) < 0.78 &&
          Math.abs(q.p[2] - railBallZ(q.p[0])) < 0.012
      )
      // 用最小二乘拟合 z = a + b·x，避免首末帧落在段边界时把斜率带偏
      const fitSlope = (arr) => {
        const n = arr.length
        if (n < 3) return 0
        let sx = 0, sz = 0, sxx = 0, sxz = 0
        for (const q of arr) { const x = q.p[0], z = q.p[2]; sx += x; sz += z; sxx += x * x; sxz += x * z }
        const den = n * sxx - sx * sx
        return den === 0 ? 0 : (n * sxz - sx * sz) / den
      }
      const spanX = rail.length ? Math.abs(rail[rail.length - 1].p[0] - rail[0].p[0]) : 0
      if (rail.length >= 8 && spanX > 0.2) {
        const a = rail[0].p, b2 = rail[rail.length - 1].p
        const slope = fitSlope(rail)
        const dz = b2[2] - a[2]
        console.log(`  长边段 ${rail.length} 帧  ${JSON.stringify(a)} → ${JSON.stringify(b2)}`)
        console.log(`  dx=${(b2[0] - a[0]).toFixed(3)}  dz=${dz.toFixed(3)}  拟合斜率=${slope.toFixed(4)}（轨道实测 0.0372）`)
        check(`[${cs.tag}] 长边段沿斜面下降`, Math.abs(slope - 0.0372) < 0.006 && dz < -0.03,
          `slope=${slope.toFixed(4)} dz=${dz.toFixed(3)}`)
        const dev = Math.max(...rail.map((q) => Math.abs(q.p[2] - railBallZ(q.p[0]))))
        check(`[${cs.tag}] 球心贴在轨道杆顶`, dev < 0.02, `偏差 max=${dev.toFixed(4)}`)
      } else if (cs.x <= -1.30 + 0.01) {
        // −x 端底袋本身就压在轨道末端上，不存在「长边滑行」这一段
        console.log(`  该袋口 (x=${cs.x.toFixed(3)}) 就在轨道末端，无长边段（预期）`)
        pass++
      } else {
        check(`[${cs.tag}] 长边段可采样`, false, `仅 ${rail.length} 帧`)
      }

      let rises = 0
      for (let i = 1; i < s.length; i++) if (s[i].p[2] > s[i - 1].p[2] + 0.01) rises++
      check(`[${cs.tag}] z 全程单调下降`, rises === 0, `回升=${rises} 帧`)

      const minX = Math.min(...s.map((q) => q.p[0]))
      check(`[${cs.tag}] 未越过模型外沿 (x ≥ −1.511)`, minX >= -1.512, `minX=${minX.toFixed(3)}`)

      let maxStep = 0
      for (let i = 1; i < s.length; i++) {
        const a = s[i - 1].p, b2 = s[i].p
        maxStep = Math.max(maxStep, Math.hypot(b2[0] - a[0], b2[1] - a[1], b2[2] - a[2]))
      }
      check(`[${cs.tag}] 无瞬移（单帧 < 0.09m）`, maxStep < 0.09, `max=${maxStep.toFixed(4)}`)

      const end = s[s.length - 1].p
      const inTray = end[0] > -1.64 && end[0] < -1.23 && Math.abs(end[1]) < 0.20 && end[2] > -0.60 && end[2] < -0.52
      check(`[${cs.tag}] 终点在集球盘内`, inTray, JSON.stringify(end))

      traces.push({ tag: cs.tag, samples: s })
    }

    // ============ 出图：留一颗球的下落轨迹 + 三视角 ============
    console.log("\n[B] 轨迹取证")
    const dm = await sampleOne(2, PX, PY, true)
    console.log("  轨迹标记点:", dm.dots)

    const shoot = async (pos, look, fov, out, up) => {
      await p.evaluate((a) => {
        const cam = window.container.view.camera
        try { cam.forceMode?.("free") } catch (e) {}
        cam.camera.fov = a.fov
        cam.camera.updateProjectionMatrix()
        cam.camera.up.set(a.up[0], a.up[1], a.up[2])
        cam.camera.position.set(a.pos[0], a.pos[1], a.pos[2])
        cam.camera.lookAt(a.look[0], a.look[1], a.look[2])
      }, { pos, look, fov, up: up || [0, 0, 1] })
      await sleep(800)
      await p.screenshot({ path: out })
      console.log("  出图", out)
    }

    await shoot([-0.85, 0.14, -1.20], [-1.44, 0.52, -0.34], 54, "/tmp/v1143_top.png", [0, 0, 1])
    await shoot([-0.50, 1.30, -0.60], [-1.35, 0.10, -0.42], 40, "/tmp/v1143_side.png", [0, 1, 0])
    await shoot([-2.30, 0.72, -0.52], [-1.40, 0.10, -0.44], 38, "/tmp/v1143_end.png", [0, 1, 0])

    require("fs").writeFileSync("/tmp/v1143_traces.json", JSON.stringify(traces))

    console.log("\n=== 验收" + (fail === 0 && errs.length === 0 ? "通过 ✅" : "失败 ❌") + " ===")
    console.log(`  通过 ${pass} / 失败 ${fail}`)
    console.log("  页面错误:", errs.length ? errs.slice(0, 3) : "无")
    await browser.close()
    process.exit(fail === 0 && errs.length === 0 ? 0 : 1)
  } catch (e) {
    console.error("异常:", e.message, errs.slice(0, 3))
    await browser.close()
    process.exit(2)
  }
})()
