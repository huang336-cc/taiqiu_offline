/**
 * 实机对照：同一机位分别隐藏 材质.002 / 材质.005 / Cn9ft_Albedo，
 * 看画面里「桌侧金色细管」到底属于哪一块几何（避免再靠猜）。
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
  const dir = "/workspace/rail-identify"
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })
  const br = await puppeteer.launch({ executablePath: "/usr/bin/chromium", headless: false, protocolTimeout: 300000,
    args: ["--no-sandbox","--hide-scrollbars","--disable-dev-shm-usage","--no-zygote","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--window-size=1152,720","--user-data-dir=/tmp/chrome-hide-"+Date.now()] })
  const p = await br.newPage()
  await p.setViewport({ width: 1152, height: 720, deviceScaleFactor: 1 })
  await p.goto(`${BASE}/menu.html`, { waitUntil: "load", timeout: 60000 })
  await p.evaluate(() => { const k="billiards_cn_settings_v1"; let o={}; try{o=JSON.parse(localStorage.getItem(k)||"{}")}catch(e){}; o.scene="room"; localStorage.setItem(k,JSON.stringify(o)) })
  await p.goto(`${BASE}/play.html?debug=1&practice`, { waitUntil: "load", timeout: 120000 })
  await waitFor(p, () => { const c=globalThis.__bc?.container; return !!(c&&c.view?.scene&&c.view?.sceneEnv?.children?.length>0) }, 90000, "scene")
  await sleep(2500)
  await p.evaluate(() => {
    const c = globalThis.__bc.container
    const cam = c.view.camera
    cam.farCam.yaw = -3.05
    cam.farCam.pitch = 0.22
    cam.farCam.dist = 3.4
    cam.farSnap = true
    cam.forceMode(cam.farView)
  })
  await sleep(1200)
  await p.screenshot({ path: path.join(dir, "0-all.png") })
  for (const mat of ["材质.002", "材质.005", "Cn9ft_Albedo"]) {
    await p.evaluate((mat) => {
      const c = globalThis.__bc.container
      c.view.scene.traverse((o) => {
        if (o.isMesh && o.material?.name === mat) o.visible = false
      })
    }, mat)
    await sleep(500)
    await p.screenshot({ path: path.join(dir, `off-${mat}.png`) })
    await p.evaluate((mat) => {
      const c = globalThis.__bc.container
      c.view.scene.traverse((o) => {
        if (o.isMesh && o.material?.name === mat) o.visible = true
      })
    }, mat)
  }
  console.log("done", dir)
  await br.close()
})().catch(e=>{console.error(e);process.exit(1)})
