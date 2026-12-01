const puppeteer=require("puppeteer-core")
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:true,protocolTimeout:120000,
 args:["--no-sandbox","--disable-dev-shm-usage","--no-zygote","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--user-data-dir=/tmp/chrome-rw-"+Date.now()]})
const p=await br.newPage()
for(const [tag,url] of [["原型","http://127.0.0.1:8199/index.html"],["我的","http://127.0.0.1:8190/menu.html"]]){
 await p.setViewport({width:1200,height:540,isLandscape:true,deviceScaleFactor:2})
 await p.goto(url,{waitUntil:"load"});await new Promise(r=>setTimeout(r,900))
 const r=await p.evaluate(()=>{
  const sr=document.querySelector(".skin-row"); const cs=getComputedStyle(sr)
  const card=sr.querySelector(".skin-card"); const cc=getComputedStyle(card)
  const kids=[...card.children].map(c=>{const b=c.getBoundingClientRect();const s=getComputedStyle(c)
   return {cls:String(c.className).slice(0,22),y:Math.round(b.top),h:Math.round(b.height),disp:s.display,mt:s.marginTop}})
  return {row:{gtr:cs.gridTemplateRows,ai:cs.alignItems,ac:cs.alignContent,pad:cs.padding},
   card:{h:Math.round(card.getBoundingClientRect().height),ai:cc.alignItems,pad:cc.padding,border:cc.borderWidth},
   kids}
 })
 console.log("==",tag,"==",JSON.stringify(r))
}
await br.close()
})()
