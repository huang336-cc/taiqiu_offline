const puppeteer=require("puppeteer-core")
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:true,args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--user-data-dir=/tmp/dg2-"+Date.now()]})
const p=await br.newPage();await p.setViewport({width:960,height:540})
await p.goto("http://127.0.0.1:8190/menu.html?theme=felt",{waitUntil:"load"});await sleep(600)
const r=await p.evaluate(()=>{
 const g=s=>{const e=document.querySelector(s);if(!e)return null;const c=getComputedStyle(e);const b=e.getBoundingClientRect();return {disp:c.display,gtc:c.gridTemplateColumns,vis:c.visibility,op:c.opacity,pos:c.position,x:+b.x.toFixed(0),y:+b.y.toFixed(0),w:+b.width.toFixed(0),h:+b.height.toFixed(0)}}
 return {lobby:g('#lobby'),hero:g('#screen-home .hero'),heroArt:g('#heroArt'),console:g('.console'),dock:g('.dock'),lobbyChildren:[...document.querySelector('#lobby').children].map(c=>({cls:c.className,x:+c.getBoundingClientRect().x.toFixed(0),w:+c.getBoundingClientRect().width.toFixed(0)}))}
})
console.log(JSON.stringify(r,null,1));await br.close()
})().catch(e=>{console.error(e);process.exit(1)})
