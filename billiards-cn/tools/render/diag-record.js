const puppeteer=require("puppeteer-core")
const CHROME="/usr/bin/chromium", BASE="http://127.0.0.1:8160"
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms))
async function waitFor(p,fn,b,l){const t=Date.now();while(Date.now()-t<b){if(await p.evaluate(fn).catch(()=>false))return true;await sleep(100)}throw new Error("timeout "+l)}
;(async()=>{
  const b=await puppeteer.launch({executablePath:CHROME,headless:"new",protocolTimeout:60000,args:["--no-sandbox","--hide-scrollbars","--disable-dev-shm-usage","--no-zygote","--ozone-platform=headless","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--in-process-gpu","--disable-gpu-sandbox","--window-size=393,851","--user-data-dir=/tmp/chrome-diag-"+Date.now()],env:{...process.env,DISPLAY:""}})
  const p=await b.newPage(); p.on("pageerror",e=>console.log("PAGEERR",String(e))); p.on("console",m=>{if(m.type()==="error")console.log("CONSOLEERR",m.text())})
  try{
    console.log("goto...");await p.goto(`${BASE}/play.html?bot=ClawBreak`,{waitUntil:"domcontentloaded",timeout:60000});console.log("loaded")
    await waitFor(p,()=>{const c=window.container;return !!(c&&c.table&&c.table.cue&&c.table.cue.aimInputs&&!c.table.cue.aimInputs.isDisabled())},120000,"aim");console.log("aim ready, frameRecorder=",await p.evaluate(()=>window.container.frameRecorder?.count))
    await sleep(300)
    console.log("shot1...");await waitFor(p,()=>{const c=window.container,ctrl=c&&c.controller;if(!ctrl)return false;if(ctrl.name==="PlaceBall"){document.getElementById("cueHit")?.click();return false}return typeof ctrl.playShot==="function"},45000,"shot1 ready")
    await sleep(200)
    await p.evaluate(()=>{const c=window.container;c.table.cue.setAimAngle(0.3,c.table);c.table.cue.setPower(0.9);c.controller=c.controller.playShot()});console.log("shot1 started")
    await sleep(12000)
    console.log("after 3s ctrl=",await p.evaluate(()=>window.container.controller?.name), "recCount=",await p.evaluate(()=>window.container.frameRecorder?.count))
    console.log("compressed len=",await p.evaluate(()=>window.container.recorder.getWholeGameCompressed().length))
  }catch(e){console.log("FAIL",e.message)}finally{await b.close()}
})().catch(e=>{console.log("FATAL",e.message);process.exit(1)})
