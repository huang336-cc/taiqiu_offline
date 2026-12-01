/* 手动机位验证：从 −x 端低机位、注视集球盘，能否看到它 */
const puppeteer = require("puppeteer-core")
const BASE = process.env.BASE || "http://127.0.0.1:8190"
const KEY = "billiards_cn_settings_v1"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const CAMS = [
  { n:"A_lowWide",  pos:[-1.98,-0.05,-0.45], look:[0,-0.05,-0.15], fov:33 },
  { n:"B_aimTray",  pos:[-3.0,0.30,-0.30],   look:[-1.4,0,-0.47],  fov:33 },
  { n:"C_mid",      pos:[-2.55,0.45,0.50],   look:[-1.42,0.02,-0.30], fov:36 },
  { n:"D_farLow",   pos:[-4.5,-0.05,-0.45],  look:[-1.4,0,-0.47],  fov:33 },
  { n:"E_above",    pos:[-2.55,0.45,1.15],   look:[-1.42,0.02,-0.12], fov:36 },
]

;(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/chromium", headless: false,
    args: ["--no-sandbox","--hide-scrollbars","--disable-dev-shm-usage","--no-zygote",
      "--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader",
      "--window-size=1280,800","--user-data-dir=/tmp/chrome-trayman-"+Date.now()],
  })
  const page = await browser.newPage()
  await page.setViewport({ width: 1280, height: 800 })
  await page.goto(BASE + "/menu.html", { waitUntil: "load", timeout: 60000 })
  await page.evaluate((k)=>{let o={};try{o=JSON.parse(localStorage.getItem(k)||"{}")}catch(e){};o.scene="room";localStorage.setItem(k,JSON.stringify(o))}, KEY)
  await page.goto(BASE + "/play.html?debug=1&practice", { waitUntil: "load", timeout: 120000 })
  await page.waitForFunction(() => { const e=globalThis.__bc?.container?.view?.sceneEnv; return !!(e&&e.children&&e.children.length>0) }, { timeout: 60000 })
  await sleep(1200)

  for (const c of CAMS) {
    await page.evaluate((c) => {
      const cam = globalThis.__bc.container.view.camera
      cam.mode = () => {
        cam.camera.fov = c.fov
        cam.camera.updateProjectionMatrix()
        cam.camera.up.set(0,0,1)
        cam.camera.position.set(c.pos[0],c.pos[1],c.pos[2])
        cam.camera.lookAt(c.look[0],c.look[1],c.look[2])
      }
    }, c)
    await sleep(600)
    await page.screenshot({ path: `/workspace/trayman-${c.n}.png` })
    console.log("shot", c.n)
  }
  await browser.close()
})().catch(e=>{console.error("FATAL",e.message.slice(0,400));process.exit(2)})
