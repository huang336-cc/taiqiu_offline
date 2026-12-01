const puppeteer=require("puppeteer-core")
;(async()=>{
const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:false,args:["--no-sandbox","--hide-scrollbars","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--window-size=1300,700","--user-data-dir=/tmp/cref"+Date.now()]})
const p=await br.newPage(); await p.setViewport({width:1200,height:540})
await p.goto("https://a7b9dc0cd0da80587.app.workbuddy.host/menu.html?theme=ivory&sharecode=I67DJCFW6E",{waitUntil:"load"})
// 注入参考图对应的存档：三库开伦 + 中式茶室 + ivory
await p.evaluate(()=>{
  localStorage.setItem("billiards_cn_settings_v1", JSON.stringify({
    lastRule:"threecushion", scene:"tea", cue:"auto", lastOpponent:"solo", uiTheme:"ivory"
  }))
})
await p.reload({waitUntil:"load"}); await new Promise(r=>setTimeout(r,800))
await p.screenshot({path:"/workspace/home-refmatch-online.png"})
console.log("saved")
await br.close()})()
