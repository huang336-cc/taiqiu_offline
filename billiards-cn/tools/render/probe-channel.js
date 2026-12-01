/**
 * 探测球桌模型「桌面以下」的全部实体，找那条斜的进球通道。
 *
 * 用户反馈：球是水平飞过去的，没走侧边的斜通道。
 * 需要先搞清楚模型里到底有哪些可供球滑行的实体网格（z < -0.2），
 * 以及它们的包围盒（位置、尺寸、是否倾斜）。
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
      "--window-size=1000,760", "--user-data-dir=/tmp/chrome-ec-" + Date.now(),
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

  const info = await p.evaluate(() => {
    const c = window.container
    const sc = c.view.scene
    const out = []
    sc.updateMatrixWorld(true)
    sc.traverse((o) => {
      if (!o.isMesh || !o.geometry) return
      o.geometry.computeBoundingBox()
      const bb = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld)
      const size = { x: bb.max.x - bb.min.x, y: bb.max.y - bb.min.y, z: bb.max.z - bb.min.z }
      // 只看桌面以下有实体的
      if (bb.max.z > -0.12) return
      const mats = Array.isArray(o.material) ? o.material : [o.material]
      out.push({
        name: o.name || "(anon)",
        mat: mats.map((m) => (m && m.name) || "?").join("|"),
        v: o.geometry.attributes.position.count,
        min: [+bb.min.x.toFixed(3), +bb.min.y.toFixed(3), +bb.min.z.toFixed(3)],
        max: [+bb.max.x.toFixed(3), +bb.max.y.toFixed(3), +bb.max.z.toFixed(3)],
        size: [+size.x.toFixed(3), +size.y.toFixed(3), +size.z.toFixed(3)],
      })
    })
    // 按体积降序
    out.sort((a, b) => b.size[0] * b.size[1] * b.size[2] - a.size[0] * a.size[1] * a.size[2])
    return out
  })
  console.log("桌面以下实体网格数:", info.length)
  info.forEach((o) => {
    console.log(
      `${o.name}  [${o.mat}]  v=${o.v}\n    min=${JSON.stringify(o.min)}  max=${JSON.stringify(o.max)}  size=${JSON.stringify(o.size)}`
    )
  })
  await b.close()
  process.exit(0)
})()
