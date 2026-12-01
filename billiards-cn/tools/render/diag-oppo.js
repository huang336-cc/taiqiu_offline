const puppeteer=require("puppeteer-core")
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:false,args:["--no-sandbox","--window-size=1300,700","--user-data-dir=/tmp/co"+Date.now()]})
const p=await br.newPage(); await p.setViewport({width:1200,height:540})
await p.goto("http://127.0.0.1:8191/menu.html?theme=ivory",{waitUntil:"load"}); await new Promise(r=>setTimeout(r,600))
console.log(JSON.stringify(await p.evaluate(()=>{
 const q=s=>{const e=document.querySelector(s);if(!e)return null;const r=e.getBoundingClientRect(),c=getComputedStyle(e);return{disp:c.display,cols:c.gridTemplateColumns,x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)}}
 const btns=[...document.querySelectorAll("#opponentSeg .oppo")].map(b=>{const r=b.getBoundingClientRect(),c=getComputedStyle(b);return{txt:b.textContent.trim().slice(0,4),disp:c.display,x:Math.round(r.x),w:Math.round(r.width)}})
 return {oppoGrid:q("#opponentSeg"),btns, block2:q("#screen-home .block:nth-of-type(2)")}
}),null,1)); await br.close()})()
