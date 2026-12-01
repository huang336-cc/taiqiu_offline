const puppeteer=require("puppeteer-core")
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:true,protocolTimeout:120000,
 args:["--no-sandbox","--disable-dev-shm-usage","--no-zygote","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--user-data-dir=/tmp/chrome-dk-"+Date.now()]})
const p=await br.newPage()
for(const [tag,url] of [["原型","http://127.0.0.1:8199/index.html"],["我的","http://127.0.0.1:8190/menu.html"]]){
 await p.setViewport({width:1200,height:540,isLandscape:true,deviceScaleFactor:2})
 await p.goto(url,{waitUntil:"load"});await new Promise(r=>setTimeout(r,900))
 const r=await p.evaluate(()=>{
  const d=document.querySelector(".dock"); const cs=getComputedStyle(d); const b=d.getBoundingClientRect()
  const hero=document.querySelector(".hero"); const hb=hero.getBoundingClientRect()
  const hcs=getComputedStyle(hero)
  const art=document.querySelector(".hero-art"); const ab=art?art.getBoundingClientRect():null
  return {dock:{pos:cs.position,top:Math.round(b.top),h:Math.round(b.height),pad:cs.padding},
   hero:{y:Math.round(hb.top),h:Math.round(hb.height),pad:hcs.padding,minH:hcs.minHeight,gridArea:hcs.gridArea},
   art: ab?{y:Math.round(ab.top),h:Math.round(ab.height)}:null}
 })
 console.log("==",tag,"==",JSON.stringify(r))
}
await br.close()
})()
