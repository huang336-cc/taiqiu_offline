const puppeteer=require("puppeteer-core")
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:true,args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--user-data-dir=/tmp/diag-"+Date.now()]})
const p=await br.newPage();await p.setViewport({width:960,height:540})
await p.goto("http://127.0.0.1:8190/menu.html?theme=felt",{waitUntil:"load"});await sleep(500)
const r=await p.evaluate(()=>{
 const q=s=>{const e=document.querySelector(s);if(!e)return "NONE";const c=getComputedStyle(e);const b=e.getBoundingClientRect();return {display:c.display,position:c.position,flexDir:c.flexDirection,gridCols:c.gridTemplateColumns,rect:[+b.x.toFixed(0),+b.y.toFixed(0),+b.width.toFixed(0),+b.height.toFixed(0)]}}
 return {app:q(".app"),home:q("#screen-home"),topbar:q(".topbar"),lobby:q(".lobby"),hero:q(".hero"),console:q(".console"),dock:q(".dock"),
  media:{landscape:matchMedia("(orientation: landscape)").matches,maxh:matchMedia("(max-height: 620px)").matches}}
})
console.log(JSON.stringify(r,null,1));await br.close()
})().catch(e=>{console.error(e);process.exit(1)})
