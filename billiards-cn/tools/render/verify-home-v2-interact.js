/** 首页 v2 交互验收（真实点击，验证按钮接线/主题联动/玩法切换） */
const puppeteer=require("puppeteer-core")
const fs=require("fs")
const BASE=(()=>{const h=process.argv.find(a=>a.startsWith("--base="));return h?h.split("=")[1]:"http://127.0.0.1:8190"})()
const OUT="/workspace/home-v2-interact"
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const results=[]
function chk(name, cond, info){results.push({name,ok:!!cond,info});console.log((cond?"PASS":"FAIL"),name,info||"")}
;(async()=>{
fs.mkdirSync(OUT,{recursive:true})
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:true,protocolTimeout:300000,
 args:["--no-sandbox","--hide-scrollbars","--disable-dev-shm-usage","--no-zygote","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--window-size=1000,700","--user-data-dir=/tmp/chrome-hvi-"+Date.now()]})
const p=await br.newPage();await p.setViewport({width:960,height:540})
const errs=[];p.on("pageerror",e=>errs.push(String(e.message)))
var url = `${BASE}/menu.html`
if (BASE.indexOf("127.0.0.1") < 0) url += "?sharecode=I67DJCFW6E"
await p.goto(url,{waitUntil:"load",timeout:90000})
// 清空存档从头测
await p.evaluate(()=>localStorage.removeItem("billiards_cn_settings_v1"))
await p.reload({waitUntil:"load"});await sleep(800)

// 1) 初始默认主题 ivory
let s=await p.evaluate(()=>({theme:document.documentElement.getAttribute('data-ui-theme'),
 dotOn:[...document.querySelectorAll('.theme-dot.on')].map(d=>d.dataset.themeValue),
 segOn:[...document.querySelectorAll('#uiThemeSeg .seg-btn.active')].map(b=>b.dataset.themeValue),
 hero:document.getElementById('heroName').textContent,
 art:!!document.querySelector('#heroArt svg'),
 dockMode:document.getElementById('dockMode').textContent}))
chk("默认主题ivory",s.theme==="ivory",s.theme)
chk("默认圆点高亮ivory",s.dotOn.join()==="ivory",JSON.stringify(s.dotOn))
chk("设置页文字按钮同步ivory",s.segOn.join()==="ivory",JSON.stringify(s.segOn))
chk("球台SVG已渲染",s.art,String(s.art))
chk("hero/dock显示九球",s.hero==="九球"&&s.dockMode==="九球",s.hero+"/"+s.dockMode)

// 2) 点击圆点切到 midnight → 存档 + 设置页文字按钮同步
await p.click('.theme-dot[data-theme-value="midnight"]');await sleep(500)
s=await p.evaluate(()=>({theme:document.documentElement.getAttribute('data-ui-theme'),
 home:document.documentElement.getAttribute('data-home-theme'),
 stored:JSON.parse(localStorage.getItem('billiards_cn_settings_v1')||'{}').uiTheme,
 segOn:[...document.querySelectorAll('#uiThemeSeg .seg-btn.active')].map(b=>b.dataset.themeValue),
 dotOn:[...document.querySelectorAll('.theme-dot.on')].map(d=>d.dataset.themeValue)}))
chk("圆点切换主题=midnight",s.theme==="midnight",s.theme)
chk("data-home-theme同步",s.home==="midnight",s.home)
chk("主题写入存档",s.stored==="midnight",s.stored)
chk("设置页文字按钮跟随圆点",s.segOn.join()==="midnight",JSON.stringify(s.segOn))

// 3) 反向：点设置页文字按钮 felt → 圆点同步
await p.evaluate(()=>window.__menuShowScreen('settings'));await sleep(300)
await p.click('#uiThemeSeg .seg-btn[data-theme-value="felt"]');await sleep(400)
s=await p.evaluate(()=>({theme:document.documentElement.getAttribute('data-ui-theme'),
 dotOn:[...document.querySelectorAll('.theme-dot.on')].map(d=>d.dataset.themeValue)}))
