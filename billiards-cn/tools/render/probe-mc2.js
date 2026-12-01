const puppeteer=require("puppeteer-core")
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:true,protocolTimeout:120000,
 args:["--no-sandbox","--disable-dev-shm-usage","--no-zygote","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--user-data-dir=/tmp/chrome-mc2-"+Date.now()]})
const p=await br.newPage();await p.setViewport({width:400,height:850,deviceScaleFactor:2})
await p.goto("http://127.0.0.1:8190/menu.html",{waitUntil:"load"});await new Promise(r=>setTimeout(r,900))
const cdp=await p.target().createCDPSession();await cdp.send("DOM.enable");await cdp.send("CSS.enable")
const {root}=await cdp.send("DOM.getDocument")
const {nodeId}=await cdp.send("DOM.querySelector",{nodeId:root.nodeId,selector:".mode-card"})
const m=await cdp.send("CSS.getMatchedStylesForNode",{nodeId})
for(const e of m.matchedCSSRules){
  const o=e.rule.style.cssProperties.find(x=>x.name==="flex-direction")
  if(o) console.log(e.rule.selectorList.text,"=>",o.value,"| media:",(e.rule.media||[]).map(x=>x.text).join(",")||"-")
}
await br.close()
})()
