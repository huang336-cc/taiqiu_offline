const puppeteer=require("puppeteer-core")
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:true,protocolTimeout:120000,
 args:["--no-sandbox","--disable-dev-shm-usage","--no-zygote","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--user-data-dir=/tmp/chrome-hh2-"+Date.now()]})
const p=await br.newPage()
for(const [tag,url] of [["原型","http://127.0.0.1:8199/index.html"],["我的","http://127.0.0.1:8190/menu.html"]]){
 await p.setViewport({width:1200,height:540,isLandscape:true,deviceScaleFactor:2})
 await p.goto(url,{waitUntil:"load"});await new Promise(r=>setTimeout(r,900))
 const r=await p.evaluate(()=>{
  const hh=document.querySelector(".hero-head"); const cs=getComputedStyle(hh); const b=hh.getBoundingClientRect()
  const kids=[...hh.children].map(c=>{const kb=c.getBoundingClientRect();const s=getComputedStyle(c)
   return {cls:String(c.className).slice(0,24),y:Math.round(kb.top),h:Math.round(kb.height),mt:s.marginTop,disp:s.display}})
  return {hh:{y:Math.round(b.top),h:Math.round(b.height),pad:cs.padding},kids}
 })
 console.log("==",tag,"==",JSON.stringify(r))
}
await br.close()
})()
