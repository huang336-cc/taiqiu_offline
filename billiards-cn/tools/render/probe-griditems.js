const puppeteer=require("puppeteer-core")
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:true,protocolTimeout:120000,
 args:["--no-sandbox","--disable-dev-shm-usage","--no-zygote","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--user-data-dir=/tmp/chrome-gi2-"+Date.now()]})
const p=await br.newPage()
for(const [tag,url] of [["原型","http://127.0.0.1:8199/index.html"],["我的","http://127.0.0.1:8190/menu.html"]]){
 await p.setViewport({width:1200,height:540,isLandscape:true,deviceScaleFactor:2})
 await p.goto(url,{waitUntil:"load"});await new Promise(r=>setTimeout(r,900))
 const r=await p.evaluate(()=>{
  const sh=document.getElementById("screen-home")||document.body
  const cs=getComputedStyle(sh)
  const kids=[...sh.children].map(c=>{const b=c.getBoundingClientRect();const s=getComputedStyle(c)
   return {tag:c.tagName,cls:String(c.className).slice(0,26),disp:s.display,pos:s.position,
     gridArea:s.gridArea, y:Math.round(b.top),h:Math.round(b.height)}})
  return {display:cs.display,rows:cs.gridTemplateRows,areas:cs.gridTemplateAreas,rowGap:cs.rowGap,alignContent:cs.alignContent,kids}
 })
 console.log("==",tag,"==",JSON.stringify(r,null,1))
}
await br.close()
})()
