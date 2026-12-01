const puppeteer=require("puppeteer-core")
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:false,args:["--no-sandbox","--window-size=1300,700","--user-data-dir=/tmp/cb"+Date.now()]})
const p=await br.newPage(); await p.setViewport({width:1200,height:540})
await p.goto("http://127.0.0.1:8191/menu.html?theme=ivory",{waitUntil:"load"}); await new Promise(r=>setTimeout(r,600))
console.log(JSON.stringify(await p.evaluate(()=>{
 const gs=[...document.querySelectorAll("#heroArt .pv-hb")];
 return {count:gs.length, transforms:gs.map(g=>g.getAttribute("transform")), nums:gs.map(g=>g.querySelector(".pv-hb-num")?.textContent||"-")}
}),null,1)); await br.close()})()
