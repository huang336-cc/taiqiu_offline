const puppeteer = require("puppeteer-core")

async function run(page, breakShot, mode) {
  await page.goto("https://a7b9dc0cd0da80587.app.workbuddy.host/play.html?sharecode=I67DJCFW6E&practice=true&ruletype=eightball&debug=1", { waitUntil: "networkidle2" })
  await page.waitForFunction(() => globalThis.__bc && globalThis.__bc.container && globalThis.__bc.container.controller, { timeout: 60000 })
  await new Promise(r => setTimeout(r, 1200))
  return page.evaluate((isBreak, kind) => {
    const c = window.__bc.container
    const t = c.table
    const cue = t.cueball
    const e8 = t.balls.find(b => b.label === 8)
    const one = t.balls.find(b => b.label === 1)
    // 模拟「开球杆只进黑8、母球没落袋、首撞黑8」的 outcome
    const outcome = [
      { type: "Collision", ballA: cue, ballB: one },
      { type: "Pot", ballA: e8, ballB: e8 },
    ]
    if (kind === "withPots") {
      const two = t.balls.find(b => b.label === 2)
      outcome.push({ type: "Pot", ballA: one, ballB: one })
      outcome.push({ type: "Pot", ballA: two, ballB: two })
    }
    if (kind === "cuePotted") {
      outcome.push({ type: "Pot", ballA: cue, ballB: cue })
    }
    if (!isBreak) c.rules.firstShotPlayed = true
    const before = e8.onTable()
    const next = c.rules.update(outcome)
    return {
      isBreak,
      before,
      nextController: next && next.name,
      e8onTable: e8.onTable(),
      e8pos: [Math.round(e8.pos.x * 100) / 100, Math.round(e8.pos.y * 100) / 100],
      firstShotPlayed: c.rules.firstShotPlayed,
      currentBreak: c.rules.currentBreak,
    }
  }, breakShot, mode)
}

;(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/google-chrome", headless: false,
    args: ["--no-sandbox", "--hide-scrollbars", "--no-zygote", "--use-gl=angle",
      "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--user-data-dir=/tmp/chrome-live-e8-rule", "--in-process-gpu",
      "--disable-gpu-sandbox", "--window-size=900,700"],
  })
  const page = await browser.newPage()
  await page.setViewport({ width: 900, height: 700 })
  const errs = []
  page.on("pageerror", e => errs.push(String(e).split("\n")[0]))
  page.on("console", m => { if (m.type() === "error") errs.push(m.text().slice(0, 140)) })

  console.log("开球进黑8：", JSON.stringify(await run(page, true)))
  console.log("非开球进黑8：", JSON.stringify(await run(page, false)))
  console.log("开球进黑8+1/2号：", JSON.stringify(await run(page, true, "withPots")))
  console.log("开球黑8+母球落袋：", JSON.stringify(await run(page, true, "cuePotted")))
  console.log("错误:", errs.filter(e => !/WebGL|GPU|THREE/i.test(e)).slice(0, 5), "总数:", errs.length)
  await browser.close()
})()
