const puppeteer=require("puppeteer-core")
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:true,protocolTimeout:120000,
 args:["--no-sandbox","--disable-dev-shm-usage","--no-zygote","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--user-data-dir=/tmp/chrome-gap-"+Date.now()]})
const p=await br.newPage()
for(const [tag,url] of [["原型","http://127.0.0.1:8199/index.html"],["我的","http://127.0.0.1:8190/menu.html"]]){
 await p.setViewport({width:1200,height:540,isLandscape:true,deviceScaleFactor:2})
 await p.goto(url,{waitUntil:"load"});await new Promise(r=>setTimeout(r,900))
 const r=await p.evaluate(()=>{
  const con=document.querySelector(".console"); const cs=getComputedStyle(con)
  const blocks=[...con.children].map(c=>{const b=c.getBoundingClientRect();return{cls:String(c.className).slice(0,28),y:Math.round(b.top),h:Math.round(b.height)}})
  const brs=[...document.querySelectorAll(".block")].map(c=>{const b=c.getBoundingClientRect();const s=getComputedStyle(c);return{cls:String(c.className).slice(0,28),y:Math.round(b.top),h:Math.round(b.height),mt:s.marginTop,pt:s.paddingTop}})
  return {consoleGap:cs.gap, consolePad:cs.padding, consoleH:Math.round(con.getBoundingClientRect().height), blocks, brs}
 })
 console.log("==",tag,"==",JSON.stringify(r,null,1))
}
await br.close()
})()
