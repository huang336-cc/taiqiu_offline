/**
 * 实机 dump：把桌体下部（z < -0.15）所有网格的材质名、三角面数、世界包围盒打出来，
 * 用于辨认「模型自带的蜿蜒金色回球轨道」到底是哪些几何。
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
      "--window-size=1000,700", "--user-data-dir=/tmp/chrome-dump-" + Date.now()],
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
    const rows = []
    scene.traverse((o) => {
      if (!o.isMesh || !o.geometry?.attributes?.position) return
      const pos = o.geometry.attributes.position
      const m = o.matrixWorld.elements
      let min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9]
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
        const wx = m[0] * x + m[4] * y + m[8] * z + m[12]
        const wy = m[1] * x + m[5] * y + m[9] * z + m[13]
        const wz = m[2] * x + m[6] * y + m[10] * z + m[14]
        if (wx < min[0]) min[0] = wx; if (wy < min[1]) min[1] = wy; if (wz < min[2]) min[2] = wz
        if (wx > max[0]) max[0] = wx; if (wy > max[1]) max[1] = wy; if (wz > max[2]) max[2] = wz
      }
      const mm = Array.isArray(o.material) ? o.material.map((x) => x?.name).join("|") : o.material?.name
      rows.push({
        name: o.name, mat: mm, tri: (o.geometry.index ? o.geometry.index.count : pos.count) / 3,
        min: min.map((v) => +v.toFixed(3)), max: max.map((v) => +v.toFixed(3)),
        parent: o.parent?.name,
      })
    })
    return rows
  })

  const low = out.filter((r) => Math.abs(r.min[0]) < 2.5 && Math.abs(r.min[1]) < 2.0 && r.min[2] < -0.02)
  low.sort((a, b) => a.min[0] - b.min[0])
  console.log("总计 mesh:", out.length, " 桌体附近 mesh:", low.length)
  for (const r of low) {
    console.log(
      `${(r.mat || "?").padEnd(22)} tri=${String(r.tri).padStart(5)}  x[${r.min[0]},${r.max[0]}] y[${r.min[1]},${r.max[1]}] z[${r.min[2]},${r.max[2]}]  ${r.name} <${r.parent}>`
    )
  }
  await br.close()
})().catch((e) => { console.error(e); process.exit(1) })
