/**
 * 实机测量：端部弯管是「V 形槽」，球要坐在槽谷里。
 * 对每个 y 横扫 x，取该行 z(x) 剖面的局部谷底 —— 那才是球的真实中心线。
 */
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
    args: ["--no-sandbox","--hide-scrollbars","--disable-dev-shm-usage","--no-zygote","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--window-size=900,600","--user-data-dir=/tmp/chrome-val-"+Date.now()] })
  const p = await br.newPage()
  await p.goto(`${BASE}/menu.html`, { waitUntil: "load", timeout: 60000 })
  await p.evaluate(() => { const k="billiards_cn_settings_v1"; let o={}; try{o=JSON.parse(localStorage.getItem(k)||"{}")}catch(e){}; o.scene="room"; localStorage.setItem(k,JSON.stringify(o)) })
  await p.goto(`${BASE}/play.html?debug=1&practice`, { waitUntil: "load", timeout: 120000 })
  await waitFor(p, () => { const c=globalThis.__bc?.container; return !!(c&&c.view?.scene&&c.view?.sceneEnv?.children?.length>0) }, 90000, "scene")
  await sleep(1500)

  const rows = await p.evaluate(() => {
    const c = globalThis.__bc.container, scene = c.view.scene
    scene.updateMatrixWorld(true)
    const tris = []
    scene.traverse((o) => {
      if (!o.isMesh || o.material?.name !== "材质.002") return
      const pos = o.geometry.attributes.position, idx = o.geometry.index, m = o.matrixWorld.elements
      const V = []
      for (let i = 0; i < pos.count; i++) {
        const x=pos.getX(i), y=pos.getY(i), z=pos.getZ(i)
        V.push([m[0]*x+m[4]*y+m[8]*z+m[12], m[1]*x+m[5]*y+m[9]*z+m[13], m[2]*x+m[6]*y+m[10]*z+m[14]])
      }
      if (idx) for (let i = 0; i < idx.count; i += 3) tris.push([V[idx.getX(i)], V[idx.getX(i+1)], V[idx.getX(i+2)]])
      else for (let i = 0; i < V.length; i += 3) tris.push([V[i], V[i+1], V[i+2]])
    })
    // x 分桶剪枝
    const X0 = -1.62, XS = 0.01
    const NB = Math.ceil(0.8 / XS) + 2
    const bins = Array.from({ length: NB }, () => [])
    for (const t of tris) {
      const xmin = Math.min(t[0][0], t[1][0], t[2][0]), xmax = Math.max(t[0][0], t[1][0], t[2][0])
      const i0 = Math.max(0, Math.floor((xmin - X0) / XS)), i1 = Math.min(NB - 1, Math.floor((xmax - X0) / XS))
      for (let i = i0; i <= i1; i++) bins[i].push(t)
    }
    const surf = (x, y) => {
      const bi = Math.max(0, Math.min(NB - 1, Math.floor((x - X0) / XS)))
      let best = null
      for (const [a, b, cc] of bins[bi]) {
        const d = (b[1]-cc[1])*(a[0]-cc[0]) + (cc[0]-b[0])*(a[1]-cc[1])
        if (Math.abs(d) < 1e-12) continue
        const l1 = ((b[1]-cc[1])*(x-cc[0]) + (cc[0]-b[0])*(y-cc[1])) / d
        const l2 = ((cc[1]-a[1])*(x-cc[0]) + (a[0]-cc[0])*(y-cc[1])) / d
        const l3 = 1 - l1 - l2
        if (l1 < -1e-9 || l2 < -1e-9 || l3 < -1e-9) continue
        const z = l1*a[2] + l2*b[2] + l3*cc[2]
        if (z > -0.25) continue // 跳过上层框架
        if (best === null || z > best) best = z
      }
      return best
    }
    const out = []
    for (let y = 0.02; y <= 0.78; y += 0.02) {
      const prof = []
      for (let x = -1.60; x <= -1.38; x += 0.004) {
        const z = surf(x, y)
        if (z !== null) prof.push([+x.toFixed(3), +z.toFixed(4)])
      }
      if (prof.length < 2) { out.push({ y: +y.toFixed(2), n: prof.length }); continue }
      // 找局部谷：z 比左右各 3 个采样都低
      const valleys = []
      for (let i = 3; i < prof.length - 3; i++) {
        const z = prof[i][1]
        let isMin = true
        for (let k = -3; k <= 3; k++) if (k && prof[i + k][1] <= z) { isMin = false; break }
        if (isMin) valleys.push({ x: prof[i][0], z })
      }
      out.push({ y: +y.toFixed(2), n: prof.length, valleys, prof })
    }
    return out
  })
  for (const r of rows) {
    if (!r.prof) { console.log(`y=${r.y}  命中${r.n}`); continue }
    const list = r.prof.map((q) => `${q[0]}|${q[1]}`).join("  ")
    console.log(`y=${String(r.y).padEnd(5)} n=${String(r.n).padStart(3)}  ${list}`)
  }
  await br.close()
})().catch(e=>{console.error(e);process.exit(1)})
