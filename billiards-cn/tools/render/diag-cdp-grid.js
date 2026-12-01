const puppeteer=require("puppeteer-core")
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:false,args:["--no-sandbox","--window-size=1000,600","--user-data-dir=/tmp/cg"+Date.now()]})
const p=await br.newPage(); await p.setViewport({width:960,height:540})
await p.goto("http://127.0.0.1:8191/menu.html?theme=ivory",{waitUntil:"load"}); await new Promise(r=>setTimeout(r,500))
const client=await p.target().createCDPSession()
await client.send("DOM.enable"); await client.send("CSS.enable")
const {root}=await client.send("DOM.getDocument")
const {nodeId}=await client.send("DOM.querySelector",{nodeId:root.nodeId,selector:"#screen-home"})
const m=await client.send("CSS.getMatchedStylesForNode",{nodeId})
const found=[]
for(const r of m.matchedCSSRules||[]){
  const props=(r.rule.style.cssProperties||[]).filter(x=>/grid|display|gap/.test(x.name))
  if(props.length) found.push({sel:r.rule.selectorList.text.slice(0,80), origin:r.rule.origin, props:props.map(x=>x.name+": "+x.value)})
}
const inline=(m.inlineStyle&&m.inlineStyle.cssProperties||[]).filter(x=>/grid|display/.test(x.name)).map(x=>x.name+": "+x.value)
const cs=await p.evaluate(()=>{const c=getComputedStyle(document.getElementById("screen-home"));return{flow:c.gridAutoFlow,cols:c.gridTemplateColumns,rows:c.gridTemplateRows,display:c.display}})
console.log(JSON.stringify({found,inline,cs},null,1))
await br.close()})()
