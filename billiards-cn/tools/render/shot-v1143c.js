/**
 * 用游戏默认相机（俯视斜角，不覆盖 cam.mode）拍回球中途的画面，
 * 确认玩家在正常视角下能否看到球沿通道走。
 */
const puppeteer = require("puppeteer-core")
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const BASE = "http://127.0.0.1:8161"

;(async () => {
  const b = await puppeteer.launch({
    executablePath: "/usr/bin/chromium",
    headless: "new",
    protocolTimeout: 200000,
    args: [
      "--no-sandbox", "--disable-dev-shm-usage", "--no-zygote",
      "--ozone-platform=headless", "--use-gl=angle", "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader", "--in-process-gpu",
      "--window-size=1000,760", "--user-data-dir=/tmp/chrome-shot3c-" + Date.now(),
    ],
    env: { ...process.env, DISPLAY: "" },
  })
  const p = await b.newPage()
  await p.goto(`${BASE}/play.html?bot=ClawBreak`, { waitUntil: "domcontentloaded", timeout: 120000 })
  const w = async (fn, t) => {
    const s = Date.now()
    while (Date.now() - s < t) {
      if (await p.evaluate(fn).catch(() => 0)) return 1
      await sleep(200)
    }
    return 0
  }
  await w(() => { const c = document.querySelector("#viewP1 canvas"); return !!(c && c.width > 0) }, 90000)
  await w(() => {
    const c = window.container
    return !!(c && c.table && c.table.balls && c.table.balls.length > 3 && c.ballReturn)
  }, 150000)
  await sleep(2500)

  const info = await p.evaluate(() => {
    const c = window.container
    const t = c.table
    const cam = c.view.camera
    const R = t.balls[0].ballmesh.mesh.geometry.parameters.radius
    const PX = 43 * R + 1.6 * R
    const PY = 21 * R + 1.6 * R
    const ball = t.balls.find((v) => v.id === 2)
    c.ballReturn.update(1 / 60, [], true)
    const g = c.view.scene.getObjectByName("BallReturn")
    ball.pos.set(PX, PY, 0)
    ball.vel.set(0, 0.02, 0)
    for (let k = 0; k < 400; k++) { try { t.advance(1 / 512) } catch (e) { break } }
    t.updateBallMesh(1 / 512)
    if (ball.state !== "InPocket") return { err: "not in pocket" }
    // 推进到滑行中段
    for (let i = 0; i < 34; i++) c.ballReturn.update(1 / 60, [ball], false)
    let pos = null
    g.traverse((o) => { if (o.isMesh && o.visible && !pos) pos = [+o.position.x.toFixed(3), +o.position.y.toFixed(3), +o.position.z.toFixed(3)] })
    return {
      pos,
      mode: String(cam.mode?.name || typeof cam.mode),
      camPos: [+cam.camera.position.x.toFixed(2), +cam.camera.position.y.toFixed(2), +cam.camera.position.z.toFixed(2)],
      fov: cam.camera.fov,
    }
  })
  console.log("球位置:", JSON.stringify(info.pos), " 相机模式:", info.mode, " 位置:", JSON.stringify(info.camPos), " fov:", info.fov)

  await sleep(600)
  await p.screenshot({ path: "/tmp/v1143_gameview.png" })
  console.log("出图 /tmp/v1143_gameview.png")
  await b.close()
  process.exit(0)
})()
