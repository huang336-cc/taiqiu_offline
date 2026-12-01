const puppeteer=require("puppeteer-core")
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:true,args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--user-data-dir=/tmp/dg4-"+Date.now()]})
const p=await br.newPage();await p.setViewport({width:960,height:540})
await p.goto("http://127.0.0.1:8190/menu.html?theme=felt",{waitUntil:"load"});await sleep(600)
const r=await p.evaluate(()=>{
 const out=[]
 const walk=(rules,ctx)=>{
  for(const rule of rules){
   if(rule.type===4 || rule.cssRules){ // media/supports
    const cond=rule.conditionText||''
    const matches = rule.type===4 ? matchMedia(cond).matches : true
    walk(rule.cssRules, ctx+' @media('+cond+')['+matches+']')
   } else if(rule.selectorText){
    if(/\.lobby\b/.test(rule.selectorText)){
     const st=rule.style
     if(st.display||st.gridTemplateColumns)
       out.push({sel:rule.selectorText.slice(0,80),ctx,display:st.display,gtc:st.gridTemplateColumns})
    }
   }
  }
 }
 for(const ss of document.styleSheets){try{walk(ss.cssRules,'')}catch(e){}}
 return out
})
console.log(JSON.stringify(r,null,1));await br.close()
})().catch(e=>{console.error(e);process.exit(1)})
