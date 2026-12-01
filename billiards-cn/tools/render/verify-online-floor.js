/**
 * v1.15.4：地板砖比例实机验收。
 * 用真实浏览器加载 tea / room / min 三个封闭场景，截图 + 读取地板 uv 范围，
 * 并把「一块砖 / 一条板」的世界尺寸折算成球桌长度（2.86m）的倍数，便于判断比例。
 */
const puppeteer = require("puppeteer-core")
const fs = require("fs")
const BASE = process.env.BASE || "https://a7b9dc0cd0da80587.app.workbuddy.host"
const CHROME = "/usr/bin/chromium"
const OUT = "/workspace"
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
    executablePath: CHROME,
    headless: false,
    protocolTimeout: 240000,
    args: [
      "--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--window-size=1280,800", "--user-data-dir=/tmp/chrome-floor-" + Date.now(),
    ],
  })
  const p = await br.newPage()
  await p.setViewport({ width: 1280, height: 800 })
  const errs = []
  p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)))

  const scenes = (process.env.SCENES || "tea,room").split(",")
  for (const scene of scenes) {
    await p.goto(`${BASE}/menu.html?sharecode=I67DJCFW6E`, { waitUntil: "load", timeout: 60000 })
    await p.evaluate((s) => {
      const k = "billiards_cn_settings_v1"
      let o = {}
      try { o = JSON.parse(localStorage.getItem(k) || "{}") } catch (e) { o = {} }
      o.scene = s
      localStorage.setItem(k, JSON.stringify(o))
    }, scene)
    await p.goto(`${BASE}/play.html?debug=1&practice&sharecode=I67DJCFW6E&_=`+Date.now(), { waitUntil: "load", timeout: 120000 })
    await waitFor(p, () => {
      const c = globalThis.__bc?.container
      return !!(c && c.view?.sceneEnv?.children?.length > 0)
    }, 90000, scene + " env")
    await sleep(1500)

    // 读取地板：贴图 mesh 中水平面积最大的一块
    const info = await p.evaluate(() => {
      const c = globalThis.__bc.container
      const root = c.view.sceneEnv
      let best = null
      let bestArea = 0
      root.updateMatrixWorld(true)
      root.traverse((o) => {
        const m = o
        if (!m.isMesh || !m.geometry) return
        const mat = Array.isArray(m.material) ? m.material[0] : m.material
        if (!mat || !mat.map) return
        const g = m.geometry
        g.computeBoundingBox()
        const bb = g.boundingBox
        const sx = bb.max.x - bb.min.x
        const sy = bb.max.y - bb.min.y
        const area = sx * sy
        // 地板：法线朝 +Z、很大、很薄
        const sz = bb.max.z - bb.min.z
        if (Math.abs(sz) < 0.05 && area > bestArea && sx > 4) {
          bestArea = area
          const uv = g.attributes?.uv
          let umin = 0, umax = 0, vmin = 0, vmax = 0
          if (uv) {
            umin = Infinity; umax = -Infinity; vmin = Infinity; vmax = -Infinity
            for (let i = 0; i < uv.count; i++) {
              const u = uv.getX(i), v = uv.getY(i)
              if (u < umin) umin = u
              if (u > umax) umax = u
              if (v < vmin) vmin = v
              if (v > vmax) vmax = v
            }
          }
          best = {
            name: m.name, mat: mat.name,
            map: { w: mat.map.image?.width || 0, h: mat.map.image?.height || 0 },
            worldX: +sx.toFixed(3), worldY: +sy.toFixed(3),
            uv: [ +umin.toFixed(2), +umax.toFixed(2), +vmin.toFixed(2), +vmax.toFixed(2) ],
            repeatWanted: [ +(umax - umin).toFixed(2), +(vmax - vmin).toFixed(2) ],
            wrap: [mat.map.wrapS, mat.map.wrapT],
            scaleOfRoot: c.view.sceneEnv.children[0]?.scale?.x ?? 1,
          }
        }
      })
      return best
    })

    // 俯视 + 默认机位截图
    await p.evaluate(() => {
      const cam = globalThis.__bc.container.view.camera
      cam.forceTopView?.()
    })
    await sleep(900)
    await p.screenshot({ path: `${OUT}/floor-${scene}-top.png` })

    await p.evaluate(() => {
      const cam = globalThis.__bc.container.view.camera
      cam.forceMode?.(cam.farView)
      for (let i = 0; i < 6; i++) cam.farView(null)
    })
    await sleep(700)
    await p.screenshot({ path: `${OUT}/floor-${scene}-far.png` })

    console.log(scene, JSON.stringify(info))
  }
  if (errs.length) console.log("pageerrors:", errs.slice(0, 3))
  await br.close()
})().catch((e) => { console.error("FATAL", e.message); process.exit(2) })
