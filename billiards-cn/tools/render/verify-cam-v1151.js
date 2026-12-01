/* v1.15.1 相机约束确定性验收：手动驱动相机方法，避开 headless rAF 1fps 时序。 */
const puppeteer = require("puppeteer-core")
const BASE = process.env.BASE || "http://127.0.0.1:8190"
const KEY = "billiards_cn_settings_v1"
const SCENES = ["room", "tea", "cell", "seed", "min"]
const results = []
const ok = (n, c, i) => { results.push({ n, c }); console.log(`${c?'PASS':'FAIL'}  ${n}  ${JSON.stringify(i===undefined?{}:i)}`) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

;(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/chromium", headless: false,
    args: ["--no-sandbox","--hide-scrollbars","--disable-dev-shm-usage","--no-zygote",
      "--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader",
      "--window-size=1280,800","--user-data-dir=/tmp/chrome-camverify1151-"+Date.now()],
  })
  const open = async (scene) => {
    const page = await browser.newPage()
    await page.setViewport({ width: 1280, height: 800 })
    await page.goto(BASE + "/menu.html", { waitUntil: "load", timeout: 60000 })
    await page.evaluate((k,s)=>{let o={};try{o=JSON.parse(localStorage.getItem(k)||"{}")}catch(e){};o.scene=s;localStorage.setItem(k,JSON.stringify(o))}, KEY, scene)
    await page.goto(BASE + "/play.html?debug=1&practice", { waitUntil: "load", timeout: 120000 })
    await page.waitForFunction(() => { const e=globalThis.__bc?.container?.view?.sceneEnv; return !!(e&&e.children&&e.children.length>0) }, { timeout: 60000 })
    await sleep(800)
    return page
  }
  const inBox = (p, b, m=0.06) => p[0]>=b.min[0]-m && p[0]<=b.max[0]+m && p[1]>=b.min[1]-m && p[1]<=b.max[1]+m

  for (const scene of SCENES) {
    const page = await open(scene)
    // farView 拉到超界，手动驱动 80 帧
    const far = await page.evaluate(() => {
      const c = globalThis.__bc.container.view.camera
      const MIN=c.constructor.FAR_ROOM_MIN, MAX=c.constructor.FAR_ROOM_MAX
      c.forceMode(c.farView)
      c.farCam.dist = c.constructor.FAR_DIST_MAX*1.5
      c.farCam.yaw = -1.2; c.farCam.pitch = 0.35
      for (let i=0;i<80;i++) c.farView(null)
      return { pos: c.camera.position.toArray(), box: { min:MIN.toArray(), max:MAX.toArray() } }
    })
    ok(`far_${scene}_不穿墙`, inBox(far.pos, far.box), { pos:far.pos.map(x=>+x.toFixed(2)) })

    // replayFreeView 拉到超界，手动驱动 80 帧
    const free = await page.evaluate(() => {
      const c = globalThis.__bc.container.view.camera
      const MIN=c.constructor.FAR_ROOM_MIN, MAX=c.constructor.FAR_ROOM_MAX
      c.forceFreeView()
      c.freeCam.dist = c.constructor.FREE_DIST_MAX*1.5
      c.freeCam.yaw = 0.9; c.freeCam.pitch = 0.35
      for (let i=0;i<120;i++) c.replayFreeView(null)
      return { pos: c.camera.position.toArray(), box: { min:MIN.toArray(), max:MAX.toArray() } }
    })
    ok(`free_${scene}_不穿墙`, inBox(free.pos, free.box), { pos:free.pos.map(x=>+x.toFixed(2)) })
    await page.close()
  }

  // 雪景：indoor=false，回放自由视角水平不受夹
  const snow = await open("snow")
  const sres = await snow.evaluate(() => {
    const c = globalThis.__bc.container.view.camera
    c.forceFreeView()
    c.freeCam.dist = c.constructor.FREE_DIST_MAX*1.5
    c.freeCam.yaw = 0.9; c.freeCam.pitch = 0.35
    for (let i=0;i<120;i++) c.replayFreeView(null)
    return { pos: c.camera.position.toArray(), indoor: c.indoorRoom }
  })
  const horiz = Math.hypot(sres.pos[0], sres.pos[1])
  ok(`snow_回放自由视角不受水平约束`, sres.indoor===false && horiz > 4.76+0.5,
    { indoor:sres.indoor, horiz:+horiz.toFixed(2), pos:sres.pos.map(x=>+x.toFixed(2)) })
  await snow.close()

  await browser.close()
  const pass = results.filter(r=>r.c).length
  console.log(`\n合计：${pass}/${results.length}`)
  process.exit(pass===results.length?0:1)
})().catch(e=>{console.error("FATAL",e.message.slice(0,300));process.exit(2)})
