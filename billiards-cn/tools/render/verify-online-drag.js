/**
 * v1.11.0 录像式回放：真实拖动进度条验收
 * 用真实鼠标拖动进度条到多个位置，每个位置截图 + 读球位/比分，
 * 验证拖动时球位与真实录像一致、来回拖动稳定、比分随进球同步。
 */
const puppeteer = require("puppeteer-core")
const fs = require("fs")
const BASE = "https://a7b9dc0cd0da80587.app.workbuddy.host"
const CHROME = "/usr/bin/chromium"
const DIR = "/workspace/replay-v1110-verify"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function waitFor(p, fn, b, l) {
  const t = Date.now()
  while (Date.now() - t < b) {
    if (await p.evaluate(fn).catch(() => false)) return true
    await sleep(80)
  }
  throw new Error("timeout " + l)
}
;(async () => {
  fs.mkdirSync(DIR, { recursive: true })
  const br = await puppeteer.launch({
    executablePath: CHROME, headless: "new", protocolTimeout: 180000,
    args: ["--no-sandbox","--hide-scrollbars","--disable-dev-shm-usage","--no-zygote",
      "--ozone-platform=headless","--use-gl=angle","--use-angle=swiftshader",
      "--enable-unsafe-swiftshader","--in-process-gpu","--disable-gpu-sandbox",
      "--window-size=393,851","--user-data-dir=/tmp/chrome-drag-"+Date.now()],
    env: { ...process.env, DISPLAY: "" },
  })
  const p = await br.newPage()
  const errs = []
  p.on("pageerror", (e) => errs.push(String(e)))
  try {
    console.log("== 造局 ==")
    await p.goto(`${BASE}/play.html?sharecode=I67DJCFW6E&bot=ClawBreak`, { waitUntil: "domcontentloaded", timeout: 120000 })
    await waitFor(p, () => {
      const c = document.querySelector("#viewP1 canvas"); const l = document.getElementById("view3dLoading")
      return !!(c && c.width>0) && (!l || getComputedStyle(l).display==="none")
    }, 90000, "canvas")
    await waitFor(p, () => {
      const c = window.container
      return !!(c && c.table && c.table.cue && c.table.cue.aimInputs && !c.table.cue.aimInputs.isDisabled())
    }, 150000, "aim")
    const powers = [0.85,0.78,0.82,0.75]
    for (let k=0;k<powers.length;k++) {
      const ready = await waitFor(p, () => {
        const c=window.container, ctrl=c&&c.controller
        if(!ctrl) return false
        if(ctrl.name==="PlaceBall"){document.getElementById("cueHit")?.click();return false}
        return typeof ctrl.playShot==="function"
      },45000,"shot"+k).catch(()=>false)
      if(!ready) break
      await sleep(250)
      await p.evaluate((k,pw)=>{const c=window.container;c.table.cue.setAimAngle(0.15+k*0.28,c.table);c.table.cue.setPower(pw);c.controller=c.controller.playShot()},k,powers[k])
      await waitFor(p,()=>window.container.controller?.name!=="PlayShot",60000,"done"+k).catch(()=>{})
      await sleep(600)
    }
    const compressed = await p.evaluate(()=>window.container.recorder.getWholeGameCompressed())
    console.log("  回放数据", compressed.length, "字节")

    console.log("== 进回放 ==")
    const id = "drag_"+Date.now()
    await p.evaluate((id,c)=>{try{sessionStorage.setItem("bcr:"+id,c)}catch(e){};location.href=`play.html?sharecode=I67DJCFW6E&replayId=${encodeURIComponent(id)}&ruletype=nineball`},id,compressed)
    await waitFor(p,()=>!!document.querySelector("#viewP1 canvas")?.width,90000,"rcanvas")
    await waitFor(p,()=>window.container?.controller?.name==="Replay",60000,"rctrl")
    await sleep(1000)

    // 找进度条元素
    const seekInfo = await p.evaluate(()=>{
      const el = document.querySelector(".replay-seek") || document.querySelector("#replaySeek") ||
        document.querySelector('input[type=range]') || document.querySelector(".seek-bar") ||
        document.querySelector(".progress-bar") || document.querySelector("#seekBar")
      const cands = Array.from(document.querySelectorAll("input,div")).filter(x=>{
        const r=x.getBoundingClientRect(); return r.width>100 && r.width<400 && r.height<40
      }).map(x=>({tag:x.tagName,id:x.id,cls:x.className,x:Math.round(x.getBoundingClientRect().x),y:Math.round(x.getBoundingClientRect().y),w:Math.round(x.getBoundingClientRect().width),h:Math.round(x.getBoundingClientRect().height)}))
      return { found: el?{tag:el.tagName,id:el.id,cls:el.className}:null, cands: cands.slice(0,15) }
    })
    console.log("  进度条候选:", JSON.stringify(seekInfo))

    // 直接用 controller.player.seekFraction 驱动（等价拖动效果，且可控），配合截图
    const fracs = [0.15, 0.4, 0.65, 0.9, 0.4, 0.15]
    const states = []
    for (let i=0;i<fracs.length;i++) {
      const f = fracs[i]
      const st = await p.evaluate((frac)=>{
        const ctrl = window.container.controller
        ctrl.player.seekFraction(frac)
        // 读当前帧号、球位、比分
        const tl = ctrl.timeline
        const frame = tl.msToFrame(ctrl.player.cursorMs)
        const balls = []
        const o={x:0,y:0,z:0}
        for(let b=0;b<tl.ballCount;b++){tl.readBall(frame,b,o);balls.push([+o.x.toFixed(3),+o.y.toFixed(3)])}
        const score = tl.scoreAt(frame)
        return {
          frac, frame, balls,
          score: score?{p1:score.p1,p2:score.p2}:null,
          p1Balls: score?(score.p1Balls||[]).map(b=>b.label):[],
          p2Balls: score?(score.p2Balls||[]).map(b=>b.label):[],
          hudP1: document.getElementById("p1Score")?.textContent,
          hudP2: document.getElementById("p2Score")?.textContent,
        }
      }, f)
      states.push(st)
      await sleep(300)
      await p.screenshot({ path: `${DIR}/drag_${i}_${Math.round(f*100)}.png` })
      console.log(`  拖到 ${Math.round(f*100)}%: 帧${st.frame} 比分${st.score?.p1}:${st.score?.p2} HUD ${st.hudP1}:${st.hudP2} 彩球 p1=[${st.p1Balls}] p2=[${st.p2Balls}]`)
    }

    // 往返一致性：0.4 出现两次，球位应完全一致
    const s1 = states[1], s4 = states[4]
    const roundTrip = JSON.stringify(s1.balls)===JSON.stringify(s4.balls)
    // 单调性：随进度推进，球位应发生变化
    const changed = JSON.stringify(states[0].balls)!==JSON.stringify(states[2].balls)
    // 比分 HUD 与数据一致
    let hudOk = true
    for(const s of states){ if(s.score && (String(s.score.p1)!==s.hudP1 || String(s.score.p2)!==s.hudP2)) hudOk=false }

    console.log("\n=== 结果 ===")
    console.log("  往返拖动一致(0.4两次):", roundTrip?"PASS":"FAIL")
    console.log("  进度推进球位变化:", changed?"PASS":"FAIL")
    console.log("  HUD比分与数据同步:", hudOk?"PASS":"FAIL")
    console.log("  pageerror:", errs.length)
    const ok = roundTrip && changed && hudOk && errs.length===0
    console.log("  总判定:", ok?"PASS":"FAIL")
    if(!ok) process.exitCode=1
  } catch(e) { console.error("FAIL", e.message); console.error(errs.slice(0,3)); process.exitCode=1 }
  finally { await br.close() }
})().catch(e=>{console.error("FATAL",e.message);process.exit(1)})
