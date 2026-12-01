const puppeteer=require("puppeteer-core")
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:true,args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--user-data-dir=/tmp/dd-"+Date.now()]})
const p=await br.newPage();await p.setViewport({width:1280,height:720})
await p.goto("http://127.0.0.1:8190/menu.html?theme=ivory",{waitUntil:"load"});await sleep(600)
const r=await p.evaluate(()=>{
 const g=e=>{const c=getComputedStyle(e),b=e.getBoundingClientRect();return {disp:c.display,flex:c.flex,minW:c.minWidth,x:+b.x.toFixed(0),w:+b.width.toFixed(0),h:+b.height.toFixed(0)}}
 const dock=document.querySelector('.dock'), acts=document.querySelector('.dock-actions')
 return {dock:g(dock),dockDisplay:getComputedStyle(dock).display,gridArea:getComputedStyle(dock).gridArea,
  summary:document.querySelector('.dock-summary')?g(document.querySelector('.dock-summary')):null,
  actions:g(acts),
  btns:[...acts.children].map(b=>({id:b.id,cls:b.className.slice(0,30),...g(b)}))}
})
console.log(JSON.stringify(r,null,1));await br.close()
})().catch(e=>{console.error(e);process.exit(1)})
