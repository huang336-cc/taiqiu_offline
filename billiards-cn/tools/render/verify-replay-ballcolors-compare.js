/**
 * v1.10.2 终极验收：同一局里「正常游戏 HUD 彩色球」 vs 「回放 HUD 彩色球」逐球对比。
 * 造局结束时记录正常游戏 p1Balls/p2Balls 的真实 DOM 序列，用同一份录制数据进回放，
 * 拖到末尾读回放彩色球序列，两者应完全一致 —— 直接证明"跟正常游戏一样记录球色"。
 */
const puppeteer = require("puppeteer-core")
const BASE="http://127.0.0.1:8160", CHROME="/usr/bin/chromium"
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms))
async function waitFor(p,fn,b,l){const t=Date.now();while(Date.now()-t<b){if(await p.evaluate(fn).catch(()=>false))return true;await sleep(80)}throw new Error("timeout "+l)}
const readBalls=(p)=>p.evaluate(()=>{
  const seq=(sel)=>Array.from(document.querySelectorAll(sel+" .sc-ball")).map(e=>({label:e.getAttribute("title"),color:e.style.background,striped:e.classList.contains("striped")}))
  return {p1:seq("#p1Balls"),p2:seq("#p2Balls"),s1:document.getElementById("p1Score")?.textContent,s2:document.getElementById("p2Score")?.textContent}
})
;(async()=>{
  const b=await puppeteer.launch({executablePath:CHROME,headless:"new",protocolTimeout:120000,
    args:["--no-sandbox","--hide-scrollbars","--disable-dev-shm-usage","--no-zygote","--ozone-platform=headless","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--in-process-gpu","--disable-gpu-sandbox","--window-size=393,851","--user-data-dir=/tmp/chrome-cmp-"+Date.now()],env:{...process.env,DISPLAY:""}})
  const p=await b.newPage()
  const errs=[]; p.on("pageerror",e=>{errs.push(String(e));console.log("  [pageerror]",String(e).slice(0,120))})
  try{
    await p.goto(`${BASE}/play.html?bot=ClawBreak`,{waitUntil:"domcontentloaded",timeout:120000})
    await waitFor(p,()=>{const c=document.querySelector("#viewP1 canvas"),l=document.getElementById("view3dLoading");return !!(c&&c.width>0)&&(!l||getComputedStyle(l).display==="none")},90000,"canvas")
    await waitFor(p,()=>{const c=window.container;return !!(c&&c.table&&c.table.cue&&c.table.cue.aimInputs&&!c.table.cue.aimInputs.isDisabled())},150000,"aim")
    // 多角度大力击球，尽量多进球
    const angles=[0.15,0.42,0.7,0.98,1.25,1.5,0.3,0.85]
    for(let k=0;k<angles.length;k++){
      const ready=await waitFor(p,()=>{const c=window.container,ctrl=c&&c.controller;if(!ctrl)return false;if(ctrl.name==="PlaceBall"){document.getElementById("cueHit")?.click();return false}return typeof ctrl.playShot==="function"},45000,"shot"+k).catch(()=>false)
      if(!ready)break
      await sleep(220)
      await p.evaluate((ang,pw)=>{const c=window.container;c.table.cue.setAimAngle(ang,c.table);c.table.cue.setPower(pw);c.controller=c.controller.playShot()},angles[k],0.9)
      await waitFor(p,()=>window.container.controller?.name!=="PlayShot",60000,"done"+k).catch(()=>{})
      await sleep(500)
    }
    // 正常游戏最终 HUD 彩色球（真实 DOM）
    const live = await readBalls(p)
    console.log("== 正常游戏 HUD ==")
    console.log(`  数字 ${live.s1}:${live.s2}`)
    console.log(`  p1 彩球: [${live.p1.map(x=>x.label).join(',')}] 颜色 [${live.p1.map(x=>x.color).join(',')}]`)
    console.log(`  p2 彩球: [${live.p2.map(x=>x.label).join(',')}] 颜色 [${live.p2.map(x=>x.color).join(',')}]`)
    const compressed=await p.evaluate(()=>window.container.recorder.getWholeGameCompressed())

    const id="cmp_"+Date.now()
    await p.evaluate((id,c)=>{sessionStorage.setItem("bcr:"+id,c);location.href=`play.html?replayId=${encodeURIComponent(id)}&ruletype=nineball`},id,compressed)
    await waitFor(p,()=>!!document.querySelector("#viewP1 canvas")?.width,90000,"rcanvas")
    await waitFor(p,()=>window.container?.controller?.name==="Replay",60000,"rctrl")
    await sleep(700)
    // 拖到 100%
    const box=await p.evaluate(()=>{const e=document.getElementById("replaySeek"),r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})
    await p.mouse.move(box.x+2,box.y+box.h/2); await p.mouse.down(); await p.mouse.move(box.x+box.w-1,box.y+box.h/2,{steps:12}); await p.mouse.up()
    await sleep(400)
    const replay = await readBalls(p)
    console.log("== 回放 HUD（拖到末尾）==")
    console.log(`  数字 ${replay.s1}:${replay.s2}`)
    console.log(`  p1 彩球: [${replay.p1.map(x=>x.label).join(',')}] 颜色 [${replay.p1.map(x=>x.color).join(',')}]`)
    console.log(`  p2 彩球: [${replay.p2.map(x=>x.label).join(',')}] 颜色 [${replay.p2.map(x=>x.color).join(',')}]`)
    await p.screenshot({path:"/tmp/replay-ballcolors/compare_end.png"})

    const eq=(a,c)=>JSON.stringify(a)===JSON.stringify(c)
    const p1ok=eq(live.p1.map(x=>x.label),replay.p1.map(x=>x.label))
    const p2ok=eq(live.p2.map(x=>x.label),replay.p2.map(x=>x.label))
    // 颜色对比用归一化的 hex（浏览器 style.background 可能是 rgb() 或 hex）
    const norm=(c)=>{const m=c.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/);if(m)return "#"+[m[1],m[2],m[3]].map(n=>(+n).toString(16).padStart(2,"0")).join("");return c.toLowerCase()}
    const p1colorOk=eq(live.p1.map(x=>norm(x.color)),replay.p1.map(x=>norm(x.color)))
    const p2colorOk=eq(live.p2.map(x=>norm(x.color)),replay.p2.map(x=>norm(x.color)))
    console.log("\n== 对比结果 ==")
    console.log(`  p1 球号序列一致: ${p1ok?"✓":"✗"}   颜色一致: ${p1colorOk?"✓":"✗"}`)
    console.log(`  p2 球号序列一致: ${p2ok?"✓":"✗"}   颜色一致: ${p2colorOk?"✓":"✗"}`)
    console.log(`  pageerror: ${errs.length}`)
    const totalLive=live.p1.length+live.p2.length
    if(totalLive===0) console.log("  ⚠ 本局正常游戏也未进球，对比不具代表性")
    if(!(p1ok&&p2ok&&p1colorOk&&p2colorOk&&errs.length===0)) process.exitCode=1
  }catch(e){console.error("FAIL",e.message);console.error("errs",errs.slice(0,5));process.exitCode=1}finally{await b.close()}
})().catch(e=>{console.error("FATAL",e.message);process.exit(1)})
