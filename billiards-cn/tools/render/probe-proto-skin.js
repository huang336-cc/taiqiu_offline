const puppeteer=require("puppeteer-core")
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:true,protocolTimeout:120000,
 args:["--no-sandbox","--disable-dev-shm-usage","--no-zygote","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--user-data-dir=/tmp/chrome-ps-"+Date.now()]})
const p=await br.newPage();await p.setViewport({width:1200,height:540,isLandscape:true,deviceScaleFactor:2})
await p.goto("http://127.0.0.1:8199/index.html",{waitUntil:"load"});await new Promise(r=>setTimeout(r,900))
const r=await p.evaluate(()=>{
 const card=document.querySelector(".skin-card")
 const ccs=getComputedStyle(card)
 const kids=[...card.children].map(c=>{const b=c.getBoundingClientRect();const cs=getComputedStyle(c)
  return {cls:String(c.className).slice(0,30),x:Math.round(b.left),y:Math.round(b.top),w:Math.round(b.width),h:Math.round(b.height),disp:cs.display,ml:cs.marginLeft,fs:cs.fontSize}})
 const b=card.getBoundingClientRect()
 return {card:{x:Math.round(b.left),y:Math.round(b.top),w:Math.round(b.width),h:Math.round(b.height)},
  flexDirection:ccs.flexDirection,alignItems:ccs.alignItems,justifyContent:ccs.justifyContent,padding:ccs.padding,
  kids, html: card.outerHTML.slice(0,400)}
})
console.log(JSON.stringify(r,null,1))
await br.close()
})()
