/**
 * 确定性逐帧录制：冻结自动推进，手动按 1/60 步进 → 立即渲染 → 截图。
 * 完全不依赖实时帧率（SwiftShader 下也稳定），拍到的是引擎真实状态。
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
const arg = (k, d) => {
  const hit = process.argv.find((a) => a.startsWith(`--${k}=`))
  return hit ? hit.split("=")[1] : d
}
;(async () => {
  const tag = arg("tag", "run")
  const dir = `/workspace/rail-steps-${tag}`
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })

  const br = await puppeteer.launch({
    executablePath: "/usr/bin/chromium", headless: false, protocolTimeout: 600000,
    args: ["--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--window-size=1152,720", "--user-data-dir=/tmp/chrome-steps-" + Date.now()],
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

  const camMode = arg("cam", "end")
  await p.evaluate((camMode) => {
    const c = globalThis.__bc.container
    const cam = c.view.camera
    if (camMode === "game") {
      cam.farCam.yaw = -3.05
      cam.farCam.pitch = 0.26
      cam.farCam.dist = 4.9
      cam.farSnap = true
      cam.forceMode(cam.farView)
    } else {
      cam.mode = () => {
        const k = cam.camera
        k.fov = 40
        k.updateProjectionMatrix()
        k.up.set(0, 0, 1)
        k.position.set(-2.68, 0.52, 0.02)
        k.lookAt(-1.36, 0.06, -0.40)
      }
    }
    // 保存真实 update 并冻结自动推进
    globalThis.__orig = c.ballReturn.update.bind(c.ballReturn)
    c.ballReturn.update = () => false
    globalThis.__step = (dt) => {
      const cc = globalThis.__bc.container
      globalThis.__orig(dt, cc.table.balls, false)
      cc.view.renderer.render(cc.view.scene, cc.view.camera.camera)
    }
  }, camMode)
  await sleep(500)

  // 触发两球（±y 各一），先手动跑一帧让它们注册
  await p.evaluate(() => {
    const c = globalThis.__bc.container
    const balls = c.table.balls.filter((b) => b && b.ballmesh && b.ballmesh.mesh)
    const spots = [[1.443, 0.742], [-1.443, -0.742]]
    for (let i = 0; i < spots.length; i++) {
      const b = balls[i + 1]
      if (!b) continue
      b.pos.x = spots[i][0]
      b.pos.y = spots[i][1]
      b.state = "InPocket"
    }
    globalThis.__step(1 / 60)
    globalThis.__step(1 / 60)
  })
  await sleep(300)

  // 240 步 ≈ 4s 动画；每 4 步截一张（60 张）
  for (let i = 0; i < 300; i++) {
    await p.evaluate(() => globalThis.__step(1 / 60))
    if (i % 3 === 0) {
      await p.screenshot({ path: path.join(dir, `s${String(i / 3).padStart(3, "0")}.png`) })
    }
  }
  const st = await p.evaluate(() => {
    const br = globalThis.__bc.container.ballReturn
    const arr = []
    for (const a of br.anims.values()) arr.push([a.phase, +a.t.toFixed(2), +a.mesh.position.x.toFixed(3), +a.mesh.position.y.toFixed(3), +a.mesh.position.z.toFixed(3)])
    return arr
  })
  console.log("end", JSON.stringify(st))
  await br.close()
})().catch(e => { console.error(e); process.exit(1) })
