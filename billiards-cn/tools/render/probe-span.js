const puppeteer=require("puppeteer-core")
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:true,protocolTimeout:120000,
 args:["--no-sandbox","--disable-dev-shm-usage","--no-zygote","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--user-data-dir=/tmp/chrome-sp-"+Date.now()]})
const p=await br.newPage();await p.setViewport({width:1200,height:540,isLandscape:true,deviceScaleFactor:2})
await p.goto("http://127.0.0.1:8190/menu.html",{waitUntil:"load"});await new Promise(r=>setTimeout(r,900))
const r=await p.evaluate(()=>{
 const sp=document.querySelector(".hero-title span")
 const cs=getComputedStyle(sp)
 const rules=[]
 for(const sheet of document.styleSheets){
  let list; try{list=sheet.cssRules}catch(e){continue}
  const walk=(rs,media)=>{ for(const r of rs){
    if(r.cssRules && !r.selectorText){ walk(r.cssRules, r.conditionText||media); continue }
    if(r.selectorText && /hero-title span/.test(r.selectorText) && r.style.fontSize){
      rules.push({sel:r.selectorText, fs:r.style.fontSize, imp:r.style.getPropertyPriority("font-size"), media:media||"-"})
    }
  }}
  walk(list,"")
 }
 return {computed:cs.fontSize, inline:sp.getAttribute("style"), rules}
})
console.log(JSON.stringify(r,null,1))
await br.close()
})()
