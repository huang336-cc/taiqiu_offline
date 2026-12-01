const puppeteer=require("puppeteer-core")
const fs=require("fs")
const OUT="/workspace/proto-baseline"; fs.mkdirSync(OUT,{recursive:true})
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:false,args:["--no-sandbox","--hide-scrollbars","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--window-size=1300,700","--user-data-dir=/tmp/cproto"+Date.now()]})
const p=await br.newPage()
const errs=[];p.on("pageerror",e=>errs.push(String(e.message)))
for(const vp of [{n:"1200x540",w:1200,h:540},{n:"960x540",w:960,h:540},{n:"540x960",w:540,h:960}]){
 for(const t of ["ivory","felt","midnight"]){
  await p.setViewport({width:vp.w,height:vp.h})
  await p.goto("http://127.0.0.1:8199/index.html",{waitUntil:"load"}); await sleep(400)
  await p.evaluate((t)=>{document.documentElement.setAttribute("data-theme",t)},t); await sleep(300)
  await p.screenshot({path:`${OUT}/${t}-${vp.n}.png`})
 }
}
console.log("ERRORS",errs.length,errs.slice(0,2))
await br.close()})().catch(e=>{console.error(e);process.exit(1)})
