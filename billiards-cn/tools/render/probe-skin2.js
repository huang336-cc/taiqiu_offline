const puppeteer=require("puppeteer-core")
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:true,protocolTimeout:120000,
 args:["--no-sandbox","--disable-dev-shm-usage","--no-zygote","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--user-data-dir=/tmp/chrome-sk2-"+Date.now()]})
const p=await br.newPage();await p.setViewport({width:1200,height:540,isLandscape:true,deviceScaleFactor:2})
await p.goto("http://127.0.0.1:8190/menu.html",{waitUntil:"load"});await new Promise(r=>setTimeout(r,900))
const r=await p.evaluate(()=>{
 const card=document.querySelector(".skin-card")
 const ccs=getComputedStyle(card)
 const kids=[...card.children].map(c=>{
   const b=c.getBoundingClientRect(); const cs=getComputedStyle(c)
   return {cls:String(c.className), x:Math.round(b.left), w:Math.round(b.width),
     order:cs.order, ml:cs.marginLeft, mr:cs.marginRight, flex:cs.flex, disp:cs.display}
 })
 const t=card.querySelector(".skin-thumb"); const ts=getComputedStyle(t)
 return {cardRect:Math.round(card.getBoundingClientRect().left), cardW:Math.round(card.getBoundingClientRect().width),
   justifyContent:ccs.justifyContent, alignItems:ccs.alignItems, flexDirection:ccs.flexDirection, padding:ccs.padding,
   thumbOrder:ts.order, thumbMl:ts.marginLeft, kids}
})
console.log(JSON.stringify(r,null,1))
await br.close()
})()
