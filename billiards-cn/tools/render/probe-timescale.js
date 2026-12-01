const puppeteer = require("puppeteer-core")
const BASE = "http://127.0.0.1:8190"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const waitFor = async (p, fn, budget, label) => {
  const t = Date.now()
  while (Date.now() - t < budget) { if (await p.evaluate(fn).catch(() => false)) return true; await sleep(120) }
  throw new Error("timeout " + label)
}
;(async () => {
  const br = await puppeteer.launch({ executablePath: "/usr/bin/chromium", headless: false, protocolTimeout: 300000,
    args: ["--no-sandbox","--hide-scrollbars","--disable-dev-shm-usage","--no-zygote","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--window-size=720,450","--user-data-dir=/tmp/chrome-ts-"+Date.now()] })
  const p = await br.newPage()
  await p.goto(`${BASE}/menu.html`, { waitUntil: "load", timeout: 60000 })
  await p.evaluate(() => { const k="billiards_cn_settings_v1"; let o={}; try{o=JSON.parse(localStorage.getItem(k)||"{}")}catch(e){}; o.scene="room"; localStorage.setItem(k,JSON.stringify(o)) })
  await p.goto(`${BASE}/play.html?debug=1&practice`, { waitUntil: "load", timeout: 120000 })
  await waitFor(p, () => { const c=globalThis.__bc?.container; return !!(c&&c.view?.scene&&c.view?.sceneEnv?.children?.length>0) }, 90000, "scene")
  await sleep(2000)
  const set = await p.evaluate(() => {
    const c = globalThis.__bc.container
    c.ballReturn.timeScale = 0.12
    return { has: !!c.ballReturn, ts: c.ballReturn.timeScale, keys: Object.keys(c.ballReturn).slice(0,8) }
  })
  console.log("set:", JSON.stringify(set))
  await p.evaluate(() => {
    const c = globalThis.__bc.container
    const b = c.table.balls.filter(q=>q&&q.ballmesh&&q.ballmesh.mesh)[1]
    b.pos.x = -1.443; b.pos.y = 0.742; b.state = "InPocket"
  })
  for (let i = 0; i < 10; i++) {
    await sleep(700)
    const r = await p.evaluate(() => {
      const br = globalThis.__bc.container.ballReturn
      const arr = []
      for (const a of br.anims.values()) arr.push([a.phase, +a.t.toFixed(2), +a.mesh.position.x.toFixed(2), +a.mesh.position.y.toFixed(2)])
      return { ts: br.timeScale, arr }
    })
    console.log(i, JSON.stringify(r))
  }
  await br.close()
})().catch(e=>{console.error(e);process.exit(1)})
