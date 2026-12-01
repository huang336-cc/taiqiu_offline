const puppeteer=require("puppeteer-core")
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:true,protocolTimeout:120000,
 args:["--no-sandbox","--disable-dev-shm-usage","--no-zygote","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--user-data-dir=/tmp/chrome-h2-"+Date.now()]})
const p=await br.newPage()
for(const [tag,url] of [["原型","http://127.0.0.1:8199/index.html"],["我的","http://127.0.0.1:8190/menu.html"]]){
 await p.setViewport({width:1200,height:540,isLandscape:true,deviceScaleFactor:2})
 await p.goto(url,{waitUntil:"load"});await new Promise(r=>setTimeout(r,900))
 const r=await p.evaluate(()=>{
  const g=s=>{const e=document.querySelector(s);if(!e)return null;const b=e.getBoundingClientRect();const c=getComputedStyle(e)
   return {y:Math.round(b.top),h:Math.round(b.height),pad:c.padding,mh:c.minHeight,mx:c.margin}}
  const shEl = document.getElementById("screen-home") || document.body
  const root = getComputedStyle(shEl)
  return { screenHome: { pad: root.padding, gtr: root.gridTemplateRows, gtc: root.gridTemplateColumns, rowGap: root.rowGap, alignContent: root.alignContent, h: Math.round(shEl.getBoundingClientRect().height) },
   topbar:g(".topbar"), hero:g(".hero"), heroHead:g(".hero-head"), heroArt:g(".hero-art"), heroFoot:g(".hero-foot"), dock:g(".dock")}
 })
 console.log("==",tag,"==",JSON.stringify(r))
}
await br.close()
})()
