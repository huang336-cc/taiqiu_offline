const puppeteer = require("puppeteer-core")
;(async () => {
  const b = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: false,
    args: ["--no-sandbox","--no-zygote","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader",
      "--user-data-dir=/tmp/chrome-live-e8-rules","--in-process-gpu","--disable-gpu-sandbox","--window-size=900,1200"] })
  const p = await b.newPage(); await p.setViewport({ width: 900, height: 1200 })
  const errs = []
  p.on("pageerror", e => errs.push(String(e).split("\n")[0]))
  await p.goto("https://a7b9dc0cd0da80587.app.workbuddy.host/menu.html?sharecode=I67DJCFW6E", { waitUntil: "networkidle2" })
  await p.waitForSelector(".mode-rule[data-rule=eightball]", { visible: true })
  await new Promise(r => setTimeout(r, 800))
  await p.click(".mode-rule[data-rule=eightball]")
  await new Promise(r => setTimeout(r, 800))
  const txt = await p.evaluate(() => {
    const s = document.querySelector("#screen-rules")
    return { active: s.classList.contains("active"), body: s.innerText.replace(/\s+/g, " ").slice(0, 320) }
  })
  console.log(JSON.stringify(txt))
  await p.screenshot({ path: "/tmp/e8-rules-page.png" })
  console.log("错误:", errs.slice(0, 3))
  await b.close()
})()
