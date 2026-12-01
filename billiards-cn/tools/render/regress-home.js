const puppeteer=require("puppeteer-core")
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:false,args:["--no-sandbox","--hide-scrollbars","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--window-size=1300,800","--user-data-dir=/tmp/chr"+Date.now()]})
const p=await br.newPage(); await p.setViewport({width:1200,height:540})
const errs=[];p.on("pageerror",e=>errs.push(String(e.message)))
await p.goto("http://127.0.0.1:8191/menu.html",{waitUntil:"load"}); await sleep(600)
// 进设置再返回
await p.click("#btnSettings"); await sleep(500)
let a=await p.evaluate(()=>({home:document.getElementById("screen-home").classList.contains("active"),settings:document.getElementById("screen-settings").classList.contains("active")}))
// 返回
await p.evaluate(()=>window.__menuShowScreen("home")); await sleep(500)
let b=await p.evaluate(()=>{const h=document.getElementById("screen-home");const r=h.getBoundingClientRect();return{active:h.classList.contains("active"),w:r.width,h:r.height,svg:!!document.querySelector("#heroArt svg")}})
// 局域网面板
await p.click("#btnLanEntry"); await sleep(600)
let c=await p.evaluate(()=>{const el=document.getElementById("lanPanel");return{hidden:el.hasAttribute("hidden"),vis:el.getBoundingClientRect().width>0}})
await p.evaluate(()=>{const b=document.getElementById("lanClose");if(b)b.click()}); await sleep(400)
let d=await p.evaluate(()=>document.getElementById("lanPanel").hasAttribute("hidden"))
console.log(JSON.stringify({toSettings:a,back:b,lanOpen:c,lanClosed:d,errs},null,1))
await br.close()})()
