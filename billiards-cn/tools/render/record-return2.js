/**
 * 实机录制 v2：把真实回球动画**慢放**（拦截 update 的 dt），
 * 逐帧截图 + 同时记录**真实球心轨迹**（引擎输出，非编造）。
 *
 * 用法: node record-return2.js --tag=before
 */
const puppeteer = require("puppeteer-core")
const fs = require("fs")
const path = require("path")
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
const arg = (k, d) => {
  const hit = process.argv.find((a) => a.startsWith(`--${k}=`))
  return hit ? hit.split("=")[1] : d
}

;(async () => {
  const tag = arg("tag", "run")
  const slow = +arg("slow", 0.05)
  const shots = +arg("shots", 70)
  const gap = +arg("gap", 260)
  const dir = `/root/.codebuddy/artifact/2f8a7d30-9c21-4f0b-1d2a-9eccfa27a000/rec-${tag}`
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })

  const br = await puppeteer.launch({
    executablePath: "/usr/bin/chromium",
    headless: false,
    protocolTimeout: 300000,
    args: [
      "--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--window-size=1152,720", "--user-data-dir=/tmp/chrome-rec2-" + Date.now(),
    ],
  })
  const p = await br.newPage()
  await p.setViewport({ width: 1152, height: 720, deviceScaleFactor: 1 })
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
  await sleep(2500)

  await p.evaluate((slow) => {
    const c = globalThis.__bc.container
    const cam = c.view.camera
    cam.farCam.yaw = -3.05
    cam.farCam.pitch = 0.30
    cam.farCam.dist = 5.4
    cam.farSnap = true
    cam.forceMode(cam.farView)

    // 拦截真实 update：dt 乘 slow 做慢放，同时记录真实球心轨迹
    const br = c.ballReturn
    const orig = br.update.bind(br)
    globalThis.__trace = []
    globalThis.__slow = slow
    br.update = (dt, balls, replay) => {
      const active = orig(dt * globalThis.__slow, balls, replay)
      // 记录所有代理球（真实 mesh 世界坐标）
      const list = []
      for (const a of br.anims.values()) {
        if (a.mesh && a.mesh.visible) {
          const v = a.mesh.position
          list.push([+v.x.toFixed(4), +v.y.toFixed(4), +v.z.toFixed(4), a.phase])
        }
      }
      if (list.length) globalThis.__trace.push(list)
      return active
    }
  }, slow)
  await sleep(900)

  // 触发落袋
  const fired = await p.evaluate(() => {
    const c = globalThis.__bc.container
    const balls = c.table.balls.filter((b) => b && b.ballmesh && b.ballmesh.mesh)
    const spots = [
      [-1.443, 0.742],
      [-1.443, -0.742],
      [0.0, 0.79],
      [0.9, -0.79],
    ]
    const used = []
    for (let i = 0; i < spots.length; i++) {
      const b = balls[i + 1]
      if (!b) continue
      b.pos.x = spots[i][0]
      b.pos.y = spots[i][1]
      b.state = "InPocket"
      used.push(b.label)
    }
    return used
  })
  console.log("落袋:", JSON.stringify(fired))

  for (let i = 0; i < shots; i++) {
    await p.screenshot({ path: path.join(dir, `f${String(i).padStart(3, "0")}.jpg`), type: "jpeg", quality: 82 })
    await sleep(gap)
  }

  const trace = await p.evaluate(() => {
    const t = globalThis.__trace || []
    return t.length
  })
  const all = await p.evaluate(() => JSON.stringify(globalThis.__trace || []))
  fs.writeFileSync(path.join(dir, "trace.json"), all)
  console.log(`截图 ${shots} 张, 轨迹帧 ${trace} -> ${dir}`)
  await br.close()
})().catch((e) => {
  console.error("FATAL", e.message)
  process.exit(2)
})
