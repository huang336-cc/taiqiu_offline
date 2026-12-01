const puppeteer=require("puppeteer-core")
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:true,args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--user-data-dir=/tmp/dg5-"+Date.now()]})
const p=await br.newPage();await p.setViewport({width:960,height:540})
await p.goto("http://127.0.0.1:8190/menu.html?theme=felt",{waitUntil:"load"});await sleep(600)
const r=await p.evaluate(()=>{
 const ss=[...document.styleSheets].find(s=>(s.href||'').includes('home-v2'))
 const rules=[...ss.cssRules]
 return {count:rules.length, sample:rules.slice(0,8).map(r=>({type:r.type,sel:r.selectorText||'',css:(r.cssText||'').slice(0,70)})),
   lobbyRules:rules.filter(r=>/lobby/.test(r.cssText||'')).map(r=>({type:r.type,css:(r.cssText||'').slice(0,120)}))}
})
console.log(JSON.stringify(r,null,1));await br.close()
})().catch(e=>{console.error(e);process.exit(1)})
