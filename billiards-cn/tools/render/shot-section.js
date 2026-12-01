/**
 * 实机结构渲染：隐藏桌体（台呢/木框），只保留金属轨道、集球盘、桌腿，
 * 从 −x 端低机位看清「球进入集球盘」的真实通道形状。
 */
const puppeteer = require("puppeteer-core")
const BASE = "http://127.0.0.1:8190"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const waitFor = async (p, fn, budget, label) => {
  const t = Date.now()
  while (Date.now() - t < budget) {
    if (await p.evaluate(fn).catch(() => false)) return true
    await sleep(120)
  }
  throw new Error("timeout " + label)
}
;(async () => {
  const br = await puppeteer.launch({
    executablePath: "/usr/bin/chromium", headless: false, protocolTimeout: 300000,
    args: ["--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--window-size=1200,800", "--user-data-dir=/tmp/chrome-sec-" + Date.now()],
  })
  const p = await br.newPage()
  await p.setViewport({ width: 1200, height: 800 })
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

  await p.evaluate(() => {
    const c = globalThis.__bc.container
    const scene = c.view.scene
    scene.traverse((o) => {
      if (!o.isMesh) return
      const ms = Array.isArray(o.material) ? o.material : [o.material]
      const names = ms.map((m) => String((m && m.name) || "")).join("|")
      const keep = /材质\.002|材质\.005|mscorecard|brass/i.test(names)
      // 桌腿保留
      const isLeg = ms.some((m) => m && m.color && m.color.getHex && m.color.getHex() === 0x2a2118)
      if (!keep && !isLeg) o.visible = false
    })
    // 环境也隐藏，背景纯色
    const env = c.view.sceneEnv
    if (env) env.visible = false
    if (scene.background) scene.background.setRGB(0.12, 0.12, 0.14)
    const cam = c.view.camera
    cam.mode = () => {
      const k = cam.camera
      k.fov = 34
      k.updateProjectionMatrix()
      k.up.set(0, 0, 1)
      k.position.set(-2.55, 0.12, -0.28)
      k.lookAt(-1.42, 0.0, -0.46)
    }
  })
  await sleep(1200)
  await p.screenshot({ path: "/workspace/section-front.png" })

  // 侧面（从 -y 看）
  await p.evaluate(() => {
    const cam = globalThis.__bc.container.view.camera
    cam.mode = () => {
      const k = cam.camera
      k.fov = 30
      k.updateProjectionMatrix()
      k.up.set(0, 0, 1)
      k.position.set(-1.75, -1.30, -0.30)
      k.lookAt(-1.42, 0.0, -0.45)
    }
  })
  await sleep(1000)
  await p.screenshot({ path: "/workspace/section-side.png" })

  // 俯视剖面
  await p.evaluate(() => {
    const cam = globalThis.__bc.container.view.camera
    cam.mode = () => {
      const k = cam.camera
      k.fov = 40
      k.updateProjectionMatrix()
      k.up.set(0, 1, 0)
      k.position.set(-1.42, 0.0, 2.0)
      k.lookAt(-1.42, 0.0, -0.40)
    }
  })
  await sleep(900)
  await p.screenshot({ path: "/workspace/section-top.png" })
  console.log("done")
  await br.close()
})().catch((e) => { console.error("FATAL", e.message); process.exit(2) })
