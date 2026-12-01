/**
 * 实机测量：金色轨道/转向块在 −x 端、y≈±0.742 一带的真实高度，
 * 用来确认「球沿轨道继续走到 x=−1.45」是否有实体支撑（不会悬空）。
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
      "--window-size=1000,700", "--user-data-dir=/tmp/chrome-rail-" + Date.now()],
  })
  const p = await br.newPage()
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
  await sleep(2000)

  const out = await p.evaluate(() => {
    const c = globalThis.__bc.container
    const scene = c.view.scene
    scene.updateMatrixWorld(true)
    const trisOf = (o) => {
      const g = o.geometry, pos = g.attributes.position, idx = g.index, m = o.matrixWorld.elements
      const verts = []
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
        verts.push([
          m[0] * x + m[4] * y + m[8] * z + m[12],
          m[1] * x + m[5] * y + m[9] * z + m[13],
          m[2] * x + m[6] * y + m[10] * z + m[14],
        ])
      }
      const tri = []
      if (idx) for (let i = 0; i < idx.count; i += 3) tri.push([verts[idx.getX(i)], verts[idx.getX(i + 1)], verts[idx.getX(i + 2)]])
      else for (let i = 0; i < verts.length; i += 3) tri.push([verts[i], verts[i + 1], verts[i + 2]])
      return tri
    }
    // 金色金属件材质名：材质.002（框架/斜轨）、材质.005
    const metal = []
    scene.traverse((o) => { if (o.isMesh) metal.push(o) })
    let tris = []
    for (const m of metal) {
      for (const tri of trisOf(m)) {
        // 只看桌体以下（z < -0.19），并跳过地面
        if (tri.every((v) => v[2] < -0.19 && v[2] > -0.75)) tris.push(tri)
      }
    }

    const hitZ = (x, y) => {
      let best = null
      for (const [a, b, cc] of tris) {
        const d = (b[1] - cc[1]) * (a[0] - cc[0]) + (cc[0] - b[0]) * (a[1] - cc[1])
        if (Math.abs(d) < 1e-12) continue
        const l1 = ((b[1] - cc[1]) * (x - cc[0]) + (cc[0] - b[0]) * (y - cc[1])) / d
        const l2 = ((cc[1] - a[1]) * (x - cc[0]) + (a[0] - cc[0]) * (y - cc[1])) / d
        const l3 = 1 - l1 - l2
        if (l1 < -1e-9 || l2 < -1e-9 || l3 < -1e-9) continue
        const z = l1 * a[2] + l2 * b[2] + l3 * cc[2]
        if (best === null || z > best) best = z
      }
      return best
    }

    const rows = []
    for (const y of [0.79, 0.75, 0.72, 0.70, 0.65, 0.60, 0.55, 0.50, 0.45, 0.40, 0.35, 0.30, 0.25, 0.20, 0.15, 0.11, 0.05, 0.0]) {
      const row = []
      for (let x = -1.60; x <= -1.2199; x += 0.02) {
        const z = hitZ(x, y)
        row.push(z === null ? null : +z.toFixed(3))
      }
      rows.push({ y, z: row })
    }
    return { ys: rows, xs: Array.from({ length: 20 }, (_, i) => +(-1.60 + i * 0.02).toFixed(2)), metalCount: metal.length, triCount: tris.length }
  })

  console.log("金属件:", out.metalCount, "三角面:", out.triCount)
  console.log("x\\y   " + out.xs.map((v) => String(v).padStart(7)).join(""))
  for (const r of out.ys) {
    console.log(String(r.y).padStart(4) + "  " + r.z.map((v) => (v === null ? "   —   " : v.toFixed(3).padStart(7))).join(""))
  }
  await br.close()
})().catch((e) => { console.error("FATAL", e.message); process.exit(2) })
