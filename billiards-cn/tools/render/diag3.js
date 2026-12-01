const puppeteer=require("puppeteer-core")
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:true,args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--user-data-dir=/tmp/dg3-"+Date.now()]})
const p=await br.newPage();await p.setViewport({width:960,height:540})
await p.goto("http://127.0.0.1:8190/menu.html?theme=felt",{waitUntil:"load"});await sleep(600)
const r=await p.evaluate(()=>{
 const sheets=[]
 for(const ss of document.styleSheets){
  let n=0,err='';try{n=ss.cssRules.length}catch(e){err=String(e)}
  sheets.push({href:(ss.href||'inline').split('/').pop(),rules:n,err})
 }
 return {sheets, mediaLandscape:matchMedia('(orientation: landscape)').matches, mediaMaxH:matchMedia('(max-height: 620px)').matches,
   lobbyGTC:getComputedStyle(document.querySelector('#lobby')).gridTemplateColumns,
   lobbyDisplay:getComputedStyle(document.querySelector('#lobby')).display}
})
console.log(JSON.stringify(r,null,1));await br.close()
})().catch(e=>{console.error(e);process.exit(1)})
