/* v1.15.2 确定性断言：集球盘注视权重的连续性 / 回放门控 / 户外无 NaN / farSnap 重入 */
const puppeteer = require("puppeteer-core")
const BASE = process.env.BASE || "http://127.0.0.1:8190"
const KEY = "billiards_cn_settings_v1"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let pass = 0, fail = 0
const ok = (n, c, i) => { c ? pass++ : fail++; console.log(`${c?'PASS':'FAIL'}  ${n}  ${JSON.stringify(i??{})}`) }

;(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/chromium", headless: false,
    args: ["--no-sandbox","--hide-scrollbars","--disable-dev-shm-usage","--no-zygote",
      "--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader",
      "--window-size=1280,800","--user-data-dir=/tmp/chrome-trayaim-"+Date.now()],
  })
  const open = async (scene) => {
    const p = await browser.newPage()
    await p.setViewport({ width: 1280, height: 800 })
    await p.goto(BASE + "/menu.html", { waitUntil: "load", timeout: 60000 })
    await p.evaluate((k,s)=>{let o={};try{o=JSON.parse(localStorage.getItem(k)||"{}")}catch(e){};o.scene=s;localStorage.setItem(k,JSON.stringify(o))}, KEY, scene)
    await p.goto(BASE + "/play.html?debug=1&practice", { waitUntil: "load", timeout: 120000 })
    await p.waitForFunction(() => { const e=globalThis.__bc?.container?.view?.sceneEnv; return !!(e&&e.children&&e.children.length>0) }, { timeout: 60000 })
    await sleep(800)
    return p
  }

  // A. 权重连续性：yaw 从 -0.5 扫到 -3.5，lookTarget 逐帧变化 < 0.05
  const p = await open("room")
  const cont = await p.evaluate(() => {
    const c = globalThis.__bc.container.view.camera
    c.forceMode(c.farView)
    c.farCam.pitch = 0.25; c.farCam.dist = 6
    let prev = null, maxJump = 0, minW = 1, maxW = 0
    for (let yaw = -0.5; yaw >= -3.5; yaw -= 0.01) {
      c.farCam.yaw = yaw
      c.farSnap = true
      c.farView(null)
      const lt = c.lookTarget
      if (prev) {
        const d = Math.max(Math.abs(lt.x-prev[0]), Math.abs(lt.y-prev[1]), Math.abs(lt.z-prev[2]))
        if (d > maxJump) maxJump = d
      }
      prev = [lt.x, lt.y, lt.z]
      const w = c.trayAimWeight()
      if (w < minW) minW = w; if (w > maxW) maxW = w
    }
    return { maxJump:+maxJump.toFixed(4), minW:+minW.toFixed(3), maxW:+maxW.toFixed(3) }
  })
  ok("权重连续_无跳变", cont.maxJump < 0.05 && cont.minW === 0 && cont.maxW === 1, cont)

  // B. farSnap 重入：切到 topView 再回 farView，同 yaw 下 lookTarget 一致
  const reentry = await p.evaluate(() => {
    const c = globalThis.__bc.container.view.camera
    c.farCam.yaw = -2.8; c.farCam.pitch = 0.25; c.farCam.dist = 6
    c.farSnap = true; c.forceMode(c.farView); c.farView(null)
    const a = c.lookTarget.toArray()
    c.forceMode(c.topView); for(let i=0;i<5;i++) c.topView(null)
    c.farSnap = true; c.forceMode(c.farView); c.farView(null)
    const b = c.lookTarget.toArray()
    return { a:a.map(x=>+x.toFixed(3)), b:b.map(x=>+x.toFixed(3)),
      same: a.every((v,i)=>Math.abs(v-b[i])<0.02) }
  })
  ok("farSnap重入_注视点一致", reentry.same, reentry)
  await p.close()

  // C. 回放门控：replayMode=true 时 w=0、lookTarget 锁球桌
  const p2 = await open("room")
  const replay = await p2.evaluate(() => {
    const c = globalThis.__bc.container.view.camera
    c.setReplayMode(true)
    c.farCam.yaw = -3.0; c.farCam.pitch = 0.25; c.farCam.dist = 6
    c.farSnap = true; c.forceMode(c.farView)
    for(let i=0;i<10;i++) c.farView(null)
    const lt = c.lookTarget.toArray()
    return { w:c.trayAimWeight(), look:lt.map(x=>+x.toFixed(3)) }
  })
  ok("回放门控_w为0且锁球桌", replay.w === 0 && Math.abs(replay.look[0]) < 0.05 && Math.abs(replay.look[2]+0.15) < 0.05, replay)
  await p2.close()

  // D. 户外场景 snow：转向 -x 后 lookTarget 收敛到锚点、无 NaN
  const p3 = await open("snow")
  const snow = await p3.evaluate(() => {
    const c = globalThis.__bc.container.view.camera
    c.farCam.yaw = -3.0; c.farCam.pitch = 0.25; c.farCam.dist = 6
    c.farSnap = true; c.forceMode(c.farView)
    for(let i=0;i<30;i++) c.farView(null)
    const lt = c.lookTarget.toArray()
    const finite = lt.every(Number.isFinite)
    const nearAnchor = Math.abs(lt[0]+1.433)<0.08 && Math.abs(lt[2]+0.30)<0.08
    return { ceilingZ:c.ceilingZ, look:lt.map(x=>+x.toFixed(3)), finite, nearAnchor }
  })
  ok("户外snow_收敛锚点无NaN", snow.finite && snow.nearAnchor, snow)
  await p3.close()

  await browser.close()
  console.log(`\n合计：${pass}/${pass+fail}`)
  if (fail > 0) process.exit(1)
})().catch(e=>{console.error("FATAL",e.message.slice(0,500));process.exit(2)})
