const puppeteer=require("puppeteer-core")
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:true,protocolTimeout:120000,
 args:["--no-sandbox","--disable-dev-shm-usage","--no-zygote","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--user-data-dir=/tmp/chrome-sk-"+Date.now()]})
const p=await br.newPage();await p.setViewport({width:1200,height:540,isLandscape:true,deviceScaleFactor:2})
await p.goto("http://127.0.0.1:8190/menu.html",{waitUntil:"load"});await new Promise(r=>setTimeout(r,900))
const r=await p.evaluate(()=>{
 const chain=[]
 let el=document.querySelector(".skin-row")
 while(el && el!==document.body){
  const cs=getComputedStyle(el); const b=el.getBoundingClientRect()
  chain.push({tag:el.tagName,cls:String(el.className).slice(0,50),
    w:Math.round(b.width), h:Math.round(b.height),
    display:cs.display, gtc:cs.gridTemplateColumns, flex:cs.flex, minW:cs.minWidth, pad:cs.padding})
  el=el.parentElement
 }
 const card=document.querySelector(".skin-card"); const ccs=getComputedStyle(card)
 return {chain, card:{w:Math.round(card.getBoundingClientRect().width), width:ccs.width, minW:ccs.minWidth, flex:ccs.flex, display:ccs.display, padding:ccs.padding, boxSizing:ccs.boxSizing, maxW:ccs.maxWidth}}
})
console.log(JSON.stringify(r,null,1))
await br.close()
})()
