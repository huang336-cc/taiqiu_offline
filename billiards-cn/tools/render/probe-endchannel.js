/**
 * v1.14.2 探测：球桌 −x 端（集球盘 + 金色框架/通道）的真实几何
 *
 * 目的：回球动画被用户吐槽「平移飞过去集球盘，没按轨道通道走」。
 * 现有路径在 x=-1.335 就结束长边滑行、斜线横跨 0.6m 进盘 —— 需要知道
 * 端部到底有没有一段横向通道、它的 x / y / z 范围是多少，才能把路径贴着它走。
 */
const puppeteer = require("puppeteer-core")
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const CHROME = "/usr/bin/chromium"
const BASE = "http://127.0.0.1:8161"

;(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: "new",
    protocolTimeout: 200000,
    args: [
      "--no-sandbox", "--disable-dev-shm-usage", "--no-zygote",
      "--ozone-platform=headless", "--use-gl=angle", "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader", "--in-process-gpu",
      "--window-size=1000,780", "--user-data-dir=/tmp/chrome-pe2-" + Date.now(),
    ],
    env: { ...process.env, DISPLAY: "" },
  })
  const p = await browser.newPage()
  p.on("pageerror", (e) => console.log("ERR", String(e).slice(0, 200)))
  await p.goto(`${BASE}/play.html?bot=ClawBreak`, { waitUntil: "domcontentloaded", timeout: 120000 })

  const waitFor = async (fn, budget, label) => {
    const t = Date.now()
    while (Date.now() - t < budget) {
      if (await p.evaluate(fn).catch(() => false)) return true
      await sleep(200)
    }
    throw new Error("timeout " + label)
  }
  await waitFor(() => {
    const c = document.querySelector("#viewP1 canvas")
    return !!(c && c.width > 0)
  }, 90000, "canvas")
  await waitFor(() => {
    const c = window.container
    return !!(c && c.table && c.table.balls && c.table.balls.length)
  }, 150000, "table")
  await sleep(2600)

  const info = await p.evaluate(() => {
    const c = window.container
    const sc = c.view.scene
    const out = []

    sc.traverse((o) => {
      if (!o.isMesh) return
      const mats = Array.isArray(o.material) ? o.material : [o.material]
      const mname = mats.map((m) => String((m && m.name) || "")).join("|")
      o.updateWorldMatrix(true, false)
      o.geometry.computeBoundingBox()
      const bb = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld)
      const min = bb.min
      const max = bb.max
      // 只关心桌底（z 低于 -0.12）或端部（x < -1.05）
      if (max.x > -1.05 && min.z > -0.12) return
      if (!Number.isFinite(min.x)) return
      out.push({
        name: o.name || "(anon)",
        mat: mname,
        vtx: o.geometry?.attributes?.position?.count ?? 0,
        min: [+min.x.toFixed(3), +min.y.toFixed(3), +min.z.toFixed(3)],
        max: [+max.x.toFixed(3), +max.y.toFixed(3), +max.z.toFixed(3)],
      })
    })
    out.sort((a, b) => a.min[0] - b.min[0] || a.min[2] - b.min[2])
    return {
      count: out.length,
      list: out,
      R: c.table.balls[0].ballmesh.mesh.geometry.parameters.radius,
      tableX: 43 * c.table.balls[0].ballmesh.mesh.geometry.parameters.radius,
    }
  })

  console.log("R =", info.R.toFixed(5), " tableX =", info.tableX.toFixed(4), " meshes:", info.count)
  info.list.forEach((m) => {
    console.log(
      `  ${m.name.padEnd(22)} ${m.mat.padEnd(26)} v=${String(m.vtx).padStart(5)}  ` +
      `x[${m.min[0]},${m.max[0]}]  y[${m.min[1]},${m.max[1]}]  z[${m.min[2]},${m.max[2]}]`
    )
  })

  // 端部俯视 + 侧视出图，方便目视确认通道走向
  await p.evaluate(() => {
    const cam = window.container.view.camera
    cam.forceMode && cam.forceMode("free")
    const c3 = cam.camera
    c3.fov = 34
    c3.updateProjectionMatrix()
    c3.up.set(0, 0, 1)
    c3.position.set(-3.05, 0.02, 0.02)
    c3.lookAt(-1.4, 0, -0.30)
  })
  await sleep(900)
  await p.screenshot({ path: "/tmp/endchannel_side.png" })

  await p.evaluate(() => {
    const c3 = window.container.view.camera.camera
    c3.position.set(-1.42, -1.05, -1.35)
    c3.up.set(0, 1, 0)
    c3.lookAt(-1.42, 0.05, -0.30)
  })
  await sleep(700)
  await p.screenshot({ path: "/tmp/endchannel_under.png" })

  await browser.close()
  process.exit(0)
})().catch(async (e) => {
  console.error("异常:", e.message)
  process.exit(2)
})
