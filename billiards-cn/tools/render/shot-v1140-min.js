/**
 * v1.14.0：「极简」场景出图（线上）—— 低角度看球桌 + 米墙 + 木地板 + 吊灯。
 */
const puppeteer = require("puppeteer-core")
const HOST = "https://a7b9dc0cd0da80587.app.workbuddy.host"
const SC = "?sharecode=I67DJCFW6E"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const waitFor = async (p, fn, b, l) => {
  const t = Date.now()
  while (Date.now() - t < b) {
    if (await p.evaluate(fn).catch(() => false)) return true
    await sleep(150)
  }
  throw new Error("timeout " + l)
}

;(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/chromium",
    headless: "new",
    protocolTimeout: 240000,
    args: [
      "--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--ozone-platform=headless", "--use-gl=angle", "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader", "--in-process-gpu", "--disable-gpu-sandbox",
      "--window-size=1000,720", "--user-data-dir=/tmp/chrome-min2-" + Date.now(),
    ],
    env: { ...process.env, DISPLAY: "" },
  })
  const p = await browser.newPage()
  try {
    await p.goto(`${HOST}/${SC}`, { waitUntil: "domcontentloaded", timeout: 120000 })
    await sleep(600)
    await p.evaluate(() => {
      const k = "billiards_cn_settings_v1"
      const v = JSON.parse(localStorage.getItem(k) || "{}")
      v.scene = "min"
      localStorage.setItem(k, JSON.stringify(v))
    })
    await p.goto(`${HOST}/play.html?bot=ClawBreak`, { waitUntil: "domcontentloaded", timeout: 150000 })
    await waitFor(p, () => { const c = document.querySelector("#viewP1 canvas"); return !!(c && c.width > 0) }, 120000, "canvas")
    await waitFor(p, () => {
      const c = window.container
      return !!(c && c.table && c.table.cue && c.table.cue.aimInputs && !c.table.cue.aimInputs.isDisabled())
    }, 180000, "aim")
    await sleep(3500)

    const info = await p.evaluate(() => {
      const c = window.container
      let env = null, n = 0
      c.view.scene.traverse((o) => {
        if (/PoolEnv_(min|Root_min)/.test(o.name || "")) env = o.name
        if (o.isMesh) {
          let cur = o, inEnv = false
          while (cur) { if (/PoolEnv_min|PoolEnvRoot_min/.test(cur.name || "")) { inEnv = true; break } cur = cur.parent }
          if (inEnv) n++
        }
      })
      return { env, envMeshes: n, scene: c.settings?.scene }
    })
    console.log("场景:", JSON.stringify(info))

    await p.evaluate(() => {
      const c = window.container
      const cam = c.view.camera
      cam.mode = () => {
        cam.camera.fov = 42
        cam.camera.updateProjectionMatrix()
        cam.camera.up.set(0, 0, 1)
        cam.camera.position.set(2.15, -2.35, 1.62)
        cam.camera.lookAt(0, 0.15, 0.05)
      }
    })
    await sleep(900)
    await p.screenshot({ path: "/tmp/v1140_min_scene.png" })
    console.log("出图: /tmp/v1140_min_scene.png")
    await browser.close()
    process.exit(0)
  } catch (e) {
    console.error("异常:", e.message)
    await browser.close()
    process.exit(2)
  }
})()
