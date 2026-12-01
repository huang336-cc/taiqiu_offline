/**
 * 实机测量：沿「端部发夹弯」设计中线取管顶高度。
 * 输出表直接内嵌到 ball-return.ts，保证球坐在真实几何上而不是猜 z。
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
    args: ["--no-sandbox","--hide-scrollbars","--disable-dev-shm-usage","--no-zygote","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--window-size=1000,700","--user-data-dir=/tmp/chrome-surf-"+Date.now()] })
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
    const surfZ = (x, y) => {
      let best = null
      for (const [a, b, cc] of tris) {
        const d = (b[1]-cc[1])*(a[0]-cc[0]) + (cc[0]-b[0])*(a[1]-cc[1])
        if (Math.abs(d) < 1e-12) continue
        const l1 = ((b[1]-cc[1])*(x-cc[0]) + (cc[0]-b[0])*(y-cc[1])) / d
        const l2 = ((cc[1]-a[1])*(x-cc[0]) + (a[0]-cc[0])*(y-cc[1])) / d
        const l3 = 1 - l1 - l2
        if (l1 < -1e-9 || l2 < -1e-9 || l3 < -1e-9) continue
        const z = l1*a[2] + l2*b[2] + l3*cc[2]
        if (best === null || z > best) best = z
      }
      return best
    }
    // 设计中线（俯视发夹弯），逐点在其邻域找支撑面
    const design = [
      [0.742, -1.462], [0.700, -1.478], [0.660, -1.494], [0.600, -1.506],
      [0.530, -1.512], [0.460, -1.510], [0.390, -1.498], [0.320, -1.474],
      [0.250, -1.442], [0.180, -1.406], [0.120, -1.375], [0.070, -1.356], [0.040, -1.353],
    ]
    const out = []
    // 精确点采样：球心就在 (x,y)，支撑面只能是这一点正下方的最高面。
    // （邻域搜索会取到管口边沿的高面，导致球被抬高 3.5cm —— 已实测确认）
    for (const [y, x] of design) {
      const z = surfZ(x, y)
      out.push({ y: +y.toFixed(3), x: +x.toFixed(3), top: z === null ? null : +z.toFixed(4), at: null })
    }
    return out
  })
  console.log("y      x      管顶z   命中点")
  for (const r of rows) console.log(`${String(r.y).padEnd(6)} ${String(r.x).padStart(7)} ${String(r.top).padStart(7)}   ${r.at ? r.at.join(",") : "—"}`)
  await br.close()
})().catch(e=>{console.error(e);process.exit(1)})
