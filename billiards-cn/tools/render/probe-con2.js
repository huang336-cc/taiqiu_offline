const puppeteer=require("puppeteer-core")
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:true,protocolTimeout:120000,
 args:["--no-sandbox","--disable-dev-shm-usage","--no-zygote","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--user-data-dir=/tmp/chrome-cn2-"+Date.now()]})
const p=await br.newPage()
for(const [tag,url] of [["原型","http://127.0.0.1:8199/index.html"],["我的","http://127.0.0.1:8190/menu.html"]]){
 await p.setViewport({width:1280,height:800,deviceScaleFactor:2})
 await p.goto(url,{waitUntil:"load"});await new Promise(r=>setTimeout(r,900))
 const r=await p.evaluate(()=>{
  const con=document.querySelector(".console"); const cs=getComputedStyle(con)
  const kids=[...con.children].map(c=>{const b=c.getBoundingClientRect();const s=getComputedStyle(c)
   return {cls:String(c.className).slice(0,24),y:Math.round(b.top),h:Math.round(b.height),flex:s.flex,gap:s.gap}})
  return {console:{pad:cs.padding,gap:cs.gap,disp:cs.display,fd:cs.flexDirection,align:cs.alignItems},kids}
 })
 console.log("==",tag,"==",JSON.stringify(r))
}
await br.close()
})()
