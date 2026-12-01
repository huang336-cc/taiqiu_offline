const puppeteer=require("puppeteer-core")
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:true,protocolTimeout:120000,
 args:["--no-sandbox","--disable-dev-shm-usage","--no-zygote","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--user-data-dir=/tmp/chrome-mc-"+Date.now()]})
const p=await br.newPage()
for(const [tag,url] of [["原型","http://127.0.0.1:8199/index.html"],["我的","http://127.0.0.1:8190/menu.html"]]){
 await p.setViewport({width:400,height:850,deviceScaleFactor:2})
 await p.goto(url,{waitUntil:"load"});await new Promise(r=>setTimeout(r,900))
 const r=await p.evaluate(()=>{
  const c=document.querySelector(".mode-card"); const s=getComputedStyle(c); const b=c.getBoundingClientRect()
  const ball=c.querySelector(".mode-ball"); const bs=ball?getComputedStyle(ball):null
  return {card:{w:Math.round(b.width),h:Math.round(b.height),fd:s.flexDirection,mh:s.minHeight,pad:s.padding,align:s.alignItems},
   ball: bs?{w:bs.width,h:bs.height}:null}
 })
 console.log("==",tag,"==",JSON.stringify(r))
}
await br.close()
})()
