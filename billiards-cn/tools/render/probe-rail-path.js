/**
 * 实机测量：把金色轨道当成实体几何来"走"。
 *
 * 对每个 x，在 y∈[0.02,0.86] 上以 5mm 步长向下打竖直线，
 * 记录所有命中面（z 最高者即该处轨道顶面），得到 (x, y, z) 采样，
 * 用来还原轨道的真实蜿蜒中心线。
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
      "--window-size=1000,700", "--user-data-dir=/tmp/chrome-path-" + Date.now()],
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
    const tris = []
    scene.traverse((o) => {
      if (!o.isMesh || !o.geometry?.attributes?.position) return
      if (o.material?.name !== "材质.002") return
      const pos = o.geometry.attributes.position
      const idx = o.geometry.index
      const m = o.matrixWorld.elements
      const vs = []
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
        vs.push([
          m[0] * x + m[4] * y + m[8] * z + m[12],
          m[1] * x + m[5] * y + m[9] * z + m[13],
          m[2] * x + m[6] * y + m[10] * z + m[14],
        ])
      }
      if (idx) for (let i = 0; i < idx.count; i += 3) tris.push([vs[idx.getX(i)], vs[idx.getX(i + 1)], vs[idx.getX(i + 2)]])
      else for (let i = 0; i < vs.length; i += 3) tris.push([vs[i], vs[i + 1], vs[i + 2]])
    })

    // x 方向分桶剪枝：每个桶只保留跨越该 x 的三角形
    const X0 = -1.6, XS = 0.02, NB = Math.ceil((1.6 - X0) / XS) + 2
    const bins = Array.from({ length: NB }, () => [])
    for (const t of tris) {
      const xmin = Math.min(t[0][0], t[1][0], t[2][0])
      const xmax = Math.max(t[0][0], t[1][0], t[2][0])
      const i0 = Math.max(0, Math.floor((xmin - X0) / XS))
      const i1 = Math.min(NB - 1, Math.floor((xmax - X0) / XS))
      for (let i = i0; i <= i1; i++) bins[i].push(t)
    }
    // 竖直线命中：返回所有交点 z 的降序（只取 y>0 半区）
    const hits = (x, y) => {
      const zs = []
      const bi = Math.max(0, Math.min(NB - 1, Math.floor((x - X0) / XS)))
      for (const [a, b, cc] of bins[bi]) {
        const d = (b[1] - cc[1]) * (a[0] - cc[0]) + (cc[0] - b[0]) * (a[1] - cc[1])
        if (Math.abs(d) < 1e-12) continue
        const l1 = ((b[1] - cc[1]) * (x - cc[0]) + (cc[0] - b[0]) * (y - cc[1])) / d
        const l2 = ((cc[1] - a[1]) * (x - cc[0]) + (a[0] - cc[0]) * (y - cc[1])) / d
        const l3 = 1 - l1 - l2
        if (l1 < -1e-9 || l2 < -1e-9 || l3 < -1e-9) continue
        zs.push(l1 * a[2] + l2 * b[2] + l3 * cc[2])
      }
      return zs.sort((p, q) => q - p)
    }

    const rows = []
    for (let x = -1.56; x <= 1.5; x += 0.02) {
      const cols = []
      for (let y = 0.02; y <= 0.86; y += 0.005) {
        const zs = hits(x, y)
        if (!zs.length) continue
        cols.push({ y: +y.toFixed(3), z: +zs[0].toFixed(3), n: zs.length })
      }
      rows.push({ x: +x.toFixed(2), cols })
    }
    return rows
  })

  // 每 5cm 打印一次：该 x 上命中的 y 区间 + 最高点的 y/z
  console.log("x      命中y区间        最高点(y,z)   同列线条数")
  for (const r of out) {
    if (!r.cols.length) { console.log(`${String(r.x).padStart(6)}   —`); continue }
    const ys = r.cols.map((v) => v.y)
    const top = r.cols.reduce((a, b) => (b.z > a.z ? b : a))
    if (Math.abs((r.x * 100) % 5) < 0.01) {
      console.log(
        `${String(r.x).padStart(6)}  [${ys[0].toFixed(2)}, ${ys[ys.length - 1].toFixed(2)}]  (${top.y.toFixed(3)}, ${top.z.toFixed(3)})  n=${top.n}`
      )
    }
  }
  // 完整 CSV 写盘供拟合
  const fs = require("fs")
  const lines = ["x,y_top,z_top,y_min,y_max,n"]
  for (const r of out) {
    if (!r.cols.length) continue
    const top = r.cols.reduce((a, b) => (b.z > a.z ? b : a))
    lines.push([r.x, top.y, top.z, r.cols[0].y, r.cols[r.cols.length - 1].y, top.n].join(","))
  }
  fs.writeFileSync("/tmp/rail-path.csv", lines.join("\n"))
  console.log("\nCSV -> /tmp/rail-path.csv 行数", lines.length - 1)
  await br.close()
})().catch((e) => { console.error(e); process.exit(1) })
