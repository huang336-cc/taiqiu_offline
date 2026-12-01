const puppeteer=require("puppeteer-core")
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:true,args:["--no-sandbox","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--user-data-dir=/tmp/lt-"+Date.now()]})
const p=await br.newPage();await p.setViewport({width:960,height:540})
await p.goto("http://127.0.0.1:8190/menu.html",{waitUntil:"load"});await sleep(800)
const r=await p.evaluate(()=>{
 const b=document.getElementById('btnLanEntry')
 const c=getComputedStyle(b),rect=b.getBoundingClientRect()
 // 用 elementFromPoint 检查点击位置实际命中谁
 const cx=rect.x+rect.width/2, cy=rect.y+rect.height/2
 const hit=document.elementFromPoint(cx,cy)
 return {cls:b.className,parent:b.parentElement.id,disp:c.display,vis:c.visibility,pe:c.pointerEvents,
  rect:[rect.x,rect.y,rect.width,rect.height],hit:hit?hit.tagName+'.'+hit.className:'none',
  hasListener:!!b.onclick, segBtns:[...document.querySelectorAll('#opponentSeg .seg-btn')].map(x=>x.id||x.dataset.opponent)}
})
console.log(JSON.stringify(r,null,1))
// 直接 DOM click
await p.evaluate(()=>document.getElementById('btnLanEntry').click());await sleep(300)
console.log('after dom click:',await p.evaluate(()=>({hidden:document.getElementById('lanPanel').hidden,active:document.querySelector('#opponentSeg .seg-btn.active')?.dataset.opponent})))
await br.close()
})().catch(e=>{console.error(e);process.exit(1)})
