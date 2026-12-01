/**
 * 实机几何可视化：把 材质.002（真正的金色回球管）的实际顶点投影出来。
 *  - 俯视 (x,y)：看它在水平面里怎么弯
 *  - 侧视 (x,z)：看它怎么上下起伏
 * 输出 PNG，供人工判读真实走向（不再按公式猜）。
 */
const puppeteer = require("puppeteer-core")
const fs = require("fs")
const BASE = "http://127.0.0.1:8190"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const waitFor = async (p, fn, budget, label) => {
  const t = Date.now()
  while (Date.now() - t < budget) { if (await p.evaluate(fn).catch(() => false)) return true; await sleep(120) }
  throw new Error("timeout " + label)
}
;(async () => {
  const br = await puppeteer.launch({ executablePath: "/usr/bin/chromium", headless: false, protocolTimeout: 300000,
    args: ["--no-sandbox","--hide-scrollbars","--disable-dev-shm-usage","--no-zygote","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--window-size=1000,700","--user-data-dir=/tmp/chrome-plot-"+Date.now()] })
  const p = await br.newPage()
  await p.goto(`${BASE}/menu.html`, { waitUntil: "load", timeout: 60000 })
  await p.evaluate(() => { const k="billiards_cn_settings_v1"; let o={}; try{o=JSON.parse(localStorage.getItem(k)||"{}")}catch(e){}; o.scene="room"; localStorage.setItem(k,JSON.stringify(o)) })
  await p.goto(`${BASE}/play.html?debug=1&practice`, { waitUntil: "load", timeout: 120000 })
  await waitFor(p, () => { const c=globalThis.__bc?.container; return !!(c&&c.view?.scene&&c.view?.sceneEnv?.children?.length>0) }, 90000, "scene")
  await sleep(1500)

  const imgs = await p.evaluate(() => {
    const c = globalThis.__bc.container, scene = c.view.scene
    scene.updateMatrixWorld(true)
    let target = null
    scene.traverse((o) => { if (o.isMesh && o.material?.name === "材质.002") target = o })
    const pos = target.geometry.attributes.position, m = target.matrixWorld.elements
    const vs = []
    for (let i = 0; i < pos.count; i++) {
      const x=pos.getX(i), y=pos.getY(i), z=pos.getZ(i)
      vs.push([m[0]*x+m[4]*y+m[8]*z+m[12], m[1]*x+m[5]*y+m[9]*z+m[13], m[2]*x+m[6]*y+m[10]*z+m[14]])
    }
    // 只画 +y 半区、桌体下部
    const pts = vs.filter((v) => v[1] > 0.02 && v[2] < -0.15)

    const make = (proj, w, h, xr, yr, title) => {
      const cv = document.createElement("canvas")
      cv.width = w; cv.height = h
      const g = cv.getContext("2d")
      g.fillStyle = "#fff"; g.fillRect(0, 0, w, h)
      // 网格
      g.strokeStyle = "#e5e5e5"; g.lineWidth = 1
      for (let i = 0; i <= 10; i++) {
        g.beginPath(); g.moveTo(0, (i * h) / 10); g.lineTo(w, (i * h) / 10); g.stroke()
        g.beginPath(); g.moveTo((i * w) / 10, 0); g.lineTo((i * w) / 10, h); g.stroke()
      }
      const X = (v) => ((v[proj[0]] - xr[0]) / (xr[1] - xr[0])) * (w - 60) + 40
      const Y = (v) => h - 30 - ((v[proj[1]] - yr[0]) / (yr[1] - yr[0])) * (h - 60)
      g.fillStyle = "rgba(200,150,20,0.75)"
      for (const v of pts) { g.beginPath(); g.arc(X(v), Y(v), 1.4, 0, 6.283); g.fill() }
      g.fillStyle = "#000"; g.font = "14px sans-serif"
      g.fillText(title, 10, 18)
      g.fillText(`${xr[0]} → ${xr[1]}`, 10, h - 8)
      g.save(); g.translate(14, h / 2); g.rotate(-Math.PI / 2)
      g.fillText(`${yr[0]} → ${yr[1]}`, 0, 0); g.restore()
      return cv.toDataURL("image/png")
    }
    return {
      top: make([0, 1], 900, 620, [-1.65, 1.6], [0.0, 0.9], "俯视 x-y  (金色回球管 +y 半侧)"),
      side: make([0, 2], 900, 420, [-1.65, 1.6], [-0.55, -0.15], "侧视 x-z"),
      count: pts.length,
    }
  })
  for (const [k, dataUrl] of Object.entries(imgs)) {
    if (k === "count") continue
    fs.writeFileSync(`/workspace/rail-identify/plot-${k}.png`, Buffer.from(dataUrl.split(",")[1], "base64"))
  }
  console.log("points", imgs.count)
  await br.close()
})().catch(e=>{console.error(e);process.exit(1)})
