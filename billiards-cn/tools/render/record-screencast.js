/**
 * 用 CDP screencast 录制真实回球过程（浏览器主动推送帧，不阻塞主线程，
 * 避免 screenshot 卡住渲染导致动画"跳帧跑完"）。
 * 输出：/workspace/rail-cast/frames/*.jpg + 合成 mp4
 */
const puppeteer = require("puppeteer-core")
const fs = require("fs")
const path = require("path")
const BASE = "http://127.0.0.1:8190"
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
  const tag = arg("tag", "run")
  const slow = +arg("slow", 0.25)
  const dir = `/workspace/rail-cast-${tag}`
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(path.join(dir, "frames"), { recursive: true })

  const br = await puppeteer.launch({
    executablePath: "/usr/bin/chromium", headless: false, protocolTimeout: 300000,
    args: ["--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--window-size=640,400", "--user-data-dir=/tmp/chrome-cast-" + Date.now()],
  })
  const p = await br.newPage()
  await p.setViewport({ width: 640, height: 400, deviceScaleFactor: 1 })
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
  await sleep(2200)

  await p.evaluate((slow) => {
    const c = globalThis.__bc.container
    // SwiftShader 纯 CPU 渲染：关阴影、降像素比，把帧率提到能录出连续帧
    const r = c.view.renderer
    if (r) {
      r.shadowMap.enabled = false
      r.setPixelRatio(0.75)
      r.setSize(window.innerWidth, window.innerHeight)
    }
    const cam = c.view.camera
    // 正对 −x 端：能看到长边管、桌腿、端部外鼓与落球口
    cam.mode = () => {
      const k = cam.camera
      k.fov = 40
      k.updateProjectionMatrix()
      k.up.set(0, 0, 1)
      k.position.set(-2.62, 0.55, 0.02)
      k.lookAt(-1.38, 0.08, -0.40)
    }
    c.ballReturn.timeScale = slow
  }, slow)
  await sleep(800)

  const client = await p.createCDPSession()
  let n = 0
  const saved = []
  client.on("Page.screencastFrame", async (ev) => {
    const f = path.join(dir, "frames", `f${String(n).padStart(5, "0")}.jpg`)
    n++
    saved.push(f)
    fs.writeFileSync(f, Buffer.from(ev.data, "base64"))
    try { await client.send("Page.screencastFrameAck", { sessionId: ev.sessionId }) } catch (e) {}
  })
  await client.send("Page.startScreencast", { format: "jpeg", quality: 85, maxWidth: 640, maxHeight: 400, everyNthFrame: 1 })
  await sleep(500)

  // 四球分别从四个袋口落袋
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

  // 等所有球进 tray 并停住（最多 90s）
  let done = 0
  for (let i = 0; i < 120; i++) {
    await sleep(800)
    const st = await p.evaluate(() => {
      const br = globalThis.__bc.container.ballReturn
      const arr = []
      for (const a of br.anims.values()) arr.push([a.phase, +a.t.toFixed(2)])
      return arr
    })
    if (st.length && st.every((q) => q[0] === "tray")) { done++; if (done >= 3) break }
  }
  await sleep(1500)
  await client.send("Page.stopScreencast")
  await sleep(500)
  console.log("frames", n)
  await br.close()
})().catch(e => { console.error(e); process.exit(1) })
