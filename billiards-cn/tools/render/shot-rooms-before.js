/* 改造前取证：封闭场景 farView（全桌机位）与自由视角截图 */
const puppeteer = require("puppeteer-core")
const BASE = process.env.BASE || "http://127.0.0.1:8190"
const KEY = "billiards_cn_settings_v1"
const SCENES = (process.env.SCENES || "room,tea,cell,seed,min").split(",")

;(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/chromium", headless: false,
    args: ["--no-sandbox","--hide-scrollbars","--disable-dev-shm-usage","--no-zygote",
      "--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader",
      "--window-size=1280,800","--user-data-dir=/tmp/chrome-shotbefore-"+Date.now()],
  })
  for (const scene of SCENES) {
    const page = await browser.newPage()
    await page.setViewport({ width: 1280, height: 800 })
    await page.goto(BASE + "/menu.html", { waitUntil: "load", timeout: 60000 })
    await page.evaluate((k,s)=>{let o={};try{o=JSON.parse(localStorage.getItem(k)||"{}")}catch(e){};o.scene=s;localStorage.setItem(k,JSON.stringify(o))}, KEY, scene)
    await page.goto(BASE + "/play.html?debug=1&practice", { waitUntil: "load", timeout: 120000 })
    try {
      await page.waitForFunction(() => { const e=globalThis.__bc?.container?.view?.sceneEnv; return !!(e&&e.children&&e.children.length>0) }, { timeout: 60000 })
    } catch(e){ console.log(scene,"timeout"); await page.close(); continue }
    await new Promise(r=>setTimeout(r,1200))
    // farView
    await page.evaluate(() => { const c=globalThis.__bc.container.view.camera; c.forceMode(c.farView) })
    await new Promise(r=>setTimeout(r,1200))
    await page.screenshot({ path: `/workspace/before-${scene}-far.png` })
    // 拉远到最大
    await page.evaluate(() => { const c=globalThis.__bc.container.view.camera; c.zoomFarBy(3) })
    await new Promise(r=>setTimeout(r,1200))
    await page.screenshot({ path: `/workspace/before-${scene}-farzoom.png` })
    const info = await page.evaluate(() => {
      const c=globalThis.__bc.container.view.camera
      return { pos:c.camera.position.toArray().map(x=>+x.toFixed(2)), dist:c.farCam.dist.toFixed(2), fov:c.camera.fov.toFixed(1) }
    })
    console.log(scene, JSON.stringify(info))
    await page.close()
  }
  await browser.close()
})().catch(e=>{console.error("FATAL",e.message.slice(0,300));process.exit(2)})
