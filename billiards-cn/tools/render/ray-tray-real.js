/**
 * 实机几何测量（纯三角形求交，不依赖 THREE.Raycaster）：
 * 直接读取页面里真实 mesh 的顶点/索引，算「集球盘」的真实盘面高度场与内壁，
 * 以及桌腿的真实世界包围盒。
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
    executablePath: "/usr/bin/chromium",
    headless: false,
    protocolTimeout: 300000,
    args: [
      "--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--window-size=1400,900", "--user-data-dir=/tmp/chrome-ray2-" + Date.now(),
    ],
  })
  const p = await br.newPage()
  await p.setViewport({ width: 1400, height: 900 })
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

    // 取某个 mesh 的世界三角形集合
    const trisOf = (o) => {
      const g = o.geometry
      const pos = g.attributes.position
      const idx = g.index
      const m = o.matrixWorld.elements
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
      if (idx) {
        for (let i = 0; i < idx.count; i += 3) tri.push([verts[idx.getX(i)], verts[idx.getX(i + 1)], verts[idx.getX(i + 2)]])
      } else {
        for (let i = 0; i < verts.length; i += 3) tri.push([verts[i], verts[i + 1], verts[i + 2]])
      }
      return tri
    }

    const trayMeshes = []
    scene.traverse((o) => {
      if (!o.isMesh) return
      const ms = Array.isArray(o.material) ? o.material : [o.material]
      if (ms.some((mm) => /mscorecard/i.test(String((mm && mm.name) || "")))) trayMeshes.push(o)
    })
    let tris = []
    let trayTriCount = []
    for (const m of trayMeshes) {
      const t = trisOf(m)
      trayTriCount.push(t.length)
      tris = tris.concat(t)
    }

    // 竖直射线：(x,y) 处与所有三角形求交，返回最高 z
    const hitZ = (x, y) => {
      let best = null
      for (const [a, b, cc] of tris) {
        // 2D 重心坐标判断 (x,y) 是否在三角形投影内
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

    // 高度场
    const grid = []
    for (let x = -1.62; x <= -1.2399; x += 0.02) {
      const row = []
      for (let y = -0.18; y <= 0.1801; y += 0.03) row.push(hitZ(x, y))
      grid.push({ x: +x.toFixed(3), z: row.map((v) => (v === null ? null : +v.toFixed(4))) })
    }

    // 球心高度 z 处，从盘中心向四方向找最近的面（水平射线求交距离）
    const zBall = -0.5866 + 0.03275
    const horiz = (dx, dy) => {
      let best = null
      // Möller–Trumbore：从盘中心水平方向打射线
      const P0 = [-1.433, 0, zBall]
      for (const [a, b, cc] of tris) {
        const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
        const e2 = [cc[0] - a[0], cc[1] - a[1], cc[2] - a[2]]
        const dir = [dx, dy, 0]
        const pv = [dir[1] * e2[2] - dir[2] * e2[1], dir[2] * e2[0] - dir[0] * e2[2], dir[0] * e2[1] - dir[1] * e2[0]]
        const det = e1[0] * pv[0] + e1[1] * pv[1] + e1[2] * pv[2]
        if (Math.abs(det) < 1e-12) continue
        const inv = 1 / det
        const tv = [P0[0] - a[0], P0[1] - a[1], P0[2] - a[2]]
        const uu = (tv[0] * pv[0] + tv[1] * pv[1] + tv[2] * pv[2]) * inv
        if (uu < 0 || uu > 1) continue
        const qv = [tv[1] * e1[2] - tv[2] * e1[1], tv[2] * e1[0] - tv[0] * e1[2], tv[0] * e1[1] - tv[1] * e1[0]]
        const vv = (dir[0] * qv[0] + dir[1] * qv[1] + dir[2] * qv[2]) * inv
        if (vv < 0 || uu + vv > 1) continue
        const tt = (e2[0] * qv[0] + e2[1] * qv[1] + e2[2] * qv[2]) * inv
        if (tt > 1e-6 && (best === null || tt < best)) best = tt
      }
      return best
    }
    const wall = {
      px: horiz(1, 0), nx: horiz(-1, 0), py: horiz(0, 1), ny: horiz(0, -1),
    }

    // 桌腿包围盒
    const legs = []
    const lg = c.view.tableLegs
    if (lg) {
      for (const leg of lg.children) {
        leg.updateMatrixWorld(true)
        const t = trisOf(leg)
        let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]
        for (const tri of t) for (const v of tri) for (let k = 0; k < 3; k++) {
          if (v[k] < mn[k]) mn[k] = v[k]
          if (v[k] > mx[k]) mx[k] = v[k]
        }
        legs.push({
          pos: leg.position.toArray().map((v) => +v.toFixed(4)),
          min: mn.map((v) => +v.toFixed(4)),
          max: mx.map((v) => +v.toFixed(4)),
        })
      }
    }

    return {
      trayMeshCount: trayMeshes.length,
      trayTriCount,
      grid,
      wall: Object.fromEntries(Object.entries(wall).map(([k, v]) => [k, v === null ? null : +v.toFixed(4)])),
      zBall: +zBall.toFixed(4),
      legs,
    }
  })

  console.log("集球盘 mesh 数:", out.trayMeshCount, "三角面:", out.trayTriCount.join("/"))
  console.log("球心 z =", out.zBall, " 四向内壁距离:", JSON.stringify(out.wall))
  console.log("\n桌腿（世界包围盒）:")
  for (const l of out.legs) console.log(`  pos=${JSON.stringify(l.pos)} min=${JSON.stringify(l.min)} max=${JSON.stringify(l.max)}`)
  const ys = []
  for (let y = -0.18; y <= 0.1801; y += 0.03) ys.push(+y.toFixed(2))
  console.log("\n盘面高度场 z(x,y)  [行=x, 列=y, — = 无面]")
  console.log("  x\\y " + ys.map((v) => String(v).padStart(8)).join(""))
  for (const r of out.grid) {
    console.log(" " + String(r.x).padStart(5) + " " + r.z.map((v) => (v === null ? "   —   " : v.toFixed(3).padStart(8))).join(""))
  }
  await br.close()
})().catch((e) => {
  console.error("FATAL", e.message)
  process.exit(2)
})
