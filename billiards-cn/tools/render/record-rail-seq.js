/**
 * 逐帧录制回球弯道（真实渲染 + 手动推进 dt，保证拍到弯道每一段）。
 * 冻结自动 update，改为手动调用 orig(dt)，每推进若干帧截一张图。
 */
const puppeteer = require("puppeteer-core")
const fs = require("fs")
const path = require("path")
const BASE = "http://127.0.0.1:8190"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const waitFor = async (p, fn, budget, label) => {
  const t = Date.now()
  while (Date.now() - t < budget) { if (await p.evaluate(fn).catch(() => false)) return true; await sleep(120) }
  throw new Error("timeout " + label)
}
;(async () => {
  const dir = "/workspace/rail-seq"
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })
  const br = await puppeteer.launch({
    executablePath: "/usr/bin/chromium", headless: false, protocolTimeout: 300000,
    args: ["--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--window-size=1152,720", "--user-data-dir=/tmp/chrome-seq-" + Date.now()],
  })
  const p = await br.newPage()
  await p.setViewport({ width: 1152, height: 720, deviceScaleFactor: 1 })
  await p.goto(`${BASE}/menu.html`, { waitUntil: "load", timeout: 60000 })
  await p.evaluate(() => {
    const k = "billiards_cn_settings_v1"
    let o = {}
    try { o = JSON.parse(localStorage.getItem(k) || "{}") } catch (e) {}
    o.scene = "room"
    localStorage.setItem(k, JSON.stringify(o))
  })
  await p.goto(`${BASE}/play.html?debug=1&practice`, { waitUntil: "load", timeout: 120000 })
  await waitFor(p, () => {
    const c = globalThis.__bc?.container
    return !!(c && c.view?.scene && c.view?.sceneEnv?.children?.length > 0)
  }, 90000, "scene")
  await sleep(2200)

  // 近距离机位（正对 -x 端）
  await p.evaluate(() => {
    const cam = globalThis.__bc.container.view.camera
    cam.mode = () => {
      const k = cam.camera
      k.fov = 38
      k.updateProjectionMatrix()
      k.up.set(0, 0, 1)
      k.position.set(-2.55, 0.62, 0.06)
      k.lookAt(-1.40, 0.10, -0.42)
    }
    const c = globalThis.__bc.container
    globalThis.__origUpdate = c.ballReturn.update.bind(c.ballReturn)
    c.ballReturn.update = () => false // 冻结自动推进
  })
  await sleep(600)

  // 触发落袋（−x 端 +y 底袋），再恢复一帧真实 update 完成注册
  await p.evaluate(() => {
    const c = globalThis.__bc.container
    const b = c.table.balls.filter((q) => q && q.ballmesh && q.ballmesh.mesh)[1]
    b.pos.x = -1.443
    b.pos.y = 0.742
    b.state = "InPocket"
    c.ballReturn.update = globalThis.__origUpdate
  })
  await sleep(300)
  await p.evaluate(() => {
    const c = globalThis.__bc.container
    c.ballReturn.update = () => false
  })
  await sleep(400)

  // 手动逐帧推进：总路线约 3.7s，dt=1/60，共 230 帧；每 6 帧截一张
  const total = 240, step = 6
  let shot = 0
  for (let i = 0; i < total; i++) {
    await p.evaluate(() => {
      const c = globalThis.__bc.container
      globalThis.__origUpdate(1 / 60, c.table.balls, false)
    })
    if (i % step === 0) {
      await p.screenshot({ path: path.join(dir, `f${String(shot).padStart(2, "0")}.png`) })
      shot++
    }
  }
  console.log("shots", shot)
  await br.close()
})().catch(e => { console.error(e); process.exit(1) })
