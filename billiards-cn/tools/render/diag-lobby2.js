const puppeteer=require("puppeteer-core")
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:false,args:["--no-sandbox","--hide-scrollbars","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--window-size=1000,600","--user-data-dir=/tmp/cd"+Date.now()]})
const p=await br.newPage(); await p.setViewport({width:1200,height:540})
await p.goto("http://127.0.0.1:8191/menu.html?theme=ivory",{waitUntil:"load"}); await new Promise(r=>setTimeout(r,600))
const out=await p.evaluate(()=>{
 const pick=(sel)=>{const e=document.querySelector(sel); if(!e) return null; const r=e.getBoundingClientRect(); const c=getComputedStyle(e);
  return {sel,x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height),display:c.display,pos:c.position,flex:c.flex,cols:c.gridTemplateColumns,rows:c.gridTemplateRows,justifyItems:c.justifyItems,alignItems:c.alignItems,justifyContent:c.justifyContent,maxW:c.maxWidth,width:c.width,minW:c.minWidth,pad:c.padding,gap:c.gap};};
 return {app:pick(".app"),home:pick("#screen-home"),lobby:pick("#lobby"),hero:pick("#screen-home .hero"),console:pick("#screen-home .console"),topbar:pick("#screen-home .topbar"),dock:pick("#screen-home .dock"),art:pick("#heroArt")};
})
console.log(JSON.stringify(out,null,1)); await br.close()})()
