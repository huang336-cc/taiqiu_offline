/**
 * 实机验收（v1.15.6「球走金色轨道」）：
 *  1) 真实落袋，记录引擎输出的真实球心轨迹（慢放 dt，非模拟数据）；
 *  2) 用真实三角面求交算「球底 - 金色管顶面」间隙、「球心到桌腿」距离、
 *     「球底 - 盘面」间隙；
 *  3) 出俯视叠加图：材质.002 顶点云 + 真实球轨迹，直接看球有没有沿金线走。
 */
const puppeteer = require("puppeteer-core")
const fs = require("fs")
const path = require("path")
const BASE = (() => {
  const hit = process.argv.find((a) => a.startsWith("--base="))
  return hit ? hit.split("=")[1] : "http://127.0.0.1:8190"
})()
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const waitFor = async (p, fn, budget, label) => {
  const t = Date.now()
  while (Date.now() - t < budget) { if (await p.evaluate(fn).catch(() => false)) return true; await sleep(120) }
  throw new Error("timeout " + label)
}
const arg = (k, d) => {
  const hit = process.argv.find((a) => a.startsWith(`--${k}=`))
  return hit ? hit.split("=")[1] : d
}

;(async () => {
  const tag = arg("tag", "cur")
  console.log("BASE:", BASE)
  const dir = `/workspace/verify-rail-${tag}`
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })

  const br = await puppeteer.launch({
    executablePath: "/usr/bin/chromium", headless: false, protocolTimeout: 300000,
    args: ["--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--window-size=1152,720", "--user-data-dir=/tmp/chrome-rf-" + Date.now()],
  })
  const p = await br.newPage()
  await p.setViewport({ width: 1152, height: 720, deviceScaleFactor: 1 })
  await p.goto(`${BASE}/menu.html?sharecode=I67DJCFW6E`, { waitUntil: "load", timeout: 60000 })
  await p.evaluate(() => {
    const k = "billiards_cn_settings_v1"
    let o = {}
    try { o = JSON.parse(localStorage.getItem(k) || "{}") } catch (e) {}
    o.scene = "room"
    localStorage.setItem(k, JSON.stringify(o))
  })
  await p.goto(`${BASE}/play.html?debug=1&practice&sharecode=I67DJCFW6E&_=${Date.now()}`, { waitUntil: "load", timeout: 120000 })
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
    cam.farCam.dist = 3.6
    cam.farSnap = true
    cam.forceMode(cam.farView)
    c.ballReturn.timeScale = 0.12

    // 每渲染帧采样真实 mesh 位置（不替换 update，避免被闭包绕过）
    globalThis.__trace = []
    globalThis.__traceErr = null
    setInterval(() => {
      try {
        const br = globalThis.__bc.container.ballReturn
        const list = []
        for (const a of br.anims.values()) {
          if (a.mesh && a.mesh.visible) {
            const v = a.mesh.position
            list.push([v.x, v.y, v.z, a.phase, a.t, (a.ball && a.ball.label) || "?"])
          }
        }
        if (list.length) globalThis.__trace.push(list)
      } catch (e) {
        globalThis.__traceErr = String(e && e.message)
      }
    }, 20)
  })
  await sleep(600)

  // 四个袋口各一颗，覆盖两条长边 + 两端
  await p.evaluate(() => {
    const c = globalThis.__bc.container
    const balls = c.table.balls.filter((b) => b && b.ballmesh && b.ballmesh.mesh)
    const spots = [[-1.443, 0.742], [-1.443, -0.742], [0.0, 0.79], [1.443, -0.742]]
    for (let i = 0; i < spots.length; i++) {
      const b = balls[i + 1]
      if (!b) continue
      b.pos.x = spots[i][0]
      b.pos.y = spots[i][1]
      b.state = "InPocket"
    }
  })

  for (let i = 0; i < 36; i++) {
    await sleep(880)
    await p.screenshot({ path: path.join(dir, `run-${String(i).padStart(2, "0")}.png`) })
  }
  await p.screenshot({ path: path.join(dir, "run-final.png") })

  const out = await p.evaluate(() => {
    const c = globalThis.__bc.container, scene = c.view.scene
    scene.updateMatrixWorld(true)
    const trisOf = (o) => {
      const g = o.geometry, pos = g.attributes.position, idx = g.index, m = o.matrixWorld.elements
      const V = []
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
        V.push([m[0]*x+m[4]*y+m[8]*z+m[12], m[1]*x+m[5]*y+m[9]*z+m[13], m[2]*x+m[6]*y+m[10]*z+m[14]])
      }
      const T = []
      if (idx) for (let i = 0; i < idx.count; i += 3) T.push([V[idx.getX(i)], V[idx.getX(i+1)], V[idx.getX(i+2)]])
      else for (let i = 0; i < V.length; i += 3) T.push([V[i], V[i+1], V[i+2]])
      return T
    }
    // 金色管三角面
    let railTris = [], railVerts = []
    scene.traverse((o) => {
      if (!o.isMesh || o.material?.name !== "材质.002") return
      railTris = trisOf(o)
      const pos = o.geometry.attributes.position, m = o.matrixWorld.elements
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
        railVerts.push([m[0]*x+m[4]*y+m[8]*z+m[12], m[1]*x+m[5]*y+m[9]*z+m[13], m[2]*x+m[6]*y+m[10]*z+m[14]])
      }
    })
    // 集球盘三角面
    let trayTris = []
    scene.traverse((o) => {
      if (!o.isMesh) return
      const ms = Array.isArray(o.material) ? o.material : [o.material]
      if (ms.some((mm) => /mscorecard/i.test(String((mm && mm.name) || "")))) trayTris = trayTris.concat(trisOf(o))
    })
    const hitZ = (tris, x, y, zAbove) => {
      let best = null
      for (const [a, b, cc] of tris) {
        const d = (b[1]-cc[1])*(a[0]-cc[0]) + (cc[0]-b[0])*(a[1]-cc[1])
        if (Math.abs(d) < 1e-12) continue
        const l1 = ((b[1]-cc[1])*(x-cc[0]) + (cc[0]-b[0])*(y-cc[1])) / d
        const l2 = ((cc[1]-a[1])*(x-cc[0]) + (a[0]-cc[0])*(y-cc[1])) / d
        const l3 = 1 - l1 - l2
        if (l1 < -1e-9 || l2 < -1e-9 || l3 < -1e-9) continue
        const z = l1*a[2] + l2*b[2] + l3*cc[2]
        if (zAbove !== undefined && z > zAbove) continue
        if (best === null || z > best) best = z
      }
      return best
    }
    const legs = []
    for (const leg of (c.view.tableLegs?.children || [])) {
      leg.updateMatrixWorld(true)
      let mn = [9,9,9], mx = [-9,-9,-9]
      for (const tri of trisOf(leg)) for (const v of tri) for (let k = 0; k < 3; k++) {
        if (v[k] < mn[k]) mn[k] = v[k]
        if (v[k] > mx[k]) mx[k] = v[k]
      }
      legs.push({ mn, mx })
    }
    const Rb = 0.03275
    const raw = globalThis.__trace || []
    // 按球分组（每帧一个数组，元素 [x,y,z,phase,t,label]）
    const byLabel = new Map()
    for (const frame of raw) for (const q of frame) {
      if (!byLabel.has(q[5])) byLabel.set(q[5], [])
      byLabel.get(q[5]).push(q)
    }
    const perBall = []
    const gaps = []
    for (const [label, arr] of byLabel) {
      const route = arr.filter((q) => q[3] === "route")
      if (route.length < 3) continue
      const pts = route.map((q) => [+q[0].toFixed(4), +q[1].toFixed(4), +q[2].toFixed(4)])
      // 每个球在长边段与弯段的「球底 - 管顶」间隙
      let gmin = null, gmax = null, gsum = 0, gn = 0
      for (const [x, y, z] of pts) {
        // 只取不高于球心的面：球上方的装饰框架不算轨道
        const rz = hitZ(railTris, x, y, z + 0.002)
        if (rz === null || rz < -0.48 || rz > -0.19) continue
        const g = +((z - Rb) - rz).toFixed(4)
        gaps.push(g); gsum += g; gn++
        if (gmin === null || g < gmin) gmin = g
        if (gmax === null || g > gmax) gmax = g
      }
      perBall.push({ label, frames: pts.length, gmin, gmax, gmean: gn ? +(gsum / gn).toFixed(4) : null, pts })
    }
    const allPts = perBall.map((q) => q.pts)
    // 桌腿最近距离
    let legMin = Infinity, legAt = null
    const allRoute = []
    for (const arr of perBall) for (const q of arr.pts) allRoute.push(q)
    for (const [x, y, z] of allRoute) {
      for (const { mn, mx } of legs) {
        if (z + Rb < mn[2] || z - Rb > mx[2]) continue
        const dx = Math.max(mn[0]-x, 0, x-mx[0])
        const dy = Math.max(mn[1]-y, 0, y-mx[1])
        const d = Math.hypot(dx, dy)
        if (d < legMin) { legMin = d; legAt = [x, y, z] }
      }
    }
    // 最终落点盘面间隙
    const lastFrame = (globalThis.__trace || []).slice(-1)[0] || []
    const trayGaps = lastFrame.map(([x, y, z]) => {
      const fz = hitZ(trayTris, x, y)
      return { x: +x.toFixed(3), y: +y.toFixed(3), gap: fz === null ? null : +((z - Rb) - fz).toFixed(4) }
    })

    // 俯视叠加图
    const W = 1000, H = 700
    const cv = document.createElement("canvas"); cv.width = W; cv.height = H
    const g = cv.getContext("2d")
    g.fillStyle = "#fff"; g.fillRect(0, 0, W, H)
    const xr = [-1.68, 1.6], yr = [-0.9, 0.9]
    const X = (x) => ((x - xr[0]) / (xr[1] - xr[0])) * (W - 80) + 50
    const Y = (y) => H - 60 - ((y - yr[0]) / (yr[1] - yr[0])) * (H - 100)
    g.strokeStyle = "#eee"
    for (let x = -1.6; x <= 1.6; x += 0.2) { g.beginPath(); g.moveTo(X(x), Y(0.9)); g.lineTo(X(x), Y(-0.9)); g.stroke() }
    for (let y = -0.8; y <= 0.8; y += 0.2) { g.beginPath(); g.moveTo(X(-1.68), Y(y)); g.lineTo(X(1.6), Y(y)); g.stroke() }
    // 金管顶点
    g.fillStyle = "rgba(190,140,20,0.35)"
    for (const v of railVerts) { g.beginPath(); g.arc(X(v[0]), Y(v[1]), 1.3, 0, 6.283); g.fill() }
    // 盘轮廓
    g.strokeStyle = "#888"; g.lineWidth = 2
    g.strokeRect(X(-1.637), Y(0.193), X(-1.229) - X(-1.637), Y(-0.193) - Y(0.193))
    // 轨迹（每条一色）
    const colors = ["#e00", "#06c", "#0a0", "#a0a"]
    allPts.forEach((arr, k) => {
      g.strokeStyle = colors[k % colors.length]; g.lineWidth = 2.5
      g.beginPath()
      arr.forEach((q, i) => (i ? g.lineTo(X(q[0]), Y(q[1])) : g.moveTo(X(q[0]), Y(q[1]))))
      g.stroke()
      g.fillStyle = colors[k % colors.length]
      arr.forEach((q, i) => { if (i % 6 === 0) { g.beginPath(); g.arc(X(q[0]), Y(q[1]), 2, 0, 6.283); g.fill() } })
    })
    g.fillStyle = "#000"; g.font = "15px sans-serif"
    g.fillText("俯视：金色管几何(橙点) + 真实回球轨迹(红线)", 12, 22)

    return {
      Rb, routeFrames: allRoute.length,
      gapCount: gaps.length,
      gapMin: gaps.length ? Math.min(...gaps) : null,
      gapMax: gaps.length ? Math.max(...gaps) : null,
      gapMean: gaps.length ? +(gaps.reduce((a, b) => a + b, 0) / gaps.length).toFixed(4) : null,
      traceFrames: raw.length,
      traceErr: globalThis.__traceErr,
      labels: Array.from(byLabel.keys()),
      perBall: perBall.map((q) => ({ label: q.label, frames: q.frames, gmin: q.gmin, gmax: q.gmax, gmean: q.gmean })),
      ballCount: perBall.length,
      legMin: +legMin.toFixed(4), legAt,
      trayGaps,
      plot: cv.toDataURL("image/png"),
      pathHead: allPts[0] ? allPts[0].slice(0, 4) : [],
      pathTail: allPts[0] ? allPts[0].slice(-4) : [],
    }
  })
  fs.writeFileSync(path.join(dir, "overlay.png"), Buffer.from(out.plot.split(",")[1], "base64"))
  delete out.plot
  fs.writeFileSync(path.join(dir, "result.json"), JSON.stringify(out, null, 2))
  console.log("gap", out.gapMin, "~", out.gapMax, "mean", out.gapMean, "frames", out.routeFrames, "legMin", out.legMin)
  console.log("trayGaps", JSON.stringify(out.trayGaps))
  await br.close()
})().catch(e => { console.error(e); process.exit(1) })
