/**
 * v1.15.4：地板砖比例 before/after 对照。
 * 同一机位、同一场景，只把地板 uv 还原成「改前」的跨度，截两张图。
 * 这样可以排除机位/光照差异，纯粹对比砖块大小。
 */
const puppeteer = require("puppeteer-core")
const BASE = "http://127.0.0.1:8190"
const CHROME = "/usr/bin/chromium"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function waitFor(p, fn, budget, label) {
  const t = Date.now()
  while (Date.now() - t < budget) {
    if (await p.evaluate(fn).catch(() => false)) return true
    await sleep(100)
  }
  throw new Error("timeout " + label)
}
;(async () => {
  const br = await puppeteer.launch({
    executablePath: CHROME, headless: false, protocolTimeout: 180000,
    args: ["--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--window-size=1000,620", "--user-data-dir=/tmp/chrome-floordiff-" + Date.now()],
  })
  const p = await br.newPage()
  await p.setViewport({ width: 1000, height: 620 })
  const scene = process.env.SCENE || "tea"
  await p.goto(`${BASE}/menu.html`, { waitUntil: "load", timeout: 60000 })
  await p.evaluate((s) => {
    const k = "billiards_cn_settings_v1"
    let o = {}
    try { o = JSON.parse(localStorage.getItem(k) || "{}") } catch (e) { o = {} }
    o.scene = s
    localStorage.setItem(k, JSON.stringify(o))
  }, scene)
  await p.goto(`${BASE}/play.html?debug=1&practice`, { waitUntil: "load", timeout: 120000 })
  await waitFor(p, () => globalThis.__bc?.container?.view?.sceneEnv?.children?.length > 0, 90000, "env")
  await sleep(1500)

  // 俯视机位
  await p.evaluate(() => {
    const cam = globalThis.__bc.container.view.camera
    cam.forceTopView?.()
  })
  await sleep(900)
  await p.screenshot({ path: `/workspace/floor-${scene}-after.png` })

  // 还原 uv（除以当前倍数即回到改前）
  const info = await p.evaluate(() => {
    const root = globalThis.__bc.container.view.sceneEnv
    let out = null
    root.traverse((o) => {
      if (!o.isMesh || !o.geometry) return
      const mat = Array.isArray(o.material) ? o.material[0] : o.material
      if (!mat || !mat.map) return
      if (!/Floor/i.test(mat.name || "")) return
      const uv = o.geometry.attributes.uv
      if (!uv) return
      let umax = -Infinity, vmax = -Infinity
      for (let i = 0; i < uv.count; i++) { umax = Math.max(umax, uv.getX(i)); vmax = Math.max(vmax, uv.getY(i)) }
      // 改前跨度（实测锚定）：tea 3.30/2.75、room 2.64/2.06
      const before = /Tea/i.test(mat.name) ? [3.30, 2.75] : [2.64, 2.06]
      const kx = umax / before[0], ky = vmax / before[1]
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / kx, uv.getY(i) / ky)
      uv.needsUpdate = true
      out = { mat: mat.name, kx: +kx.toFixed(2), ky: +ky.toFixed(2) }
    })
    return out
  })
  await sleep(600)
  await p.screenshot({ path: `/workspace/floor-${scene}-before.png` })
  console.log(scene, JSON.stringify(info))
  await br.close()
})().catch((e) => { console.error("FATAL", e.message); process.exit(2) })
