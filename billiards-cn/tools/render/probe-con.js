const puppeteer=require("puppeteer-core")
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:true,protocolTimeout:120000,
 args:["--no-sandbox","--disable-dev-shm-usage","--no-zygote","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--user-data-dir=/tmp/chrome-cn-"+Date.now()]})
const p=await br.newPage()
for(const [tag,url] of [["原型","http://127.0.0.1:8199/index.html"],["我的","http://127.0.0.1:8190/menu.html"]]){
 await p.setViewport({width:1280,height:800,deviceScaleFactor:2})
 await p.goto(url,{waitUntil:"load"});await new Promise(r=>setTimeout(r,900))
 const r=await p.evaluate(()=>{
  const c=document.querySelector(".console"); const cs=getComputedStyle(c); const b=c.getBoundingClientRect()
  const lb=document.querySelector(".lobby"); const ls=getComputedStyle(lb)
  return {console:{y:Math.round(b.top),h:Math.round(b.height),alignSelf:cs.alignSelf,justify:cs.justifyContent,flex:cs.flex,maxH:cs.maxHeight,overflow:cs.overflowY},
   lobby:{gtc:ls.gridTemplateColumns,gap:ls.gap,ai:ls.alignItems,ac:ls.alignContent,h:Math.round(lb.getBoundingClientRect().height)}}
 })
 console.log("==",tag,"==",JSON.stringify(r))
}
await br.close()
})()
