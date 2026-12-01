/**
 * 实机几何测量（不是模拟数据）：直接读取浏览器里真实 Three.js 场景对象，
 * 量出集球盘(msscorecard)、桌腿、金色轨道的**世界坐标真实顶点分布**。
 *
 * 目的：定位用户反馈的两个穿模
 *   1) 落袋球与集球盘穿模（球陷进盘底/盘壁）
 *   2) 回球路径穿过桌腿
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
      "--window-size=1400,900", "--user-data-dir=/tmp/chrome-meas-" + Date.now(),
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

  const data = await p.evaluate(() => {
    const c = globalThis.__bc.container
    const scene = c.view.scene
    const V3 = c.view.camera.camera.position.constructor

    // 收集所有网格的世界顶点
    const collect = (pred) => {
      const out = []
      scene.traverse((o) => {
        if (!o.isMesh || !o.geometry?.attributes?.position) return
        if (!pred(o)) return
        o.updateMatrixWorld(true)
        const pos = o.geometry.attributes.position
        const v = new V3()
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld)
          out.push([v.x, v.y, v.z])
        }
      })
      return out
    }

    const matName = (o) => {
      const ms = Array.isArray(o.material) ? o.material : [o.material]
      return ms.map((m) => String((m && m.name) || "")).join("|")
    }

    // 1) 集球盘：材质名 mscorecard
    const trayVerts = collect((o) => /mscorecard/i.test(matName(o)) && o.geometry.attributes.position.count > 50)
    // 2) 金色框架/斜轨道：材质.002
    const railVerts = collect((o) => /材质\.002/.test(matName(o)))
    // 3) 桌腿：BoxGeometry + 深色 0x2a2118
    const legVerts = collect((o) => {
      const ms = Array.isArray(o.material) ? o.material : [o.material]
      if (!ms.some((m) => m && m.color && m.color.getHex && m.color.getHex() === 0x2a2118)) return false
      return o.geometry.type === "BoxGeometry"
    })

    const box = (arr) => {
      if (!arr.length) return null
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9
      for (const [x, y, z] of arr) {
        if (x < x0) x0 = x; if (x > x1) x1 = x
        if (y < y0) y0 = y; if (y > y1) y1 = y
        if (z < z0) z0 = z; if (z > z1) z1 = z
      }
      const r = (n) => +n.toFixed(4)
      return { x: [r(x0), r(x1)], y: [r(y0), r(y1)], z: [r(z0), r(z1)], n: arr.length }
    }

    // 集球盘 z 分层直方图（0.01 一档），每层给 xy 范围 —— 找真实盘底与内腔
    let zhist = []
    if (trayVerts.length) {
      const zmin = Math.min(...trayVerts.map((v) => v[2]))
      const zmax = Math.max(...trayVerts.map((v) => v[2]))
      const step = 0.01
      for (let z = zmin; z <= zmax + 1e-6; z += step) {
        const layer = trayVerts.filter((v) => v[2] >= z - 1e-4 && v[2] < z + step - 1e-4)
        if (!layer.length) continue
        const b = box(layer)
        zhist.push({ z: +z.toFixed(3), n: layer.length, x: b.x, y: b.y })
      }
    }

    // 桌腿分组（按 x,y 中心聚类，每根腿单独给盒子）
    const legs = []
    const groups = new Map()
    for (const v of legVerts) {
      const k = Math.round(v[0] * 10) / 10 + "," + Math.round(v[1] * 10) / 10
      if (!groups.has(k)) groups.set(k, [])
      groups.get(k).push(v)
    }
    for (const [k, arr] of groups) {
      const b = box(arr)
      if (b && b.z[1] - b.z[0] > 0.1) legs.push({ key: k, ...b })
    }

    // 球半径与代理球逻辑里用的常量
    const ballR = c.table.balls[0].ballmesh.mesh.geometry.boundingSphere
      ? c.table.balls[0].ballmesh.mesh.geometry.boundingSphere.radius
      : null

    return {
      tray: box(trayVerts),
      trayLayers: zhist,
      rail: box(railVerts),
      legs,
      ballGeoRadius: ballR ? +ballR.toFixed(5) : null,
    }
  })

  console.log(JSON.stringify(data, null, 1))
  await br.close()
})().catch((e) => {
  console.error("FATAL", e.message)
  process.exit(2)
})
