/**
 * 诊断：集球盘真实包围盒 vs 回球代理球最终落点。
 * 输出两者世界坐标，判断「球没落进盘里」差在哪一维。
 */
const puppeteer = require("puppeteer-core")
const BASE = "http://127.0.0.1:8161"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const waitFor = async (p, fn, b, l) => {
  const t = Date.now()
  while (Date.now() - t < b) {
    if (await p.evaluate(fn).catch(() => false)) return true
    await sleep(100)
  }
  throw new Error("timeout " + l)
}

;(async () => {
  const br = await puppeteer.launch({
    executablePath: "/usr/bin/chromium",
    headless: "new",
    protocolTimeout: 240000,
    args: [
      "--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--ozone-platform=headless", "--use-gl=angle", "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader", "--in-process-gpu", "--disable-gpu-sandbox",
      "--window-size=1000,720", "--user-data-dir=/tmp/chrome-trayprobe-" + Date.now(),
    ],
    env: { ...process.env, DISPLAY: "" },
  })
  const p = await br.newPage()
  try {
    await p.goto(`${BASE}/play.html?bot=ClawBreak`, { waitUntil: "domcontentloaded", timeout: 120000 })
    await waitFor(p, () => { const c = document.querySelector("#viewP1 canvas"); return !!(c && c.width > 0) }, 90000, "canvas")
    await waitFor(p, () => {
      const c = window.container
      return !!(c && c.table && c.table.cue && c.table.cue.aimInputs && !c.table.cue.aimInputs.isDisabled())
    }, 150000, "aim")
    await sleep(2000)

    const info = await p.evaluate(() => {
      const c = window.container
      const sc = c.view.scene
      const out = { tray: [], others: [] }
      const v = new c.table.balls[0].pos.constructor()
      sc.updateMatrixWorld(true)
      sc.traverse((o) => {
        if (!o.isMesh) return
        const mats = Array.isArray(o.material) ? o.material : [o.material]
        const names = mats.map((m) => String((m && m.name) || "")).join(",")
        if (!/mscorecard|材质\.002|材质\.005|Cn9ft_Albedo/i.test(names)) return
        o.geometry.computeBoundingBox()
        const bb = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld)
        out.tray.push({
          name: o.name,
          mat: names,
          verts: o.geometry.attributes.position.count,
          min: [+bb.min.x.toFixed(3), +bb.min.y.toFixed(3), +bb.min.z.toFixed(3)],
          max: [+bb.max.x.toFixed(3), +bb.max.y.toFixed(3), +bb.max.z.toFixed(3)],
        })
      })
      return out
    })
    console.log("== 相关网格世界包围盒 ==")
    info.tray.forEach((t) => console.log(`  ${t.name.padEnd(12)} mat=${t.mat.padEnd(16)} v=${String(t.verts).padEnd(5)} min=${t.min} max=${t.max}`))

    // 打进 6 颗球
    const potted = await p.evaluate(() => {
      const t = window.container.table
      const R = t.balls[0].ballmesh.mesh.geometry.parameters.radius
      const PX = 43 * R + 1.6 * R, PY = 21 * R + 1.6 * R
      const centres = [[-PX, PY], [PX, -PY], [0, PY], [0, -PY], [PX, PY], [-PX, -PY]]
      const ids = [2, 3, 5, 6, 7, 8]
      const STEP = 1 / 512
      centres.forEach((c, i) => {
        const b = t.balls.find((x) => x.id === ids[i])
        if (!b) return
        b.pos.set(c[0], c[1], 0)
        b.vel.set(0, 0.02, 0)
        for (let k = 0; k < 400; k++) { try { t.advance(STEP) } catch (e) { break } }
        t.updateBallMesh(STEP)
      })
      return t.balls.filter((b) => b.state === "InPocket").map((b) => b.id)
    })
    console.log("  已落袋:", JSON.stringify(potted))
    await sleep(9000)

    const proxies = await p.evaluate(() => {
      const c = window.container
      const g = c.view.scene.getObjectByName("BallReturn")
      const v = new c.table.balls[0].pos.constructor()
      const list = []
      if (g) {
        g.updateMatrixWorld(true)
        g.traverse((o) => {
          if (!o.isMesh) return
          o.getWorldPosition(v)
          list.push([+v.x.toFixed(3), +v.y.toFixed(3), +v.z.toFixed(3)])
        })
      }
      return list
    })
    console.log("== 回球代理球最终世界坐标 ==")
    proxies.forEach((q, i) => console.log(`  #${i} ${q}`))
    await br.close()
  } catch (e) {
    console.error("异常:", e.message)
    await br.close()
    process.exit(2)
  }
})()
