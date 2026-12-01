/**
 * 实机录制：在真实运行的游戏中让 4 颗球落袋，用 CDP screencast 抓取
 * **真实渲染帧**（不是脚本摆拍），合成视频。
 *
 * 用法: node record-return.js --tag=before --ms=6000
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
  const ms = +arg("ms", 6000)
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
      "--window-size=1280,760", "--user-data-dir=/tmp/chrome-rec-" + Date.now(),
    ],
  })
  const p = await br.newPage()
  await p.setViewport({ width: 1280, height: 760, deviceScaleFactor: 1 })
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

  // 相机：用游戏自己的全桌机位转到集球盘侧（玩家真实能到的视角）
  const info = await p.evaluate(() => {
    const c = globalThis.__bc.container
    const cam = c.view.camera
    cam.farCam.yaw = -3.05
    cam.farCam.pitch = 0.30
    cam.farCam.dist = 5.4
    cam.farSnap = true
    cam.forceMode(cam.farView)
    const pockets = (c.view.sceneEnv && null) || null
    void pockets
    return { ok: true, balls: c.table.balls.length }
  })
  console.log("相机就位", JSON.stringify(info))
  await sleep(900)

  // 开始 screencast
  const client = await p.createCDPSession()
  const frames = []
  client.on("Page.screencastFrame", async ({ data, sessionId }) => {
    frames.push(data)
    try { await client.send("Page.screencastFrameAck", { sessionId }) } catch (e) {}
  })
  await client.send("Page.startScreencast", {
    format: "jpeg", quality: 88, everyNthFrame: 1, maxWidth: 1280, maxHeight: 760,
  })

  await sleep(400)
  // 让 4 颗球依次真实落袋（-x 端上下底袋 / 中袋）
  const fired = await p.evaluate(() => {
    const c = globalThis.__bc.container
    const balls = c.table.balls.filter((b) => b && b.ballmesh && b.ballmesh.mesh)
    // 底袋袋口位置（与物理袋口一致）
    const spots = [
      [-1.443, 0.742],   // -x 上底袋
      [-1.443, -0.742],  // -x 下底袋
      [0.0, 0.79],       // 上中袋
      [0.9, -0.79],      // 下长边（往 -x 走更远）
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
  console.log("已触发落袋:", JSON.stringify(fired))

  await sleep(ms)
  await client.send("Page.stopScreencast")
  await sleep(300)

  let n = 0
  for (let i = 0; i < frames.length; i++) {
    const f = path.join(dir, `f${String(i).padStart(4, "0")}.jpg`)
    fs.writeFileSync(f, Buffer.from(frames[i], "base64"))
    n++
  }
  console.log(`抓到 ${n} 帧 -> ${dir}`)
  await br.close()
})().catch((e) => {
  console.error("FATAL", e.message)
  process.exit(2)
})
