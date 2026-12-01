const puppeteer=require("puppeteer-core")
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:true,args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage","--user-data-dir=/tmp/chk-"+Date.now()]})
const p=await br.newPage()
for(const t of ["ivory","felt","midnight"]){
  await p.goto("http://127.0.0.1:8190/menu.html",{waitUntil:"load"})
  await p.evaluate(t=>{let o={};try{o=JSON.parse(localStorage.getItem("billiards_cn_settings_v1")||"{}")}catch(e){};o.uiTheme=t;localStorage.setItem("billiards_cn_settings_v1",JSON.stringify(o))},t)
  await p.goto("http://127.0.0.1:8190/play.html?debug=1&practice",{waitUntil:"load",timeout:90000})
  const t0=Date.now();while(Date.now()-t0<60000){if(await p.evaluate(()=>!!(globalThis.__bc?.container?.view?.scene)).catch(()=>false))break;await sleep(200)}
  await sleep(500)
  const r=await p.evaluate(()=>{
    const cs=getComputedStyle(document.documentElement)
    const card=document.querySelector(".score-card")
    const ccs=card?getComputedStyle(card):null
    return {
      theme:document.documentElement.getAttribute("data-ui-theme"),
      wood1:cs.getPropertyValue("--sc-wood-1").trim(),
      wood2:cs.getPropertyValue("--sc-wood-2").trim(),
      gold:cs.getPropertyValue("--sc-gold").trim(),
      cardBg:ccs?ccs.backgroundImage:"no-card",
    }
  })
  console.log(t, JSON.stringify(r))
}
await br.close()
})().catch(e=>{console.error(e);process.exit(1)})
