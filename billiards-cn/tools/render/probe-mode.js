const puppeteer=require("puppeteer-core")
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:true,protocolTimeout:120000,
 args:["--no-sandbox","--disable-dev-shm-usage","--no-zygote","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--user-data-dir=/tmp/chrome-md-"+Date.now()]})
const p=await br.newPage()
for(const [tag,url] of [["原型","http://127.0.0.1:8199/index.html"],["我的","http://127.0.0.1:8190/menu.html"]]){
 await p.setViewport({width:1280,height:800,deviceScaleFactor:2})
 await p.goto(url,{waitUntil:"load"});await new Promise(r=>setTimeout(r,900))
 const r=await p.evaluate(()=>{
  const g=document.querySelector(".mode-grid"); const gs=getComputedStyle(g)
  const cards=[...document.querySelectorAll(".mode-card")].slice(0,2).map(c=>{const b=c.getBoundingClientRect();const s=getComputedStyle(c)
   return {x:Math.round(b.left),y:Math.round(b.top),w:Math.round(b.width),h:Math.round(b.height),fd:s.flexDirection,mh:s.minHeight,pad:s.padding}})
  return {gtc:gs.gridTemplateColumns,gap:gs.gap,cards}
 })
 console.log("==",tag,"==",JSON.stringify(r))
}
await br.close()
})()
