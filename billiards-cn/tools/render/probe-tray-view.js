/* v1.15.2 验收：全桌机位转到集球盘(-x端)侧、拉低/拉远时，集球盘中心是否入视锥。
 * 同时验证注视权重 w 的 yaw 门控与默认首屏零改动。 */
const puppeteer = require("puppeteer-core")
const BASE = process.env.BASE || "http://127.0.0.1:8190"
const KEY = "billiards_cn_settings_v1"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const TRAY = [-1.433, 0, -0.47] // 集球盘中心世界坐标

;(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/chromium", headless: false,
    args: ["--no-sandbox","--hide-scrollbars","--disable-dev-shm-usage","--no-zygote",
      "--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader",
      "--window-size=1280,800","--user-data-dir=/tmp/chrome-trayview-"+Date.now()],
  })
  const page = await browser.newPage()
  await page.setViewport({ width: 1280, height: 800 })
  await page.goto(BASE + "/menu.html", { waitUntil: "load", timeout: 60000 })
  await page.evaluate((k)=>{let o={};try{o=JSON.parse(localStorage.getItem(k)||"{}")}catch(e){};o.scene="room";localStorage.setItem(k,JSON.stringify(o))}, KEY)
  await page.goto(BASE + "/play.html?debug=1&practice", { waitUntil: "load", timeout: 120000 })
  await page.waitForFunction(() => { const e=globalThis.__bc?.container?.view?.sceneEnv; return !!(e&&e.children&&e.children.length>0) }, { timeout: 60000 })
  await sleep(1000)

  // 真实夹限内的俯角；yaw 覆盖默认到 -x 端；dist 覆盖近/中/远
  const yaws = { default: -0.8726, y1_8: -1.8, y2_2: -2.2, y2_6: -2.6, minusX: -3.0 }
  const pitches = [0.18, 0.25, 0.35, 0.52]
  const dists = [4.2, 6, 9]

  let pass = 0, fail = 0
  for (const [yawName, yaw] of Object.entries(yaws)) {
    for (const pitch of pitches) {
      for (const dist of dists) {
        const r = await page.evaluate((yaw, pitch, dist, TRAY) => {
          const c = globalThis.__bc.container.view.camera
          c.farCam.yaw = yaw
          c.farCam.pitch = pitch
          c.farCam.dist = dist
          c.farSnap = true
          c.forceMode(c.farView)
          const cam = c.camera
          cam.updateMatrixWorld(true)
          const V = cam.position.constructor
          const p = new V(TRAY[0], TRAY[1], TRAY[2])
          p.project(cam) // NDC
          const inFrustum = p.x >= -1 && p.x <= 1 && p.y >= -1 && p.y <= 1 && p.z >= -1 && p.z <= 1
          return {
            w: +c.trayAimWeight().toFixed(3),
            look: c.lookTarget.toArray().map(x=>+x.toFixed(2)),
            camPos: cam.position.toArray().map(x=>+x.toFixed(2)),
            trayNDC: [+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2)],
            inFrustum,
          }
        }, yaw, pitch, dist, TRAY)

        // 断言：yaw 到 -x 端(|yaw|>=2.2)、拉低(pitch<=0.25)时盘必须入视锥；
        //       默认 yaw 时 w 必须为 0（首屏零改动）
        const isTraySide = Math.abs(yaw) >= 2.2
        const want = isTraySide && pitch <= 0.25
        const defaultZeroW = yawName === "default" && r.w === 0
        const ok = want ? r.inFrustum : (yawName === "default" ? defaultZeroW : true)
        if (ok) pass++; else fail++
        const tag = `${yawName}_p${pitch}_d${dist}`.replace(/\./g,'x')
        // 关键组合截图留证：-x端 拉低 中/远 两档
        if ((yawName === "minusX" || yawName === "y2_6") && pitch === 0.18 && (dist === 4.2 || dist === 9)) {
          await sleep(250)
          await page.screenshot({ path: `/workspace/trayview2-${tag}.png` })
        }
        console.log(`${ok?'PASS':'FAIL'}  ${tag}  w=${r.w} look=${JSON.stringify(r.look)} ndc=${JSON.stringify(r.trayNDC)} in=${r.inFrustum}`)
      }
    }
  }
  console.log(`\n合计：${pass}/${pass+fail}`)
  await browser.close()
  if (fail > 0) process.exit(1)
})().catch(e=>{console.error("FATAL",e.message.slice(0,400));process.exit(2)})
