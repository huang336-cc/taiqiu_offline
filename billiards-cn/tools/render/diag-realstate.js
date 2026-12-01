const puppeteer=require("puppeteer-core")
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:false,args:["--no-sandbox","--window-size=1300,700","--user-data-dir=/tmp/crs"+Date.now()]})
const p=await br.newPage(); await p.setViewport({width:1200,height:540})
await p.goto("http://127.0.0.1:8191/menu.html?theme=ivory",{waitUntil:"load"}); await new Promise(r=>setTimeout(r,500))
// 真实交互：点三库开伦玩法卡
await p.click('#modeGrid .mode-card[data-rule="threecushion"]'); await new Promise(r=>setTimeout(r,500))
const res=await p.evaluate(()=>{
 const btns=[...document.querySelectorAll("#opponentSeg .oppo")].map(b=>({t:b.textContent.trim().slice(0,3),disp:getComputedStyle(b).display}))
 return {btns, heroName:document.getElementById("heroName").textContent}
})
console.log(JSON.stringify(res,null,1)); await br.close()})()
