const puppeteer=require("puppeteer-core")
const BASE="http://127.0.0.1:8190"
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:false,protocolTimeout:300000,
 args:["--no-sandbox","--hide-scrollbars","--disable-dev-shm-usage","--no-zygote","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--user-data-dir=/tmp/chrome-grain-"+Date.now()]})
const p=await br.newPage();await p.setViewport({width:1070,height:506,isLandscape:true})
await p.goto(BASE+"/menu.html",{waitUntil:"load"});await sleep(700)
for(const t of ["ivory","felt","midnight"]){
 await p.evaluate(t=>{document.documentElement.setAttribute("data-ui-theme",t);document.documentElement.setAttribute("data-home-theme",t)},t)
 await sleep(200)
 const r=await p.evaluate(()=>{
  const g=document.querySelector("#screen-home .grain")
  const gs=getComputedStyle(g)
  return {theme:document.documentElement.getAttribute("data-ui-theme"),
   grainVar:getComputedStyle(document.documentElement).getPropertyValue("--grain"),
   grainVarOnEl:gs.getPropertyValue("--grain"),
   opacity:gs.opacity, position:gs.position, zIndex:gs.zIndex, display:gs.display, mixBlend:gs.mixBlendMode}
 })
 console.log(JSON.stringify(r))
}
await br.close()
})().catch(e=>{console.error(e);process.exit(1)})
