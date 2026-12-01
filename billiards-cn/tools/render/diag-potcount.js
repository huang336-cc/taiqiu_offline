/** 诊断：对比 timeline 三种进球来源——potMarkers / 帧状态 offTable / SCORE 数字 */
const puppeteer = require("puppeteer-core")
const BASE="http://127.0.0.1:8160", CHROME="/usr/bin/chromium"
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms))
async function waitFor(p,fn,b,l){const t=Date.now();while(Date.now()-t<b){if(await p.evaluate(fn).catch(()=>false))return true;await sleep(80)}throw new Error("timeout "+l)}
;(async()=>{
  const b=await puppeteer.launch({executablePath:CHROME,headless:"new",protocolTimeout:120000,
    args:["--no-sandbox","--hide-scrollbars","--disable-dev-shm-usage","--no-zygote","--ozone-platform=headless","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--in-process-gpu","--disable-gpu-sandbox","--window-size=393,851","--user-data-dir=/tmp/chrome-diagpot-"+Date.now()],env:{...process.env,DISPLAY:""}})
  const p=await b.newPage()
  try{
    await p.goto(`${BASE}/play.html?bot=ClawBreak`,{waitUntil:"domcontentloaded",timeout:120000})
    await waitFor(p,()=>{const c=document.querySelector("#viewP1 canvas"),l=document.getElementById("view3dLoading");return !!(c&&c.width>0)&&(!l||getComputedStyle(l).display==="none")},90000,"canvas")
    await waitFor(p,()=>{const c=window.container;return !!(c&&c.table&&c.table.cue&&c.table.cue.aimInputs&&!c.table.cue.aimInputs.isDisabled())},150000,"aim")
    const powers=[0.85,0.78,0.82,0.75,0.8,0.88,0.72]
    for(let k=0;k<powers.length;k++){
      const ready=await waitFor(p,()=>{const c=window.container,ctrl=c&&c.controller;if(!ctrl)return false;if(ctrl.name==="PlaceBall"){document.getElementById("cueHit")?.click();return false}return typeof ctrl.playShot==="function"},45000,"shot"+k).catch(()=>false)
      if(!ready)break
      await sleep(250)
      await p.evaluate((k,pw)=>{const c=window.container;c.table.cue.setAimAngle(0.15+k*0.28,c.table);c.table.cue.setPower(pw);c.controller=c.controller.playShot()},k,powers[k])
      await waitFor(p,()=>window.container.controller?.name!=="PlayShot",60000,"done"+k).catch(()=>{})
      await sleep(600)
    }
    const compressed=await p.evaluate(()=>window.container.recorder.getWholeGameCompressed())
    const id="dp_"+Date.now()
    await p.evaluate((id,c)=>{sessionStorage.setItem("bcr:"+id,c);location.href=`play.html?replayId=${encodeURIComponent(id)}&ruletype=nineball`},id,compressed)
    await waitFor(p,()=>!!document.querySelector("#viewP1 canvas")?.width,90000,"rcanvas")
    await waitFor(p,()=>window.container?.controller?.name==="Replay",60000,"rctrl")
    await sleep(800)

    const report=await p.evaluate(()=>{
      const r=window.container.controller, tl=r.timeline
      const last=tl.totalFrames-1
      // 1) potMarkers 总数（排除白球 label<1）
      const pots=tl.allPotMarkers().filter(m=>m.ballLabel>=1)
      // 2) 按帧状态统计末帧 offTable 的球（拼全部 shot 的 state，用末帧）
      //    用 readState 逐球判断末帧
      let offTableLabels=[]
      for(let i=0;i<tl.ballCount;i++){
        const code=tl.readState(last,i)
        const offTable=(code&0x80)!==0
        if(offTable){
          // 找该球 label：从 potMarkers 里按 ballIdx 找，或从 table
          const pm=tl.allPotMarkers().find(m=>m.ballIdx===i)
          offTableLabels.push(pm?pm.ballLabel:("idx"+i))
        }
      }
      // 3) 末帧数字
      const score=tl.scoreAt(last)
      return {
        potMarkers:pots.map(m=>({label:m.ballLabel,owner:m.owner,frame:m.globalFrame})),
        potMarkerCount:pots.length,
        offTableLabels,
        offTableCount:offTableLabels.length,
        score,
        ballCount:tl.ballCount,
        totalFrames:tl.totalFrames,
      }
    })
    console.log(JSON.stringify(report,null,2))
  }catch(e){console.error("FAIL",e.message);process.exitCode=1}finally{await b.close()}
})().catch(e=>{console.error("FATAL",e.message);process.exit(1)})
