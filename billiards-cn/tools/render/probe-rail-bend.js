/** 端部弯管剖面：按 y 分桶，输出 x∈[-1.65,-1.1] 区域内 材质.002 顶点的 x 分布与 z 范围 */
const puppeteer = require("puppeteer-core")
const BASE = "http://127.0.0.1:8190"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const waitFor = async (p, fn, budget, label) => {
  const t = Date.now()
  while (Date.now() - t < budget) { if (await p.evaluate(fn).catch(() => false)) return true; await sleep(120) }
  throw new Error("timeout " + label)
}
;(async () => {
  const br = await puppeteer.launch({ executablePath: "/usr/bin/chromium", headless: false, protocolTimeout: 300000,
    args: ["--no-sandbox","--hide-scrollbars","--disable-dev-shm-usage","--no-zygote","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--window-size=1000,700","--user-data-dir=/tmp/chrome-bend-"+Date.now()] })
  const p = await br.newPage()
  await p.goto(`${BASE}/menu.html`, { waitUntil: "load", timeout: 60000 })
  await p.evaluate(() => { const k="billiards_cn_settings_v1"; let o={}; try{o=JSON.parse(localStorage.getItem(k)||"{}")}catch(e){}; o.scene="room"; localStorage.setItem(k,JSON.stringify(o)) })
  await p.goto(`${BASE}/play.html?debug=1&practice`, { waitUntil: "load", timeout: 120000 })
  await waitFor(p, () => { const c=globalThis.__bc?.container; return !!(c&&c.view?.scene&&c.view?.sceneEnv?.children?.length>0) }, 90000, "scene")
  await sleep(1500)
  const rows = await p.evaluate(() => {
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
    const sub = vs.filter((v) => v[2] < -0.17 && v[0] < -1.10 && v[0] > -1.70 && v[1] > 0)
    const out = []
    for (let y = 0.02; y < 0.86; y += 0.02) {
      const g = sub.filter((v) => v[1] >= y && v[1] < y + 0.02)
      if (!g.length) continue
      const xs = g.map((v) => v[0]).sort((a, b) => a - b)
      const zs = g.map((v) => v[2])
      const q = (t) => xs[Math.min(xs.length - 1, Math.floor(t * xs.length))]
      out.push({ y: +y.toFixed(2), n: g.length, xmin: +xs[0].toFixed(3), x25: +q(0.25).toFixed(3), x50: +q(0.5).toFixed(3), x75: +q(0.75).toFixed(3), xmax: +xs[xs.length-1].toFixed(3), zmin: +Math.min(...zs).toFixed(3), zmax: +Math.max(...zs).toFixed(3) })
    }
    return out
  })
  console.log("y     n   xmin   x25    x50    x75    xmax  | zmin  zmax")
  for (const r of rows) console.log(`${String(r.y).padEnd(5)} ${String(r.n).padStart(3)} ${String(r.xmin).padStart(6)} ${String(r.x25).padStart(6)} ${String(r.x50).padStart(6)} ${String(r.x75).padStart(6)} ${String(r.xmax).padStart(6)} | ${r.zmin} ${r.zmax}`)
  await br.close()
})().catch(e=>{console.error(e);process.exit(1)})
