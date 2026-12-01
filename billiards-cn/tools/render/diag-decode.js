const puppeteer=require("puppeteer-core")
const CHROME="/usr/bin/chromium",BASE="http://127.0.0.1:8160"
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
;(async()=>{
 const br=await puppeteer.launch({executablePath:CHROME,headless:"new",protocolTimeout:60000,args:["--no-sandbox","--hide-scrollbars","--disable-dev-shm-usage","--no-zygote","--ozone-platform=headless","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--in-process-gpu","--disable-gpu-sandbox","--window-size=393,851","--user-data-dir=/tmp/chrome-dd-"+Date.now()],env:{...process.env,DISPLAY:""}})
 const p=await br.newPage()
 try{
  await p.goto(`${BASE}/play.html?bot=ClawBreak`,{waitUntil:"domcontentloaded",timeout:60000})
  const t=Date.now();while(Date.now()-t<120000){if(await p.evaluate(()=>{const c=window.container;return !!(c&&c.table&&c.table.cue&&c.table.cue.aimInputs&&!c.table.cue.aimInputs.isDisabled())}).catch(()=>false))break;await sleep(100)}
  // 手动调一次 begin/capture 逻辑测试 base64 roundtrip
  const r=await p.evaluate(()=>{
   const fr=window.container.frameRecorder
   // 构造一个假 shot 走 snapshot 需要真实录制；改用直接测试 base64 roundtrip
   const arr=Int16Array.from([12345,-6789,0,30000,-30000])
   const bytes=new Uint8Array(arr.buffer,arr.byteOffset,arr.byteLength)
   let s="";for(let i=0;i<bytes.length;i++)s+=String.fromCharCode(bytes[i])
   const b64=btoa(s)
   const s2=atob(b64);const by2=new Uint8Array(s2.length);for(let i=0;i<s2.length;i++)by2[i]=s2.charCodeAt(i)
   const arr2=new Int16Array(by2.buffer)
   return {orig:Array.from(arr),back:Array.from(arr2),b64Len:b64.length,byteLen:bytes.length}
  })
  console.log(JSON.stringify(r))
 }catch(e){console.log("FAIL",e.message)}finally{await br.close()}
})().catch(e=>{console.log("FATAL",e.message);process.exit(1)})
