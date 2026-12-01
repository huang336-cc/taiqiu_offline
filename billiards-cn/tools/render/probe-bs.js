const puppeteer=require("puppeteer-core")
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:true,protocolTimeout:120000,
 args:["--no-sandbox","--disable-dev-shm-usage","--no-zygote","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--user-data-dir=/tmp/chrome-bs-"+Date.now()]})
const p=await br.newPage();await p.setViewport({width:1200,height:540,isLandscape:true,deviceScaleFactor:2})
await p.goto("http://127.0.0.1:8199/index.html",{waitUntil:"load"});await new Promise(r=>setTimeout(r,900))
const r=await p.evaluate(()=>{
 const bs=document.querySelector(".block-skin"), sr=document.querySelector(".skin-row"), card=document.querySelector(".skin-card")
 const g=e=>{const cs=getComputedStyle(e);const b=e.getBoundingClientRect();return{h:Math.round(b.height),w:Math.round(b.width),disp:cs.display,flex:cs.flex,alignSelf:cs.alignSelf,alignItems:cs.alignItems,gtc:cs.gridTemplateColumns,gtr:cs.gridTemplateRows,minH:cs.minHeight}}
 return {blockSkin:g(bs), skinRow:g(sr), card:g(card),
   bsChildren:[...bs.children].map(c=>({cls:String(c.className).slice(0,30),...g(c)}))}
})
console.log(JSON.stringify(r,null,1))
await br.close()
})()
