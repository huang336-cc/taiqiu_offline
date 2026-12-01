/** 线上闭环验收：直接访问在线网关，确认线上 index.js 含新逻辑 + 回放彩色球可用 */
const puppeteer=require("puppeteer-core")
const H="https://a7b9dc0cd0da80587.app.workbuddy.host", SC="I67DJCFW6E"
const CHROME="/usr/bin/chromium"
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms))
async function waitFor(p,fn,b,l){const t=Date.now();while(Date.now()-t<b){if(await p.evaluate(fn).catch(()=>false))return true;await sleep(100)}throw new Error("timeout "+l)}
;(async()=>{
  const b=await puppeteer.launch({executablePath:CHROME,headless:"new",protocolTimeout:120000,args:["--no-sandbox","--hide-scrollbars","--disable-dev-shm-usage","--no-zygote","--ozone-platform=headless","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--in-process-gpu","--disable-gpu-sandbox","--window-size=393,851","--user-data-dir=/tmp/chrome-online-"+Date.now()],env:{...process.env,DISPLAY:""}})
  const p=await b.newPage()
  const errs=[];p.on("pageerror",e=>{errs.push(String(e))})
  try{
    console.log("== 访问线上首页 ==")
    await p.goto(`${H}/play.html?sharecode=${SC}&bot=ClawBreak`,{waitUntil:"domcontentloaded",timeout:120000})
    await waitFor(p,()=>{const c=document.querySelector("#viewP1 canvas"),l=document.getElementById("view3dLoading");return !!(c&&c.width>0)&&(!l||getComputedStyle(l).display==="none")},90000,"canvas")
    await waitFor(p,()=>{const c=window.container;return !!(c&&c.table&&c.table.cue&&c.table.cue.aimInputs&&!c.table.cue.aimInputs.isDisabled())},150000,"aim")
    // 线上 index.js 是否含新逻辑
    const hasNew=await p.evaluate(()=>{
      const scripts=performance.getEntriesByType("resource").map(r=>r.name)
      return {version:window.__BILLIARDS_VERSION__||document.querySelector("script")?.textContent}
    })
    console.log("  线上脚本加载数:",(await p.evaluate(()=>performance.getEntriesByType("resource").length)))
    // 打几杆造局
    const angles=[0.2,0.6,1.0,1.4,0.4,0.85]
    for(let k=0;k<angles.length;k++){
      const ready=await waitFor(p,()=>{const c=window.container,ctrl=c&&c.controller;if(!ctrl)return false;if(ctrl.name==="PlaceBall"){document.getElementById("cueHit")?.click();return false}return typeof ctrl.playShot==="function"},45000,"s"+k).catch(()=>false)
      if(!ready)break
      await sleep(220)
      await p.evaluate((ang)=>{const c=window.container;c.table.cue.setAimAngle(ang,c.table);c.table.cue.setPower(0.9);c.controller=c.controller.playShot()},angles[k])
      await waitFor(p,()=>window.container.controller?.name!=="PlayShot",60000,"d"+k).catch(()=>{})
      await sleep(450)
    }
    const live=await p.evaluate(()=>({p1:Array.from(document.querySelectorAll("#p1Balls .sc-ball")).map(e=>e.title),p2:Array.from(document.querySelectorAll("#p2Balls .sc-ball")).map(e=>e.title)}))
    const compressed=await p.evaluate(()=>window.container.recorder.getWholeGameCompressed())
    console.log("  正常游戏彩球: p1=["+live.p1+"] p2=["+live.p2+"]")
    const id="on_"+Date.now()
    await p.evaluate((id,c,sc)=>{sessionStorage.setItem("bcr:"+id,c);location.href="play.html?sharecode="+sc+"&replayId="+encodeURIComponent(id)+"&ruletype=nineball"},id,compressed,SC)
    await waitFor(p,()=>!!document.querySelector("#viewP1 canvas")?.width,90000,"rc")
    await waitFor(p,()=>window.container?.controller?.name==="Replay",60000,"rc2")
    await sleep(600)
    // pocketedAt 返回的球序列（线上新逻辑）
    const pk=await p.evaluate(()=>{const tl=window.container.controller.timeline;const x=tl.pocketedAt(tl.totalFrames-1);return {p1:x.p1.map(b=>b.label),p2:x.p2.map(b=>b.label)}})
    console.log("  回放 pocketedAt 末尾: p1=["+pk.p1+"] p2=["+pk.p2+"]")
    const ok=JSON.stringify(pk.p1)===JSON.stringify(live.p1.map(Number))&&JSON.stringify(pk.p2)===JSON.stringify(live.p2.map(Number))
    console.log(`\n线上闭环: 回放球序列==正常游戏 ${ok?"PASS":"FAIL"}  pageerror=${errs.length}`)
    if(!ok||errs.length)process.exitCode=1
  }catch(e){console.error("FAIL",e.message);console.error("errs",errs.slice(0,3));process.exitCode=1}finally{await b.close()}
})().catch(e=>{console.error("FATAL",e.message);process.exit(1)})
