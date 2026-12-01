const puppeteer=require("puppeteer-core")
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:true,args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--user-data-dir=/tmp/dg-"+Date.now()]})
const p=await br.newPage();await p.setViewport({width:960,height:540})
await p.goto("http://127.0.0.1:8190/menu.html?theme=felt",{waitUntil:"load"});await sleep(600)
const r=await p.evaluate(()=>{
 const found=[]
 for(const ss of document.styleSheets){
  let rules;try{rules=ss.cssRules}catch(e){continue}
  const walk=(rs,media)=>{for(const rule of rs){
   if(rule.cssRules){walk(rule.cssRules, rule.conditionText||media||'');continue}
   if(!rule.selectorText)continue
   if(/\.lobby/.test(rule.selectorText)){
    const st=rule.style
    if(st.gridTemplateColumns||st.display){
     found.push({sel:rule.selectorText.slice(0,90),media:media||'-',display:st.display,gtc:st.gridTemplateColumns})
    }
   }
  }}
  walk(rules,'')
 }
 return found
})
console.log(JSON.stringify(r,null,1));await br.close()
})().catch(e=>{console.error(e);process.exit(1)})
