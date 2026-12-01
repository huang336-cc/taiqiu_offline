const puppeteer=require("puppeteer-core")
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:false,args:["--no-sandbox","--window-size=1000,600","--user-data-dir=/tmp/cw"+Date.now()]})
const p=await br.newPage(); await p.setViewport({width:960,height:540})
await p.goto("http://127.0.0.1:8191/menu.html?theme=ivory",{waitUntil:"load"}); await new Promise(r=>setTimeout(r,500))
const out=await p.evaluate(()=>{
  const hits=[]
  for(const ss of document.styleSheets){
    let rules; try{rules=ss.cssRules}catch(e){continue}
    for(const r of rules||[]){
      if(!r.selectorText) continue
      if(!/screen-home/.test(r.selectorText)) continue
      const st=r.style
      const keys=["display","gridTemplateColumns","gridTemplateRows","gap","padding","flexDirection","position","width","height","overflow","background","border","boxShadow"]
      const found={}
      for(const k of keys){ const v=st[k]; if(v) found[k]=v }
      if(Object.keys(found).length) hits.push({href:(ss.href||"inline").split("/").pop(), sel:r.selectorText.slice(0,120), ...found})
    }
  }
  return hits
})
console.log(JSON.stringify(out,null,1)); await br.close()})()
