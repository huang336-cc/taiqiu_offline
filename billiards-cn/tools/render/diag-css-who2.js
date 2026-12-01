const puppeteer=require("puppeteer-core")
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:false,args:["--no-sandbox","--window-size=1000,600","--user-data-dir=/tmp/cw2"+Date.now()]})
const p=await br.newPage(); await p.setViewport({width:960,height:540})
await p.goto("http://127.0.0.1:8191/menu.html?theme=ivory",{waitUntil:"load"}); await new Promise(r=>setTimeout(r,500))
const out=await p.evaluate(()=>{
  const hits=[]
  const walk=(rules,ctx)=>{
    for(const r of rules||[]){
      if(r.cssRules && r.type!==1){ walk(r.cssRules, ctx+" / "+(r.conditionText||r.name||"@"+r.type)); continue }
      if(!r.selectorText) continue
      if(!/screen-home/.test(r.selectorText)) continue
      const v=(n)=>r.style.getPropertyValue(n)
      if(v("grid-template-columns")||v("grid-template-rows")||v("display"))
        hits.push({ctx, sel:r.selectorText.slice(0,100), cols:v("grid-template-columns"), rows:v("grid-template-rows"), display:v("display")})
    }
  }
  for(const ss of document.styleSheets){ let rs; try{rs=ss.cssRules}catch(e){continue} walk(rs,(ss.href||"inline").split("/").pop()) }
  return hits
})
console.log(JSON.stringify(out,null,1)); await br.close()})()
