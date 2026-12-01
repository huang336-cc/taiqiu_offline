const puppeteer=require("puppeteer-core")
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:true,protocolTimeout:120000,
 args:["--no-sandbox","--disable-dev-shm-usage","--no-zygote","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--user-data-dir=/tmp/chrome-gi-"+Date.now()]})
const p=await br.newPage();await p.setViewport({width:1070,height:506,isLandscape:true})
await p.goto("http://127.0.0.1:8190/menu.html",{waitUntil:"load"});await new Promise(r=>setTimeout(r,600))
const r=await p.evaluate(()=>{const g=document.querySelector("#screen-home .grain");return {styleAttr:g.getAttribute("style"),inlineOpacity:g.style.opacity,computed:getComputedStyle(g).opacity,animations:g.getAnimations().map(a=>({state:a.playState,name:a.animationName}))}})
console.log(JSON.stringify(r))
await br.close()
})().catch(e=>{console.error(e);process.exit(1)})