chk("文字按钮切felt",s.theme==="felt",s.theme)
chk("圆点跟随文字按钮",s.dotOn.join()==="felt",JSON.stringify(s.dotOn))
await p.evaluate(()=>window.__menuShowScreen('home'));await sleep(300)

// 4) 玩法切换到斯诺克 → hero/dock/球台更新
await p.click('.mode-card[data-rule="snooker"]');await sleep(500)
s=await p.evaluate(()=>({hero:document.getElementById('heroName').textContent,
 en:document.getElementById('heroEn').textContent,
 dock:document.getElementById('dockMode').textContent,
 balls:document.querySelectorAll('#heroArt .pv-hb').length,
 artNote:[...document.querySelectorAll('#heroArt .pv-art-note')].map(t=>t.textContent).join(''),
 stored:JSON.parse(localStorage.getItem('billiards_cn_settings_v1')||'{}').lastRule}))
chk("玩法切斯诺克 hero更新",s.hero==="斯诺克",s.hero)
chk("玩法英文名更新",s.en==="SNOOKER",s.en)
chk("dock摘要更新",s.dock==="斯诺克",s.dock)
chk("斯诺克球堆21颗(15红+6彩+1母)",s.balls>=21,String(s.balls))
chk("球台标注随玩法",s.artNote.includes("SNOOKER"),s.artNote)
chk("玩法写入存档",s.stored==="snooker",s.stored)

// 5) 对手切到专业 → dock 摘要
await p.click('#opponentSeg .seg-btn[data-opponent="Professional"]');await sleep(400)
s=await p.evaluate(()=>({dockOpp:document.getElementById('dockOpp').textContent,
 stored:JSON.parse(localStorage.getItem('billiards_cn_settings_v1')||'{}').lastOpponent}))
chk("对手切换dock更新",s.dockOpp==="专业 AI",s.dockOpp)
chk("对手写入存档",s.stored==="Professional",s.stored)

// 6) 局域网入口：点击后 lanPanel 显示
await p.click('#btnLanEntry');await sleep(400)
s=await p.evaluate(()=>({lanHidden:document.getElementById('lanPanel').hidden,
 stored:JSON.parse(localStorage.getItem('billiards_cn_settings_v1')||'{}').lastOpponent,
 lanActive:document.getElementById('btnLanEntry').classList.contains('active')}))
chk("局域网面板打开",s.lanHidden===false,String(s.lanHidden))
chk("局域网对手写入存档",s.stored==="lan",s.stored)
chk("局域网入口高亮",s.lanActive,JSON.stringify(s.lanActive))
// 关闭
await p.evaluate(()=>document.getElementById('lanClose').click());await sleep(300)

// 7) 新按钮跳转：玩法规则 / 全部设置 / 外观 / 操作介绍
async function testJump(btnId, expectScreen){
 await p.evaluate(()=>window.__menuShowScreen('home'));await sleep(200)
 await p.evaluate(id=>document.getElementById(id).click(),btnId);await sleep(350)
 const active=await p.evaluate(()=>document.querySelector('.screen.active')?.id)
 chk(btnId+"→"+expectScreen,active==="screen-"+expectScreen,active)
}
await testJump("btnRules","rules")
await testJump("btnAllSettings","settings")
await testJump("btnSceneQuick","scene")
await testJump("btnGuideDock","guide")

// 8) 原核心按钮仍可用：btnStart / btnGuide / btnSettings
s=await p.evaluate(()=>({start:!!document.getElementById('btnStart'),guide:!!document.getElementById('btnGuide'),settings:!!document.getElementById('btnSettings')}))
chk("核心按钮id保留",s.start&&s.guide&&s.settings,JSON.stringify(s))

console.log("JS ERRORS:",errs.length,errs.slice(0,3))
const pass=results.filter(r=>r.ok).length
console.log(`\nRESULT ${pass}/${results.length} passed`)
fs.writeFileSync(`${OUT}/report.json`,JSON.stringify({results,errs,pass,total:results.length},null,2))
await br.close()
})().catch(e=>{console.error(e);process.exit(1)})
