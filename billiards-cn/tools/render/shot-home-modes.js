const puppeteer=require("puppeteer-core")
const fs=require("fs")
const BASE="http://127.0.0.1:8191"
const OUT="/workspace/home-v2-modes"
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
;(async()=>{
fs.mkdirSync(OUT,{recursive:true})
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:false,args:["--no-sandbox","--hide-scrollbars","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--window-size=1300,700","--user-data-dir=/tmp/chm"+Date.now()]})
const p=await br.newPage()
const errs=[]; p.on("pageerror",e=>errs.push(String(e.message)))
for(const vp of [{n:"1200x540",w:1200,h:540},{n:"844x390",w:844,h:390}]){
  await p.setViewport({width:vp.w,height:vp.h})
  for(const t of ["ivory","felt","midnight"]){
    await p.goto(`${BASE}/menu.html?theme=${t}`,{waitUntil:"load"}); await sleep(600)
    for(const r of ["nineball","eightball","snooker","threecushion"]){
      await p.click(`.mode-card[data-rule="${r}"]`); await sleep(350)
      const name=await p.evaluate(()=>document.getElementById("heroName").textContent)
      const n=await p.evaluate(()=>document.querySelectorAll("#heroArt .pv-hb").length)
      console.log(vp.n,t,r,name,"balls:",n)
      await p.screenshot({path:`${OUT}/${vp.n}-${t}-${r}.png`})
    }
  }
}
console.log("ERRORS",errs.length,errs.slice(0,3))
await br.close()})().catch(e=>{console.error(e);process.exit(1)})
