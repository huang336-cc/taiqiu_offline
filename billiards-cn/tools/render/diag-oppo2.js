const puppeteer=require("puppeteer-core")
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:false,args:["--no-sandbox","--window-size=1300,700","--user-data-dir=/tmp/co2"+Date.now()]})
const p=await br.newPage(); await p.setViewport({width:1200,height:540})
await p.goto("https://a7b9dc0cd0da80587.app.workbuddy.host/menu.html?theme=ivory&sharecode=I67DJCFW6E",{waitUntil:"load"})
await p.evaluate(()=>{localStorage.setItem("billiards_cn_settings_v1", JSON.stringify({lastRule:"threecushion",scene:"tea",cue:"auto",lastOpponent:"solo",uiTheme:"ivory"}))})
await p.reload({waitUntil:"load"}); await new Promise(r=>setTimeout(r,800))
console.log(JSON.stringify(await p.evaluate(()=>{
 const btns=[...document.querySelectorAll("#opponentSeg .oppo")].map(b=>{const r=b.getBoundingClientRect(),c=getComputedStyle(b);return{txt:b.textContent.trim().slice(0,3),disp:c.display,vis:c.visibility,op:c.opacity,x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)}})
 const grid=document.querySelector("#opponentSeg"); const gr=grid.getBoundingClientRect(),gc=getComputedStyle(grid)
 return {grid:{x:Math.round(gr.x),y:Math.round(gr.y),w:Math.round(gr.width),h:Math.round(gr.height),disp:gc.display,cols:gc.gridTemplateColumns,overflow:gc.overflow},btns}
}),null,1)); await br.close()})()
