/** 诊断：扫描 timeline 所有帧的 state，统计有球进入落袋状态(InPocket/Falling)的球号 */
const puppeteer=require("puppeteer-core")
const BASE="http://127.0.0.1:8160",CHROME="/usr/bin/chromium"
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms))
async function waitFor(p,fn,b,l){const t=Date.now();while(Date.now()-t<b){if(await p.evaluate(fn).catch(()=>false))return true;await sleep(80)}throw new Error("timeout "+l)}
;(async()=>{
  const b=await puppeteer.launch({executablePath:CHROME,headless:"new",protocolTimeout:120000,args:["--no-sandbox","--hide-scrollbars","--disable-dev-shm-usage","--no-zygote","--ozone-platform=headless","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--in-process-gpu","--disable-gpu-sandbox","--window-size=393,851","--user-data-dir=/tmp/chrome-fs-"+Date.now()],env:{...process.env,DISPLAY:""}})
  const p=await b.newPage()
  try{
    await p.goto(`${BASE}/play.html?bot=ClawBreak`,{waitUntil:"domcontentloaded",timeout:120000})
    await waitFor(p,()=>{const c=document.querySelector("#viewP1 canvas"),l=document.getElementById("view3dLoading");return !!(c&&c.width>0)&&(!l||getComputedStyle(l).display==="none")},90000,"canvas")
    await waitFor(p,()=>{const c=window.container;return !!(c&&c.table&&c.table.cue&&c.table.cue.aimInputs&&!c.table.cue.aimInputs.isDisabled())},150000,"aim")
    const angles=[0.15,0.42,0.7,0.98,1.25,1.5,0.3,0.85]
    for(let k=0;k<angles.length;k++){
      const ready=await waitFor(p,()=>{const c=window.container,ctrl=c&&c.controller;if(!ctrl)return false;if(ctrl.name==="PlaceBall"){document.getElementById("cueHit")?.click();return false}return typeof ctrl.playShot==="function"},45000,"s"+k).catch(()=>false)
      if(!ready)break
      await sleep(200)
      await p.evaluate((ang)=>{const c=window.container;c.table.cue.setAimAngle(ang,c.table);c.table.cue.setPower(0.9);c.controller=c.controller.playShot()},angles[k])
      await waitFor(p,()=>window.container.controller?.name!=="PlayShot",60000,"d"+k).catch(()=>{})
      await sleep(450)
    }
    const live=await p.evaluate(()=>({p1:Array.from(document.querySelectorAll("#p1Balls .sc-ball")).map(e=>e.title),p2:Array.from(document.querySelectorAll("#p2Balls .sc-ball")).map(e=>e.title),s1:document.getElementById("p1Score")?.textContent,s2:document.getElementById("p2Score")?.textContent}))
    const compressed=await p.evaluate(()=>window.container.recorder.getWholeGameCompressed())
    const id="fs_"+Date.now()
    await p.evaluate((id,c)=>{sessionStorage.setItem("bcr:"+id,c);location.href=`play.html?replayId=${encodeURIComponent(id)}&ruletype=nineball`},id,compressed)
    await waitFor(p,()=>!!document.querySelector("#viewP1 canvas")?.width,90000,"rc")
    await waitFor(p,()=>window.container?.controller?.name==="Replay",60000,"rc2")
    await sleep(600)
    const report=await p.evaluate(()=>{
      const r=window.container.controller,tl=r.timeline
      // STATE_ORDER: [Stationary=0,Rolling=1,Sliding=2,Falling=3,Airborne=4,InPocket=5]; OFFTABLE bit=0x80
      const fallenSet=new Set()
      const offTableSet=new Set()
      for(const shot of tl.shots){
        for(let f=0;f<shot.frameCount;f++){
          for(let bi=0;bi<tl.ballCount;bi++){
            const code=shot.state[f*tl.ballCount+bi]
            const st=code&0x07
            if(st===3||st===5){
              const pm=tl.allPotMarkers().find(m=>m.ballIdx===bi)
              fallenSet.add(pm?pm.ballLabel:("idx"+bi))
            }
            if(code&0x80){offTableSet.add(bi)}
          }
        }
      }
      const pots=tl.allPotMarkers().map(m=>({label:m.ballLabel,owner:m.owner}))
      const score=tl.scoreAt(tl.totalFrames-1)
      return {liveBalls:null,fallenLabels:Array.from(fallenSet),potMarkers:pots,score}
    })
    console.log("正常游戏 HUD:",JSON.stringify(live))
    console.log("timeline 分析:",JSON.stringify(report,null,2))
  }catch(e){console.error("FAIL",e.message);process.exitCode=1}finally{await b.close()}
})().catch(e=>{console.error("FATAL",e.message);process.exit(1)})
