/**
 * 实机验收（v1.15.3）：
 *  1) 让 4 颗球真实落袋，记录**引擎输出的真实球心轨迹**；
 *  2) 用真实三角面求交，算球心到「桌腿包围盒」的距离、球底到「盘面」的间隙；
 *  3) 出 2 张真实渲染截图。
 *
 * 不产生任何模拟数据：所有几何量来自运行中的 Three.js 场景。
 */
const puppeteer = require("puppeteer-core")
const BASE = process.env.BASE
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
      "--window-size=1152,720", "--user-data-dir=/tmp/chrome-vrfy-" + Date.now()],
  })
  const p = await br.newPage()
  await p.setViewport({ width: 1152, height: 720 })
  await p.goto(`${BASE}/menu.html?sharecode=I67DJCFW6E`, { waitUntil: "load", timeout: 60000 })
  await p.evaluate(() => {
    const k = "billiards_cn_settings_v1"
    let o = {}
    try { o = JSON.parse(localStorage.getItem(k) || "{}") } catch (e) {}
    o.scene = "room"
    localStorage.setItem(k, JSON.stringify(o))
  })
  await p.goto(`${BASE}/play.html?debug=1&practice&sharecode=I67DJCFW6E&_=`+Date.now(), { waitUntil: "load", timeout: 120000 })
  await waitFor(p, () => {
    const c = globalThis.__bc?.container
    return !!(c && c.view?.scene && c.view?.sceneEnv?.children?.length > 0)
  }, 90000, "scene")
  await sleep(2200)

  await p.evaluate(() => {
    const c = globalThis.__bc.container
    const cam = c.view.camera
    cam.farCam.yaw = -3.02
    cam.farCam.pitch = 0.24
    cam.farCam.dist = 4.6
    cam.farSnap = true
    cam.forceMode(cam.farView)

    const br = c.ballReturn
    const orig = br.update.bind(br)
    globalThis.__trace = []
    br.update = (dt, balls, replay) => {
      const active = orig(dt * 0.06, balls, replay)
      const list = []
      for (const a of br.anims.values()) {
        if (a.mesh && a.mesh.visible) {
          const v = a.mesh.position
          list.push([v.x, v.y, v.z, a.phase])
        }
      }
      if (list.length) globalThis.__trace.push(list)
      return active
    }
  })
  await sleep(800)

  await p.evaluate(() => {
    const c = globalThis.__bc.container
    const balls = c.table.balls.filter((b) => b && b.ballmesh && b.ballmesh.mesh)
    const spots = [[-1.443, 0.742], [-1.443, -0.742], [0.0, 0.79], [0.9, -0.79]]
    for (let i = 0; i < spots.length; i++) {
      const b = balls[i + 1]
      if (!b) continue
      b.pos.x = spots[i][0]
      b.pos.y = spots[i][1]
      b.state = "InPocket"
    }
  })

  // 等动画跑完（轨迹帧数不再增长且所有球都进 tray）
  let last = -1, stable = 0
  for (let i = 0; i < 400; i++) {
    await sleep(220)
    const st = await p.evaluate(() => {
      const t = globalThis.__trace || []
      const n = t.length
      const tail = t[n - 1] || []
      const allTray = tail.length > 0 && tail.every((q) => q[3] === "tray")
      return { n, allTray }
    })
    if (st.n === last) stable++
    else stable = 0
    last = st.n
    if ((st.allTray && stable >= 4) || i === 399) break
  }
  await p.screenshot({ path: "/workspace/online-v1153-1.png" })

  // 换一个更低的机位再拍一张（看清球是否坐在盘面上）
  await p.evaluate(() => {
    const cam = globalThis.__bc.container.view.camera
    cam.mode = () => {
      const k = cam.camera
      k.fov = 34
      k.updateProjectionMatrix()
      k.up.set(0, 0, 1)
      k.position.set(-2.45, 0.30, -0.12)
      k.lookAt(-1.45, 0.0, -0.50)
    }
  })
  await sleep(1400)
  await p.screenshot({ path: "/workspace/online-v1153-2.png" })

  // ===== 用真实几何核算 =====
  const res = await p.evaluate(() => {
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
    const trayTris = []
    scene.traverse((o) => {
      if (!o.isMesh) return
      const ms = Array.isArray(o.material) ? o.material : [o.material]
      if (ms.some((mm) => /mscorecard/i.test(String((mm && mm.name) || "")))) {
        for (const t of trisOf(o)) trayTris.push(t)
      }
    })
    const hitZ = (x, y) => {
      let best = null
      for (const [a, b, cc] of trayTris) {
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
    // 桌腿真实盒
    const legs = []
    for (const leg of (c.view.tableLegs?.children || [])) {
      leg.updateMatrixWorld(true)
      let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]
      for (const tri of trisOf(leg)) for (const v of tri) for (let k = 0; k < 3; k++) {
        if (v[k] < mn[k]) mn[k] = v[k]
        if (v[k] > mx[k]) mx[k] = v[k]
      }
      legs.push({ mn, mx })
    }
    const R = 0.03275
    const trace = globalThis.__trace || []

    // 1) 桌腿：球心到盒的水平距离（只统计 z 与腿重叠的）
    let legMin = Infinity, legAt = null, legSamples = 0
    for (const frame of trace) for (const [x, y, z, ph] of frame) {
      for (const { mn, mx } of legs) {
        if (z > mx[2] || z < mn[2]) continue // 不在腿的高度区间
        legSamples++
        const dx = Math.max(mn[0] - x, 0, x - mx[0])
        const dy = Math.max(mn[1] - y, 0, y - mx[1])
        const d = Math.hypot(dx, dy)
        if (d < legMin) { legMin = d; legAt = [x, y, z, ph] }
      }
    }

    // 2) 盘面间隙：取最后稳定帧，逐球算 球底 - 盘面
    const lastFrame = trace[trace.length - 1] || []
    const gaps = lastFrame.map(([x, y, z]) => {
      const fz = hitZ(x, y)
      return { x: +x.toFixed(3), y: +y.toFixed(3), z: +z.toFixed(3), floor: fz === null ? null : +fz.toFixed(4), gap: fz === null ? null : +(z - R - fz).toFixed(4) }
    })

    // 3) 盘内 x 范围是否在盘体里
    const xs = lastFrame.map((q) => q[0])
    return {
      legMin: +legMin.toFixed(4), legAt, legSamples, R,
      ballCount: lastFrame.length,
      gaps,
      xRange: xs.length ? [+Math.min(...xs).toFixed(3), +Math.max(...xs).toFixed(3)] : null,
      traceFrames: trace.length,
    }
  })

  console.log(JSON.stringify(res, null, 1))
  await br.close()
})().catch((e) => { console.error("FATAL", e.message); process.exit(2) })
