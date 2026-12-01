/**
 * 实机测量：材质.002（金色框架/回球轨道）的真实形态。
 * 按 x 分桶输出 y、z 的分布，用来判断「轨道是直杆还是蜿蜒曲线」。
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
      "--window-size=1000,700", "--user-data-dir=/tmp/chrome-shape-" + Date.now()],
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
  await sleep(1500)

  const out = await p.evaluate(() => {
    const c = globalThis.__bc.container
    const scene = c.view.scene
    scene.updateMatrixWorld(true)
    let target = null
    scene.traverse((o) => {
      if (o.isMesh && o.material?.name === "材质.002") target = o
    })
    if (!target) return { err: "no 材质.002" }
    const pos = target.geometry.attributes.position
    const m = target.matrixWorld.elements
    const vs = []
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
      vs.push([
        m[0] * x + m[4] * y + m[8] * z + m[12],
        m[1] * x + m[5] * y + m[9] * z + m[13],
        m[2] * x + m[6] * y + m[10] * z + m[14],
      ])
    }
    // 只取 +y 半区、桌体下部（z<-0.19）的顶点
    const sub = vs.filter((v) => v[1] > 0.05 && v[2] < -0.19)
    const NB = 36
    const x0 = -1.55, x1 = 1.52
    const buckets = Array.from({ length: NB }, () => ({ ymin: 9, ymax: -9, zmin: 9, zmax: -9, n: 0 }))
    for (const v of sub) {
      const i = Math.floor(((v[0] - x0) / (x1 - x0)) * NB)
      if (i < 0 || i >= NB) continue
      const b = buckets[i]
      b.n++
      if (v[1] < b.ymin) b.ymin = v[1]; if (v[1] > b.ymax) b.ymax = v[1]
      if (v[2] < b.zmin) b.zmin = v[2]; if (v[2] > b.zmax) b.zmax = v[2]
    }
    // 再看 y 方向分桶：在 x∈[-1.0,0.5]（长边中段）按 y 分桶看 z
    const NB2 = 16
    const yb = Array.from({ length: NB2 }, () => ({ zmin: 9, zmax: -9, n: 0 }))
    for (const v of sub) {
      if (v[0] < -1.0 || v[0] > 0.5) continue
      const i = Math.max(0, Math.min(NB2 - 1, Math.floor(((v[1] - 0.0) / 0.8) * NB2)))
      const b = yb[i]
      b.n++
      if (v[2] < b.zmin) b.zmin = v[2]; if (v[2] > b.zmax) b.zmax = v[2]
    }
    return {
      total: pos.count, sub: sub.length,
      buckets: buckets.map((b, i) => ({ x: +(x0 + ((i + 0.5) / NB) * (x1 - x0)).toFixed(2), ...b })),
      ybuckets: yb.map((b, i) => ({ y: +((i + 0.5) / NB2 * 0.8).toFixed(2), ...b })),
    }
  })
  if (out.err) { console.log(out.err); await br.close(); return }
  console.log("顶点", out.total, " +y半区下部顶点", out.sub)
  console.log("x桶：      ymin  ymax  |  zmin  zmax   n")
  for (const b of out.buckets) {
    if (!b.n) continue
    console.log(`${String(b.x).padStart(6)}  ${b.ymin.toFixed(3).padStart(6)} ${b.ymax.toFixed(3).padStart(6)}  | ${b.zmin.toFixed(3).padStart(6)} ${b.zmax.toFixed(3).padStart(6)}  ${b.n}`)
  }
  console.log("\ny桶(x∈[-1,0.5])：  zmin zmax n")
  for (const b of out.ybuckets) {
    if (!b.n) continue
    console.log(`${String(b.y).padStart(5)}  ${b.zmin.toFixed(3)} ${b.zmax.toFixed(3)} ${b.n}`)
  }
  await br.close()
})().catch((e) => { console.error(e); process.exit(1) })
