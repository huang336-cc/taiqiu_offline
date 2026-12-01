/* 诊断：v1.15.1 各封闭场景里，集球盘(mscorecard 实体盘)是否可见/在视锥内 */
const puppeteer = require("puppeteer-core")
const BASE = process.env.BASE || "http://127.0.0.1:8190"
const KEY = "billiards_cn_settings_v1"
const SCENES = (process.env.SCENES || "room,tea,cell,seed,min").split(",")
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

;(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/chromium", headless: false,
    args: ["--no-sandbox","--hide-scrollbars","--disable-dev-shm-usage","--no-zygote",
      "--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader",
      "--window-size=1280,800","--user-data-dir=/tmp/chrome-traydiag-"+Date.now()],
  })
  for (const scene of SCENES) {
    const page = await browser.newPage()
    await page.setViewport({ width: 1280, height: 800 })
    await page.goto(BASE + "/menu.html", { waitUntil: "load", timeout: 60000 })
    await page.evaluate((k,s)=>{let o={};try{o=JSON.parse(localStorage.getItem(k)||"{}")}catch(e){};o.scene=s;localStorage.setItem(k,JSON.stringify(o))}, KEY, scene)
    await page.goto(BASE + "/play.html?debug=1&practice", { waitUntil: "load", timeout: 120000 })
    try {
      await page.waitForFunction(() => { const e=globalThis.__bc?.container?.view?.sceneEnv; return !!(e&&e.children&&e.children.length>0) }, { timeout: 60000 })
    } catch(e){ console.log(scene,"timeout env"); await page.close(); continue }
    await sleep(1000)

    // 找集球盘 mesh：mscorecard 材质且顶点数>50；记录它的世界位置/包围盒/可见性
    const trayInfo = await page.evaluate(() => {
      const c = globalThis.__bc.container
      const THREE = globalThis.THREE || c.view?.THREE
      const found = []
      c.view.scene.traverse((o) => {
        if (!o.isMesh) return
        const mats = Array.isArray(o.material) ? o.material : [o.material]
        if (mats.some((m) => /mscorecard/i.test(String((m && m.name) || "")))) {
          const cnt = o.geometry?.attributes?.position?.count ?? 0
          if (cnt > 50) {
            o.updateWorldMatrix(true, false)
            const wp = new (o.position.constructor)()
            o.getWorldPosition(wp)
            // 世界包围盒
            let box
            try { const g = o.geometry; if(!g.boundingBox) g.computeBoundingBox(); box = g.boundingBox.clone().applyMatrix4(o.matrixWorld) } catch(e){}
            found.push({ name:o.name||"(mscorecard)", verts:cnt, visible:o.visible,
              wp:[+wp.x.toFixed(3),+wp.y.toFixed(3),+wp.z.toFixed(3)],
              box: box ? {min:[+box.min.x.toFixed(2),+box.min.y.toFixed(2),+box.min.z.toFixed(2)],max:[+box.max.x.toFixed(2),+box.max.y.toFixed(2),+box.max.z.toFixed(2)]} : null })
          }
        }
      })
      return found
    })

    // 默认视角截图
    await sleep(600)
    await page.screenshot({ path: `/workspace/traydiag-${scene}-default.png` })
    // 全桌机位
    await page.evaluate(() => { const c=globalThis.__bc.container.view.camera; c.forceMode(c.farView) })
    await sleep(1000)
    await page.screenshot({ path: `/workspace/traydiag-${scene}-far.png` })
    await page.close()
    console.log(scene, JSON.stringify(trayInfo))
  }
  await browser.close()
})().catch(e=>{console.error("FATAL",e.message.slice(0,400));process.exit(2)})
