const puppeteer=require("puppeteer-core")
const CHROME="/usr/bin/chromium",BASE="http://127.0.0.1:8160"
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
async function wf(p,fn,b,l){const t=Date.now();while(Date.now()-t<b){if(await p.evaluate(fn).catch(()=>false))return true;await sleep(100)}throw new Error("timeout "+l)}
;(async()=>{
 const br=await puppeteer.launch({executablePath:CHROME,headless:"new",protocolTimeout:60000,args:["--no-sandbox","--hide-scrollbars","--disable-dev-shm-usage","--no-zygote","--ozone-platform=headless","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--in-process-gpu","--disable-gpu-sandbox","--window-size=393,851","--user-data-dir=/tmp/chrome-d2-"+Date.now()],env:{...process.env,DISPLAY:""}})
 const p=await br.newPage();p.on("pageerror",e=>console.log("PAGEERR",String(e)))
 try{
  await p.goto(`${BASE}/play.html?bot=ClawBreak`,{waitUntil:"domcontentloaded",timeout:60000})
  await wf(p,()=>{const c=window.container;return !!(c&&c.table&&c.table.cue&&c.table.cue.aimInputs&&!c.table.cue.aimInputs.isDisabled())},120000,"aim")
  // hook begin/end
  await p.evaluate(()=>{
   const fr=window.container.frameRecorder
   window.__log=[]
   const ob=fr.begin.bind(fr),oe=fr.end.bind(fr)
   fr.begin=(t)=>{window.__log.push({e:"begin",t:Math.round(t.time),ctrl:window.container.controller?.name});return ob(t)}
   fr.end=(t)=>{window.__log.push({e:"end",t:Math.round(t.time),frames:fr.count,ctrl:window.container.controller?.name});return oe(t)}
  })
  await wf(p,()=>{const c=window.container,ctrl=c&&c.controller;if(!ctrl)return false;if(ctrl.name==="PlaceBall"){document.getElementById("cueHit")?.click();return false}return typeof ctrl.playShot==="function"},45000,"shot ready")
  await sleep(200)
  await p.evaluate(()=>{const c=window.container;c.table.cue.setAimAngle(0.3,c.table);c.table.cue.setPower(0.9);c.controller=c.controller.playShot()})
  await sleep(14000)
  const r=await p.evaluate(()=>{
   const c=window.container
   const snap=c.frameRecorder.snapshot()
   const totalPos=snap.reduce((a,s)=>a+s.posB64.length,0)
   const t0=performance.now()
   const whole=c.recorder.wholeGame()
   const t1=performance.now()
   const t2=performance.now()
   let crushed="",t3=t2,crushErr=""
   try{crushed=c.recorder.getWholeGameCompressed();t3=performance.now()}catch(e){crushErr=String(e)}
   return {log:window.__log,count:c.frameRecorder.count,ctrl:c.controller?.name,
     shots:snap.length,totalPos,wholeShots:whole.shots?.length,
     hasRec:!!whole.recordedShots,tWhole:Math.round(t1-t0),tCrush:Math.round(t3-t2),crushedLen:crushed.length,crushErr,rawLen:JSON.stringify(whole).length}
  })
  console.log("ctrl",r.ctrl,"count",r.count,"shots",r.shots,"totalPos",r.totalPos,"hasRec",r.hasRec,"tWhole",r.tWhole,"tCrush",r.tCrush,"crushedLen",r.crushedLen,"crushErr",r.crushErr,"rawLen",r.rawLen)
  for(const x of r.log) console.log(" ",x.e,"t="+x.t,"frames="+x.frames,"ctrl="+x.ctrl)
 }catch(e){console.log("FAIL",e.message)}finally{await br.close()}
})().catch(e=>{console.log("FATAL",e.message);process.exit(1)})
