const puppeteer=require("puppeteer-core")
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:false,args:["--no-sandbox","--window-size=1300,700","--user-data-dir=/tmp/cv17"+Date.now()]})
const p=await br.newPage(); await p.setViewport({width:1200,height:540})
await p.goto("http://127.0.0.1:8191/menu.html?theme=ivory",{waitUntil:"load"}); await new Promise(r=>setTimeout(r,600))
console.log(JSON.stringify(await p.evaluate(()=>{
 const q=s=>{const e=document.querySelector(s);if(!e)return null;const r=e.getBoundingClientRect(),c=getComputedStyle(e);return{x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height),display:c.display,gridAreas:c.gridTemplateAreas,gridCols:c.gridTemplateColumns,pos:c.position}}
 return {home:q("#screen-home"),topbar:q("#screen-home .topbar"),lobby:q("#screen-home .lobby"),hero:q("#screen-home .hero"),console:q("#screen-home .console"),dock:q("#screen-home .dock"),art:q("#heroArt svg")}
}),null,1)); await br.close()})()
