/**
 * 回放最终视觉验收：真实交互 + 截图 + HUD 真实文本。
 * 覆盖：拖动进度条同步、倍速按钮、俯视按钮、进球点点击、自由视角手势。
 */
const puppeteer = require("puppeteer-core")
const fs = require("fs")
const BASE = "http://127.0.0.1:8160"
const CHROME = "/usr/bin/chromium"
const DIR = "/tmp/replay-final"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const errors = []
async function waitFor(page, fn, budget, label) {
  const t0 = Date.now()
  while (Date.now() - t0 < budget) {
    if (await page.evaluate(fn).catch(() => false)) return true
    await sleep(80)
  }
  throw new Error("timeout: " + label)
}
;(async () => {
  fs.mkdirSync(DIR, { recursive: true })
  const b = await puppeteer.launch({
    executablePath: CHROME, headless: "new", protocolTimeout: 60000,
    args: ["--no-sandbox","--hide-scrollbars","--disable-dev-shm-usage","--no-zygote",
      "--ozone-platform=headless","--use-gl=angle","--use-angle=swiftshader",
      "--enable-unsafe-swiftshader","--in-process-gpu","--disable-gpu-sandbox",
      "--window-size=393,851","--user-data-dir=/tmp/chrome-final-"+Date.now()],
    env: { ...process.env, DISPLAY: "" },
  })
  const p = await b.newPage()
  p.on("pageerror", (e) => { errors.push(String(e)); console.log("  [pageerror]", String(e).slice(0,140)) })
  try {
    // 造局
    console.log("== 造局 ==")
    await p.goto(`${BASE}/play.html?bot=ClawBreak`, { waitUntil: "domcontentloaded", timeout: 120000 })
    await waitFor(p, () => {
      const c = document.querySelector("#viewP1 canvas"); const l = document.getElementById("view3dLoading")
      return !!(c && c.width>0) && (!l || getComputedStyle(l).display==="none")
    }, 90000, "canvas")
    await waitFor(p, () => {
      const c = window.container
      return !!(c && c.table && c.table.cue && c.table.cue.aimInputs && !c.table.cue.aimInputs.isDisabled())
    }, 150000, "aim")
    const powers = [0.75,0.6,0.7,0.55,0.65,0.72]
    for (let k=0;k<powers.length;k++) {
      const ready = await waitFor(p, () => {
        const c=window.container, ctrl=c&&c.controller
        if(!ctrl) return false
        if(ctrl.name==="PlaceBall"){document.getElementById("cueHit")?.click();return false}
        return typeof ctrl.playShot==="function"
      },45000,"shot"+k).catch(()=>false)
      if(!ready) break
      await sleep(250)
      await p.evaluate((k,pw)=>{const c=window.container;c.table.cue.setAimAngle(0.25+k*0.2,c.table);c.table.cue.setPower(pw);c.controller=c.controller.playShot()},k,powers[k])
      await waitFor(p,()=>window.container.controller?.name!=="PlayShot",60000,"done"+k).catch(()=>{})
      await sleep(600)
    }
    const compressed = await p.evaluate(()=>window.container.recorder.getWholeGameCompressed())
    console.log("  回放数据", compressed.length, "字节")

    // 进回放
    console.log("== 进回放 ==")
    const id = "final_"+Date.now()
    await p.evaluate((id,c)=>{try{sessionStorage.setItem("bcr:"+id,c)}catch(e){};location.href=`play.html?replayId=${encodeURIComponent(id)}&ruletype=nineball`},id,compressed)
    await waitFor(p,()=>!!document.querySelector("#viewP1 canvas")?.width,90000,"rcanvas")
    await waitFor(p,()=>window.container?.controller?.name==="Replay",60000,"rctrl")
    await sleep(1000)

    const hud = () => p.evaluate(()=>({p1:document.getElementById("p1Score")?.textContent,p2:document.getElementById("p2Score")?.textContent}))
    const state = () => p.evaluate(()=>{
      const r=window.container.controller,pl=r.player,tl=r.timeline
      return {frac:pl.fraction, paused:pl.paused, speed:pl.speedLabel,
        topBtn:document.getElementById("replayTopBtn")?.textContent,
        speedBtn:document.getElementById("replaySpeedBtn")?.textContent,
        snaps:document.querySelectorAll("#replaySeekSnaps .replay-snap").length,
        camMode:window.container.view.camera.mode===window.container.view.camera.topView?"top":
                window.container.view.camera.mode===window.container.view.camera.replayFreeView?"free":
                window.container.view.camera.mode===window.container.view.camera.farView?"far":"other"}
    })

    console.log("== 初始状态 ==")
    console.log("  ", JSON.stringify(await state()))

    // 1) 真实拖动进度条：用鼠标在 seek 条上按下-移动-松开
    console.log("== 需求3：真实拖动进度条，球位/比分实时同步 ==")
    const seekBox = await p.evaluate(()=>{
      const el=document.getElementById("replaySeek"); const r=el.getBoundingClientRect()
      return {x:r.x,y:r.y,w:r.width,h:r.height}
    })
    for (const ratio of [0.2, 0.5, 0.8, 0.35]) {
      const x = seekBox.x + seekBox.w*ratio
      const y = seekBox.y + seekBox.h/2
      await p.mouse.move(seekBox.x+2, y)
      await p.mouse.down()
      await p.mouse.move(x, y, {steps:8})
      await p.mouse.up()
      await sleep(250)
      const s = await state()
      const h = await hud()
      console.log(`  拖到 ${(ratio*100).toFixed(0)}%: frac=${s.frac.toFixed(3)} paused=${s.paused} HUD=${h.p1}:${h.p2}`)
      await p.screenshot({path:`${DIR}/drag_${Math.round(ratio*100)}.png`})
    }

    // 2) 倍速按钮
    console.log("== 需求1：倍速按钮 ==")
    const speedSeq = []
    for (let i=0;i<3;i++) {
      await p.evaluate(()=>document.getElementById("replaySpeedBtn")?.click())
      await sleep(120)
      speedSeq.push((await state()).speed)
    }
    console.log("  点击循环:", speedSeq.join(" → "))
    await p.screenshot({path:`${DIR}/speed.png`})

    // 3) 俯视按钮
    console.log("== 需求2：俯视按钮 ==")
    const camBefore = (await state()).camMode
    await p.evaluate(()=>document.getElementById("replayTopBtn")?.click())
    await sleep(400)
    const camTop = (await state()).camMode
    await p.screenshot({path:`${DIR}/top.png`})
    await p.evaluate(()=>document.getElementById("replayTopBtn")?.click())
    await sleep(400)
    const camBack = (await state()).camMode
    console.log(`  视角: ${camBefore} → 点俯视 → ${camTop} → 再点 → ${camBack}`)

    // 4) 进球点点击
    console.log("== 需求3：进球点点击跳转 ==")
    const snapInfo = await p.evaluate(()=>{
      const el=document.querySelector("#replaySeekSnaps .replay-snap")
      if(!el) return {none:true}
      const before=window.container.controller.player.fraction
      el.click()
      return {none:false, before, after:window.container.controller.player.fraction,
        paused:window.container.controller.player.paused}
    })
    console.log("  ", JSON.stringify(snapInfo))

    // 5) 自由视角手势（真实拖拽 canvas）
    console.log("== 需求2：自由视角旋转/缩放手势 ==")
    await p.evaluate(()=>document.getElementById("replayTopBtn")?.click()) // 确保回自由视角? 视状态
    await sleep(200)
    const camState0 = await p.evaluate(()=>{const c=window.container.view.camera;return {mode:c.mode===c.replayFreeView?"free":"other",yaw:c.freeCam.yaw,dist:c.freeCam.dist}})
    const cvBox = await p.evaluate(()=>{const el=document.querySelector("#viewP1 canvas");const r=el.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})
    await p.mouse.move(cvBox.x+cvBox.w/2, cvBox.y+cvBox.h/2)
    await p.mouse.down()
    await p.mouse.move(cvBox.x+cvBox.w/2+120, cvBox.y+cvBox.h/2+40, {steps:10})
    await p.mouse.up()
    await sleep(300)
    const camState1 = await p.evaluate(()=>{const c=window.container.view.camera;return {yaw:c.freeCam.yaw,dist:c.freeCam.dist}})
    console.log(`  旋转前 yaw=${camState0.yaw.toFixed(3)} → 后 ${camState1.yaw.toFixed(3)} (变化 ${Math.abs(camState1.yaw-camState0.yaw)>0.01?"✓":"✗"})`)
    await p.screenshot({path:`${DIR}/freecam.png`})

    console.log("\n== pageerror 总数:", errors.length, "==")
    if (errors.length) process.exitCode = 1
  } catch(e) {
    console.error("FAIL:", e.message)
    console.error("pageerrors:", errors.slice(0,5))
    process.exitCode = 1
  } finally {
    await b.close()
  }
})().catch(e=>{console.error("FATAL",e.message);process.exit(1)})
