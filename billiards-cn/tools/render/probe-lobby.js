const puppeteer=require("puppeteer-core")
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:true,protocolTimeout:120000,
 args:["--no-sandbox","--disable-dev-shm-usage","--no-zygote","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--user-data-dir=/tmp/chrome-lb-"+Date.now()]})
const p=await br.newPage();await p.setViewport({width:1280,height:800,deviceScaleFactor:2})
await p.goto("http://127.0.0.1:8199/index.html",{waitUntil:"load"});await new Promise(r=>setTimeout(r,900))
const cdp=await p.target().createCDPSession();await cdp.send("DOM.enable");await cdp.send("CSS.enable")
const {root}=await cdp.send("DOM.getDocument")
const {nodeId}=await cdp.send("DOM.querySelector",{nodeId:root.nodeId,selector:".lobby"})
const m=await cdp.send("CSS.getMatchedStylesForNode",{nodeId})
console.log("=== .lobby 匹配规则 ===")
for(const e of m.matchedCSSRules){
  const keep=e.rule.style.cssProperties.filter(x=>["display","grid-template-columns","grid-template-areas","grid-template-rows","gap","flex-direction"].includes(x.name))
  if(keep.length) console.log("  ",e.rule.selectorList.text,"=>",keep.map(k=>k.name+":"+k.value).join("; "),"| media:",(e.rule.media||[]).map(x=>x.text).join(",")||"-")
}
await br.close()
})()
