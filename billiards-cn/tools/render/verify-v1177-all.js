/* v1.17.7 综合验收：横排宽卡 + 玩法单高亮 + 对手高亮 + 弹窗无闪烁 + 规则填充 */
const puppeteer=require("puppeteer-core")
const arg=process.argv.find(a=>a.startsWith("--base="))
const BASE=arg?arg.slice(7):"http://127.0.0.1:8190"
function mkUrl(b){if(b.indexOf("sharecode=")>=0){const u=new URL(b);u.pathname=u.pathname.replace(/\/?$/,"/")+"menu.html";return u.toString()}return b.replace(/\/$/,"")+"/menu.html"}
const url=mkUrl(BASE)
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:true,protocolTimeout:300000,
 args:["--no-sandbox","--hide-scrollbars","--disable-dev-shm-usage","--no-zygote","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--allow-file-access-from-files","--user-data-dir=/tmp/chrome-v1177-"+Date.now()]})
const results=[]
const chk=(n,ok,d)=>{results.push({n,ok,d});console.log((ok?"PASS":"FAIL"),n,d||"")}

// --- 横排宽卡 + 单高亮 --- for two viewports
for(const vp of [{w:1080,h:510,l:"横屏"},{w:412,h:915,l:"竖屏"}]){
 const p=await br.newPage();await p.setViewport({width:vp.w,height:vp.h,deviceScaleFactor:2})
 await p.goto(url,{waitUntil:"load",timeout:90000})
 await p.evaluate(()=>{try{const k="billiards_cn_settings_v1";const s=JSON.parse(localStorage.getItem(k)||"{}");s.lastRule="eightball";s.lastOpponent="solo";localStorage.setItem(k,JSON.stringify(s))}catch(e){}})
 await p.reload({waitUntil:"load",timeout:90000});await new Promise(r=>setTimeout(r,1000))
 const st=await p.evaluate(()=>{
   const skins=[...document.querySelectorAll('#customRows .skin-card')].map(c=>{const r=c.getBoundingClientRect();return{w:Math.round(r.width),h:Math.round(r.height),dir:getComputedStyle(c).flexDirection}})
   const selModes=[...document.querySelectorAll('.mode-card')].filter(m=>m.classList.contains('selected')).map(m=>m.getAttribute('data-rule'))
   return {skins,selModes}
 })
 chk(vp.l+"球台外观横排宽卡",st.skins.length===2&&st.skins.every(s=>s.dir==="row"&&s.w>=120),JSON.stringify(st.skins))
 chk(vp.l+"玩法单高亮(八球)",st.selModes.length===1&&st.selModes[0]==="eightball",JSON.stringify(st.selModes))
 await p.close()
}

// --- 弹窗无闪烁（逐帧 opacity）---
{
 const p=await br.newPage();await p.setViewport({width:960,height:540,deviceScaleFactor:2})
 await p.goto(url,{waitUntil:"load",timeout:90000})
 await p.evaluate(()=>{try{const k="billiards_cn_settings_v1";const s=JSON.parse(localStorage.getItem(k)||"{}");s.lastOpponent="solo";localStorage.setItem(k,JSON.stringify(s))}catch(e){}})
 await p.reload({waitUntil:"load",timeout:90000});await new Promise(r=>setTimeout(r,1000))
 await p.evaluate(()=>{window.__f=[];const el=document.getElementById('lanPanel');function t(){if(el&&!el.hidden)window.__f.push(+getComputedStyle(el).opacity);requestAnimationFrame(t)}requestAnimationFrame(t)})
 await p.click('#btnLanEntry');await new Promise(r=>setTimeout(r,1200))
 const f=await p.evaluate(()=>window.__f);const dips=f.filter(o=>o<0.9)
 chk("弹窗无闪烁(opacity全程=1)",f.length>5&&dips.length===0,"帧数="+f.length+" 谷值="+dips.length)
 await p.close()
}

// --- 规则页有内容 ---
{
 const p=await br.newPage();await p.setViewport({width:960,height:540,deviceScaleFactor:2})
 await p.goto(url,{waitUntil:"load",timeout:90000});await new Promise(r=>setTimeout(r,900))
 await p.click('#btnRules');await new Promise(r=>setTimeout(r,400))
 const body=await p.evaluate(()=>(document.getElementById('rulesBody')?.innerHTML||'').length)
 chk("规则页有内容",body>50,"正文长度="+body)
 await p.close()
}
await br.close()
const pass=results.filter(r=>r.ok).length
console.log("总计:",pass+"/"+results.length,pass===results.length?"全绿":"有失败")
process.exit(pass===results.length?0:1)
})().catch(e=>{console.error(e);process.exit(1)})
