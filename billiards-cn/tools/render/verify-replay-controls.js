/** 验证回放控件：倍速/暂停/俯视/进球点标记 仍工作（录像式改造未破坏） */
const puppeteer=require("puppeteer-core")
const CHROME="/usr/bin/chromium",BASE="http://127.0.0.1:8160"
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
async function wf(p,fn,b,l){const t=Date.now();while(Date.now()-t<b){if(await p.evaluate(fn).catch(()=>false))return true;await sleep(100)}throw new Error("timeout "+l)}
;(async()=>{
 const br=await puppeteer.launch({executablePath:CHROME,headless:"new",protocolTimeout:180000,args:["--no-sandbox","--hide-scrollbars","--disable-dev-shm-usage","--no-zygote","--ozone-platform=headless","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--in-process-gpu","--disable-gpu-sandbox","--window-size=393,851","--user-data-dir=/tmp/chrome-ctrl-"+Date.now()],env:{...process.env,DISPLAY:""}})
 const p=await br.newPage();const errs=[];p.on("pageerror",e=>errs.push(String(e)))
 try{
  await p.goto(`${BASE}/play.html?bot=ClawBreak`,{waitUntil:"domcontentloaded",timeout:60000})
  await wf(p,()=>{const c=window.container;return !!(c&&c.table&&c.table.cue&&c.table.cue.aimInputs&&!c.table.cue.aimInputs.isDisabled())},120000,"aim")
  const pw=[0.85,0.8]
  for(let k=0;k<pw.length;k++){
   const ready=await wf(p,()=>{const c=window.container,ctrl=c&&c.controller;if(!ctrl)return false;if(ctrl.name==="PlaceBall"){document.getElementById("cueHit")?.click();return false}return typeof ctrl.playShot==="function"},45000,"s"+k).catch(()=>false)
   if(!ready)break
   await sleep(250)
   await p.evaluate((k,pw)=>{const c=window.container;c.table.cue.setAimAngle(0.2+k*0.5,c.table);c.table.cue.setPower(pw);c.controller=c.controller.playShot()},k,pw[k])
   await wf(p,()=>window.container.controller?.name!=="PlayShot",60000,"d"+k).catch(()=>{})
   await sleep(600)
  }
  await wf(p,()=>{const c=window.container;return c&&c.table.allStationary()},20000,"settle").catch(()=>{})
  const compressed=await p.evaluate(()=>window.container.recorder.getWholeGameCompressed())
  const id="ctrl_"+Date.now()
  await p.evaluate((id,c)=>{sessionStorage.setItem("bcr:"+id,c);location.href="play.html?replayId="+encodeURIComponent(id)+"&ruletype=nineball"},id,compressed)
  await wf(p,()=>!!document.querySelector("#viewP1 canvas")?.width,90000,"rc")
  await wf(p,()=>window.container?.controller?.name==="Replay",60000,"rc2")
  await sleep(800)

  // 倍速切换
  const spd=await p.evaluate(()=>{const pl=window.container.controller.player;const a=pl.speedLabel;pl.cycleSpeed();const b=pl.speedLabel;pl.cycleSpeed();const c=pl.speedLabel;return [a,b,c]})
  // 暂停
  const pause=await p.evaluate(()=>{const pl=window.container.controller.player;const a=pl.paused;pl.togglePause();return {before:a,after:pl.paused}})
  // 俯视
  const topBtn=await p.evaluate(()=>{const el=document.getElementById("replayTopView")||Array.from(document.querySelectorAll("button")).find(b=>b.textContent?.includes("俯视"));if(el){el.click();return true}return false})
  await sleep(500)
  const camMode=await p.evaluate(()=>window.container.view.camera.mode)
  // 进球点标记数
  const snaps=await p.evaluate(()=>document.querySelectorAll("#replaySeekSnaps .replay-snap").length)
  const potCount=await p.evaluate(()=>window.container.controller.timeline.allPotMarkers().length)
  console.log("倍速档位:",JSON.stringify(spd))
  console.log("暂停切换:",JSON.stringify(pause))
  console.log("俯视按钮点击:",topBtn," 相机mode:",camMode)
  console.log("进球点标记DOM数:",snaps," timeline进球标记:",potCount)
  console.log("pageerror:",errs.length)
  const ok=spd.join(",")==="1x,2x,4x"&&pause.before!==pause.after&&snaps===potCount&&errs.length===0
  console.log("总判定:",ok?"PASS":"FAIL")
  if(!ok)process.exitCode=1
 }catch(e){console.error("FAIL",e.message);console.error(errs.slice(0,3));process.exitCode=1}finally{await br.close()}
})().catch(e=>{console.error("FATAL",e.message);process.exit(1)})
