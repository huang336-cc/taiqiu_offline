/**
 * 诊断：真实集球盘内部形状 —— 球停在哪一层才「看得见且在里面」。
 * 把 3 颗代理球分别摆在不同 z，在同一机位出图对比。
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
      "--window-size=1000,760", "--user-data-dir=/tmp/chrome-trayz-" + Date.now(),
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

    // 顶部是否有封盖：统计 z 接近 max 的顶点占比
    const shape = await p.evaluate(() => {
      const c = window.container
      let target = null
      c.view.scene.traverse((o) => {
        if (!o.isMesh) return
        const mats = Array.isArray(o.material) ? o.material : [o.material]
        if (!mats.some((m) => /mscorecard/i.test(String((m && m.name) || "")))) return
        if ((o.geometry.attributes.position.count ?? 0) > 50) target = o
      })
      if (!target) return null
      const pos = target.geometry.attributes.position
      const n = pos.count
      let zmin = Infinity, zmax = -Infinity
      for (let i = 0; i < n; i++) { const z = pos.getZ(i); if (z < zmin) zmin = z; if (z > zmax) zmax = z }
      // 用局部 z（未变换）也可能不是 z 向上，改用世界坐标
      target.updateMatrixWorld(true)
      const m = target.matrixWorld
      const zs = []
      for (let i = 0; i < n; i++) {
        const v = { x: pos.getX(i), y: pos.getY(i), z: pos.getZ(i) }
        const wz = m.elements[2] * v.x + m.elements[6] * v.y + m.elements[10] * v.z + m.elements[14]
        zs.push(wz)
      }
      const wmin = Math.min(...zs), wmax = Math.max(...zs)
      const nearTop = zs.filter((z) => z > wmax - 0.004).length
      const nearBot = zs.filter((z) => z < wmin + 0.004).length
      return { n, wmin: +wmin.toFixed(4), wmax: +wmax.toFixed(4), nearTop, nearBot }
    })
    console.log("集球盘形状:", JSON.stringify(shape))

    const place = async (z, name) => {
      await p.evaluate((z) => {
        const c = window.container
        const sc = c.view.scene
        for (let i = 0; i < 3; i++) {
          const old = sc.getObjectByName("probe" + i)
          if (old) sc.remove(old)
        }
        const src = c.table.balls[0].ballmesh.mesh
        for (let i = 0; i < 3; i++) {
          const mesh = src.clone()
          mesh.visible = true
          mesh.position.set(-1.433, (i - 1) * 0.075, z)
          mesh.name = "probe" + i
          sc.add(mesh)
        }
        const cam = c.view.camera
        cam.mode = () => {
          cam.camera.fov = 40
          cam.camera.updateProjectionMatrix()
          cam.camera.up.set(0, 0, 1)
          cam.camera.position.set(-2.35, 0.75, 0.55)
          cam.camera.lookAt(-1.43, 0, -0.45)
        }
      }, z)
      await sleep(700)
      await p.screenshot({ path: name })
      console.log("  出图", name, "z=", z)
    }

    await place(-0.5543, "/tmp/trayz_floor.png")
    await place(-0.42, "/tmp/trayz_old.png")
    await place(-0.36, "/tmp/trayz_rim.png")
    await br.close()
  } catch (e) {
    console.error("异常:", e.message)
    await br.close()
    process.exit(2)
  }
})()
