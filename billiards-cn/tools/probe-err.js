const puppeteer = require("puppeteer-core")
;(async () => {
  const b = await puppeteer.launch({
    executablePath: "/usr/bin/google-chrome", headless: false,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--no-zygote",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--disable-dev-shm-usage"],
  })
  const p = await b.newPage()
  const logs = []
  p.on("pageerror", e => logs.push("PAGEERROR: " + (e && e.message)))
  p.on("console", m => logs.push("[" + m.type() + "] " + m.text()))
  p.on("requestfailed", r => logs.push("REQFAIL: " + r.url() + " " + (r.failure() && r.failure().errorText)))
  try {
    await p.goto("http://127.0.0.1:8899/play.html?practice=true&ruletype=eightball&debug=1", { waitUntil: "domcontentloaded", timeout: 20000 })
  } catch (e) { logs.push("GOTO: " + e.message) }
  await new Promise(r => setTimeout(r, 6000))
  const st = await p.evaluate(() => ({
    bc: !!window.__bc,
    table: !!(window.__bc && window.__bc.container && window.__bc.container.table),
    ready: document.body.className,
  })).catch(e => ({ err: String(e) }))
  console.log("STATE:", JSON.stringify(st))
  console.log("LOGS:\n" + logs.slice(0, 40).join("\n"))
  await b.close()
})().catch(e => { console.error(e); process.exit(1) })
