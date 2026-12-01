/**
 * v1.14.0 视觉取证（线上）：把 4 颗球打进袋后，镜头拉到集球轨道端部，
 * 确认「金色轨道接入实体集球盘」且「轨道上不再残留可见的球」。
 */
const puppeteer = require("puppeteer-core")
const HOST = "https://a7b9dc0cd0da80587.app.workbuddy.host"
const SC = "?sharecode=I67DJCFW6E"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const waitFor = async (p, fn, b, l) => {
  const t = Date.now()
  while (Date.now() - t < b) {
    if (await p.evaluate(fn).catch(() => false)) return true
    await sleep(150)
  }
  throw new Error("timeout " + l)
}

;(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/chromium",
    headless: "new",
    protocolTimeout: 240000,
    args: [
      "--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--ozone-platform=headless", "--use-gl=angle", "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader", "--in-process-gpu", "--disable-gpu-sandbox",
      "--window-size=1000,760", "--user-data-dir=/tmp/chrome-shot-" + Date.now(),
    ],
    env: { ...process.env, DISPLAY: "" },
  })
  const p = await browser.newPage()
  try {
    await p.goto(`${HOST}/${SC}`, { waitUntil: "domcontentloaded", timeout: 120000 })
    await sleep(600)
    await p.goto(`${HOST}/play.html?bot=ClawBreak`, { waitUntil: "domcontentloaded", timeout: 150000 })
    await waitFor(p, () => { const c = document.querySelector("#viewP1 canvas"); return !!(c && c.width > 0) }, 120000, "canvas")
    await waitFor(p, () => {
      const c = window.container
      return !!(c && c.table && c.table.cue && c.table.cue.aimInputs && !c.table.cue.aimInputs.isDisabled())
    }, 180000, "aim")
    await sleep(2500)

    // 打进 4 颗球（真实物理链路）
    const potted = await p.evaluate(() => {
      const t = window.container.table
      const R = t.balls[0].ballmesh.mesh.geometry.parameters.radius
      const PX = 43 * R + 1.6 * R
      const PY = 21 * R + 1.6 * R
      const centres = [[-PX, PY], [0, PY], [-PX, -PY], [0, -PY]]
      const ids = [2, 3, 5, 6]
      const STEP = 1 / 512
      centres.forEach((c, i) => {
        const b = t.balls.find((x) => x.id === ids[i])
        if (!b) return
        b.pos.set(c[0], c[1], 0)
        b.vel.set(0, 0.02, 0)
        for (let k = 0; k < 400; k++) {
          try { t.advance(STEP) } catch (e) { break }
        }
        t.updateBallMesh(STEP)
      })
      return t.balls.filter((b) => b.state === "InPocket").map((b) => b.id)
    })
    console.log("已落袋球:", JSON.stringify(potted))

    // 等回球动画跑完（代理球滚进集球盘），确认轨道上不留残留
    await sleep(7000)
    const after = await p.evaluate(() => {
      const c = window.container
      const g = c.view.scene.getObjectByName("BallReturn")
      const vis = []
      if (g) g.traverse((o) => { if (o.isMesh && o.visible) vis.push(o.name || "(proxy)") })
      const t = c.table
      return {
        proxyVisible: vis.length,
        stuck: t.balls.filter((b) => b.state !== "InPocket" && (b.pos.z || 0) < -0.03).map((b) => b.id),
        potted: t.balls.filter((b) => b.state === "InPocket").map((b) => b.id),
      }
    })
    console.log("7 秒后:", JSON.stringify(after))

    // 自定义机位：俯视偏斜看 -x 端集球盘
    const shoot = async (pos, look, fov, name) => {
      await p.evaluate((pos, look, fov) => {
        const c = window.container
        const cam = c.view.camera
        cam.mode = () => {
          cam.camera.fov = fov
          cam.camera.updateProjectionMatrix()
          cam.camera.up.set(0, 0, 1)
          cam.camera.position.set(pos[0], pos[1], pos[2])
          cam.camera.lookAt(look[0], look[1], look[2])
        }
      }, pos, look, fov)
      await sleep(700)
      await p.screenshot({ path: name })
      console.log("  出图:", name)
    }

    // 同一机位拍两张：隐藏集球盘 = 旧版误删后的样子；显示 = 修复后
    await p.evaluate(() => {
      const c = window.container
      window.__tray = []
      c.view.scene.traverse((o) => {
        if (!o.isMesh) return
        const mats = Array.isArray(o.material) ? o.material : [o.material]
        if (mats.some((m) => /mscorecard/i.test(String((m && m.name) || "")))) {
          if ((o.geometry?.attributes?.position?.count ?? 0) > 50) {
            window.__tray.push({ o, v: o.visible })
            o.visible = false
          }
        }
      })
    })
    await shoot([-2.55, 0.45, 1.15], [-1.42, 0.02, -0.12], 36, "/tmp/v1140_tray_before.png")
    await p.evaluate(() => { (window.__tray || []).forEach((t) => { t.o.visible = t.v }) })
    await shoot([-2.55, 0.45, 1.15], [-1.42, 0.02, -0.12], 36, "/tmp/v1140_tray_after.png")
    await shoot([-0.15, -2.45, 1.15], [-1.35, -0.25, -0.05], 40, "/tmp/v1140_tray_overview.png")
    await browser.close()
    process.exit(0)
  } catch (e) {
    console.error("异常:", e.message)
    await browser.close()
    process.exit(2)
  }
})()
