const puppeteer=require("puppeteer-core")
const BASE="http://127.0.0.1:8160",CHROME="/usr/bin/chromium"
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms))
async function waitFor(p,fn,b,l){const t=Date.now();while(Date.now()-t<b){if(await p.evaluate(fn).catch(()=>false))return true;await sleep(80)}throw new Error("timeout "+l)}
;(async()=>{
  const b=await puppeteer.launch({executablePath:CHROME,headless:"new",protocolTimeout:120000,args:["--no-sandbox","--hide-scrollbars","--disable-dev-shm-usage","--no-zygote","--ozone-platform=headless","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--in-process-gpu","--disable-gpu-sandbox","--window-size=393,851","--user-data-dir=/tmp/chrome-dump-"+Date.now()],env:{...process.env,DISPLAY:""}})
  const p=await b.newPage()
  try{
    await p.goto(`${BASE}/play.html?bot=ClawBreak`,{waitUntil:"domcontentloaded",timeout:120000})
    await waitFor(p,()=>{const c=window.container;return !!(c&&c.table&&c.table.cue&&c.table.cue.aimInputs&&!c.table.cue.aimInputs.isDisabled())},150000,"aim")
    for(let k=0;k<4;k++){
      const ready=await waitFor(p,()=>{const c=window.container,ctrl=c&&c.controller;if(!ctrl)return false;if(ctrl.name==="PlaceBall"){document.getElementById("cueHit")?.click();return false}return typeof ctrl.playShot==="function"},45000,"s"+k).catch(()=>false)
      if(!ready)break
      await sleep(200)
      await p.evaluate((ang)=>{const c=window.container;c.table.cue.setAimAngle(ang,c.table);c.table.cue.setPower(0.9);c.controller=c.controller.playShot()},0.2+k*0.4)
      await waitFor(p,()=>window.container.controller?.name!=="PlayShot",60000,"d"+k).catch(()=>{})
      await sleep(450)
    }
    const result=await p.evaluate(()=>{
      const compressed=window.container.recorder.getWholeGameCompressed()
      let expanded=compressed
      try{ expanded=JSONCrush?JSONCrush.uncush(compressed):compressed }catch(e){}
      // 试试直接读 recorder.events
      const evs=window.container.recorder.entries?.map(e=>({
        type:e.event?.type,
        p1:e.event?.p1, p2:e.event?.p2, b:e.event?.b,
        // aim 相关
        pos:e.event?.pos, ow:e.event?.ow,
        // 完整 keys
        keys:e.event?Object.keys(e.event):[]
      }))
      return {compressedLen:compressed.length, compressedHead:compressed.slice(0,300), events:evs}
    })
    console.log(JSON.stringify(result,null,2).slice(0,6000))
  }catch(e){console.error("FAIL",e.message)}finally{await b.close()}
})().catch(e=>{console.error("FATAL",e.message)})
