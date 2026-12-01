/**
 * v1.19.1 浏览器实测：真实对局路径（?bot=Professional）下 AI 能否连续出杆。
 *
 * 目的：node harness 走的是「直接调 strategy.aim」，浏览器走的是
 * BotRelay → BotEventHandler → strategy → 出杆事件 → 控制器，两套链路不同。
 * 新加的 combo/bank/breakout 若在打包产物里有循环依赖或运行期异常，
 * 只会在这条链路上暴露（表现为 AI 僵住不出杆 / 控制台报错）。
 */
const puppeteer = require("puppeteer-core")

;(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/google-chrome",
    headless: false,
    args: [
      "--no-sandbox",
      "--hide-scrollbars",
      "--no-zygote",
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--user-data-dir=/tmp/chrome-pro-bot",
      "--in-process-gpu",
      "--disable-gpu-sandbox",
      "--window-size=900,700",
    ],
  })
  const page = await browser.newPage()
  await page.setViewport({ width: 900, height: 700 })
  const errs = []
  page.on("pageerror", (e) => errs.push("pageerror: " + String(e).split("\n")[0]))
  page.on("console", (m) => {
    if (m.type() === "error") errs.push("console: " + m.text().slice(0, 200))
  })

  const url =
    "http://127.0.0.1:8899/play.html?practice=true&ruletype=eightball&bot=Professional&debug=1"
  await page.goto(url, { waitUntil: "networkidle2" })
  await page.waitForFunction(() => globalThis.__bc && globalThis.__bc.container, {
    timeout: 60000,
  })
  await new Promise((r) => setTimeout(r, 2500))

  // 开球前是 PlaceBall（等玩家摆白球）：点一下球台完成摆球，交给 bot 出杆
  const ctrl0 = await page.evaluate(() => window.__bc.container.controller.name)
  if (ctrl0 === "PlaceBall") {
    // 摆球确认 → 进入 Aim，再由玩家先打一杆，把出杆权交给 AI
    await page.evaluate(() => {
      const c = window.__bc.container
      c.updateController(c.controller.placed())
    })
    await new Promise((r) => setTimeout(r, 1200))
    await page.evaluate(() => {
      const c = window.__bc.container
      const t = c.table
      t.cue.aim.angle = 0
      t.cue.aim.power = 90 * 0.03275
      c.updateController(c.controller.playShot())
    })
    await new Promise((r) => setTimeout(r, 2500))
  }

  // 用球位采样判断「AI 是否真的在连续出杆」：静止→运动→静止 视为一杆完成
  const samples = []
  for (let i = 0; i < 40; i++) {
    const s = await page.evaluate(() => {
      const c = window.__bc.container
      const t = c.table
      const pos = t.balls
        .filter((b) => b.onTable())
        .map((b) => `${b.label}:${b.pos.x.toFixed(2)},${b.pos.y.toFixed(2)}`)
        .join("|")
      return {
        ctrl: c.controller && c.controller.name,
        moving: !t.allStationary(),
        onTable: t.balls.filter((b) => b.onTable()).length,
        hash: pos,
      }
    })
    samples.push(s)
    await new Promise((r) => setTimeout(r, 700))
  }

  const movingFrames = samples.filter((s) => s.moving).length
  const uniq = new Set(samples.map((s) => s.hash)).size
  const controllers = [...new Set(samples.map((s) => s.ctrl))]

  await page.screenshot({ path: "/tmp/pro-bot-live.png" })
  console.log("控制器序列:", controllers.join(" → "))
  console.log("运动中采样:", movingFrames, "/", samples.length, " 局面变化次数:", uniq)
  console.log("台面球数变化:", samples[0].onTable, "→", samples[samples.length - 1].onTable)
  console.log("页面错误:", errs.filter((e) => !/WebGL|GPU|swiftshader/i.test(e)).slice(0, 6))
  console.log("错误总数:", errs.length)
  await browser.close()
})()
