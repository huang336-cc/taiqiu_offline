/**
 * 分析 材质.002（金色框架+轨道）的几何分布：
 * 按 x 分桶，统计每个桶内 y / z 的范围，判断轨道是否倾斜、端部如何收口。
 */
const puppeteer = require("puppeteer-core")
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

;(async () => {
  const b = await puppeteer.launch({
    executablePath: "/usr/bin/chromium",
    headless: "new",
    protocolTimeout: 180000,
    args: [
      "--no-sandbox", "--disable-dev-shm-usage", "--no-zygote",
      "--ozone-platform=headless", "--use-gl=angle", "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader", "--in-process-gpu",
      "--window-size=1000,760", "--user-data-dir=/tmp/chrome-eg-" + Date.now(),
    ],
    env: { ...process.env, DISPLAY: "" },
  })
  const p = await b.newPage()
  await p.goto("http://127.0.0.1:8161/play.html?bot=ClawBreak", {
    waitUntil: "domcontentloaded", timeout: 120000,
  })
  const w = async (fn, t) => {
    const s = Date.now()
    while (Date.now() - s < t) {
      if (await p.evaluate(fn).catch(() => 0)) return 1
      await sleep(200)
    }
    return 0
  }
  await w(() => { const c = document.querySelector("#viewP1 canvas"); return !!(c && c.width > 0) }, 90000)
  await w(() => {
    const c = window.container
    return !!(c && c.table && c.table.balls && c.table.balls.length > 3)
  }, 150000)
  await sleep(2500)

  const data = await p.evaluate(() => {
    const c = window.container
    const sc = c.view.scene
    sc.updateMatrixWorld(true)
    let target = null
    sc.traverse((o) => {
      if (!o.isMesh || !o.geometry) return
      const mats = Array.isArray(o.material) ? o.material : [o.material]
      if (mats.some((m) => /^材质\.002$/.test((m && m.name) || ""))) target = o
    })
    if (!target) return null
    const pos = target.geometry.attributes.position
    const v = new (pos.array.constructor === Float32Array ? Object : Object)()
    const out = []
    const m = target.matrixWorld
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
      // 手动乘矩阵（不用 THREE 依赖）
      const e = m.elements
      const wx = e[0] * x + e[4] * y + e[8] * z + e[12]
      const wy = e[1] * x + e[5] * y + e[9] * z + e[13]
      const wz = e[2] * x + e[6] * y + e[10] * z + e[14]
      out.push([+wx.toFixed(4), +wy.toFixed(4), +wz.toFixed(4)])
    }
    return out
  })
  if (!data) { console.log("未找到 材质.002 网格"); await b.close(); process.exit(1) }

  console.log("顶点数", data.length)

  // 只看 y > 0 那一侧（另一侧对称）
  const posSide = data.filter((d) => d[1] > 0)
  // 按 x 分桶 24 个
  const x0 = -1.52, x1 = 1.50
  const N = 26
  const buckets = Array.from({ length: N }, () => ({ n: 0, ymin: 9, ymax: -9, zmin: 9, zmax: -9 }))
  posSide.forEach(([x, y, z]) => {
    const k = Math.min(N - 1, Math.max(0, Math.floor(((x - x0) / (x1 - x0)) * N)))
    const b2 = buckets[k]
    b2.n++
    b2.ymin = Math.min(b2.ymin, y); b2.ymax = Math.max(b2.ymax, y)
    b2.zmin = Math.min(b2.zmin, z); b2.zmax = Math.max(b2.zmax, z)
  })
  console.log("\n=== 材质.002（y>0 侧）按 x 分桶 ===")
  console.log("xRange            n    y[min,max]          z[min,max]")
  buckets.forEach((b2, i) => {
    if (!b2.n) return
    const xa = (x0 + ((x1 - x0) * i) / N).toFixed(3)
    const xb = (x0 + ((x1 - x0) * (i + 1)) / N).toFixed(3)
    console.log(
      `[${xa}, ${xb}]  ${String(b2.n).padStart(4)}  [${b2.ymin.toFixed(3)}, ${b2.ymax.toFixed(3)}]   [${b2.zmin.toFixed(3)}, ${b2.zmax.toFixed(3)}]`
    )
  })

  // 端部区域（x < -1.30）的顶点：看 y-z 剖面
  const end = data.filter((d) => d[0] < -1.30)
  console.log("\n=== 端部 x<-1.30 顶点（y>0 侧）按 y 分桶 ===")
  const ys = end.filter((d) => d[1] > -0.05)
  const ysB = Array.from({ length: 16 }, () => ({ n: 0, zmin: 9, zmax: -9, xmin: 9, xmax: -9 }))
  ys.forEach(([x, y, z]) => {
    const k = Math.min(15, Math.max(0, Math.floor(((y - 0) / 0.80) * 16)))
    const bb = ysB[k]
    bb.n++
    bb.zmin = Math.min(bb.zmin, z); bb.zmax = Math.max(bb.zmax, z)
    bb.xmin = Math.min(bb.xmin, x); bb.xmax = Math.max(bb.xmax, x)
  })
  ysB.forEach((bb, i) => {
    if (!bb.n) return
    console.log(
      `y[${((i * 0.80) / 16).toFixed(3)}, ${(((i + 1) * 0.80) / 16).toFixed(3)}]  n=${String(bb.n).padStart(4)}  x[${bb.xmin.toFixed(3)}, ${bb.xmax.toFixed(3)}]  z[${bb.zmin.toFixed(3)}, ${bb.zmax.toFixed(3)}]`
    )
  })

  require("fs").writeFileSync("/tmp/channel_verts.json", JSON.stringify(data))
  console.log("\n顶点已导出 /tmp/channel_verts.json")
  await b.close()
  process.exit(0)
})()
