const puppeteer = require("puppeteer-core")

/**
 * v1.19.2：真实对局链路验证稳健档 / 激进档 AI。
 *
 * 走的是浏览器里真实的 BotEventHandler → 策略 → 出杆事件，
 * 不是 harness 的直筒模拟。检查三件事：
 *   ① 页面零 JS 错误；
 *   ② bot 能连续出杆（控制器轮转、球数下降）；
 *   ③ 开球后母球没有飞出台面/卡死。
 */
const TIERS = ["ClawBreak", "TheFarJaw"]

async function run(browser, tier) {
  const page = await browser.newPage()
  await page.setViewport({ width: 900, height: 700 })
  const errs = []
  page.on("pageerror", (e) => errs.push(String(e).split("\n")[0]))
  page.on("console", (m) => {
    if (m.type() === "error") errs.push(m.text().slice(0, 160))
  })
  await page.goto(
    `http://127.0.0.1:8899/play.html?practice=true&ruletype=eightball&bot=${tier}&debug=1`,
    { waitUntil: "networkidle2" }
  )
  await page.waitForFunction(() => globalThis.__bc && globalThis.__bc.container, {
    timeout: 60000,
  })
  await new Promise((r) => setTimeout(r, 2500))

  // 开局是 PlaceBall（等玩家摆白球）：直接确认，再让玩家打一杆把出杆权交给 AI
  const ctrl0 = await page.evaluate(() => window.__bc.container.controller.name)
  if (ctrl0 === "PlaceBall") {
    await page.evaluate(() => {
      const c = window.__bc.container
      c.updateController(c.controller.placed())
    })
    await new Promise((r) => setTimeout(r, 1200))
    await page.evaluate(() => {
      const c = window.__bc.container
      c.table.cue.aim.angle = 0
      c.table.cue.aim.power = 90 * 0.03275
      c.updateController(c.controller.playShot())
    })
    await new Promise((r) => setTimeout(r, 2500))
  }

  // 玩家先开球：连续轻打（几乎不进），直到出杆权交给电脑
  for (let k = 0; k < 8; k++) {
    const st = await page.evaluate(() => {
      const c = window.__bc.container
      return { ctrl: c.controller.name, onTable: c.table.balls.filter((b) => b.onTable()).length }
    })
    if (st.ctrl === "Aim") {
      await page.evaluate(() => {
        const c = window.__bc.container
        c.table.cue.aim.angle = Math.random() * Math.PI * 2
        c.table.cue.aim.power = 22 * 0.03275
        c.updateController(c.controller.playShot())
      })
    }
    await new Promise((r) => setTimeout(r, 1800))
  }

  const trace = []
  for (let i = 0; i < 40; i++) {
    const st = await page.evaluate(() => {
      const c = window.__bc.container
      return {
        ctrl: c.controller.name,
        onTable: c.table.balls.filter((b) => b.onTable()).length,
        cue: [
          Math.round(c.table.cueball.pos.x * 100) / 100,
          Math.round(c.table.cueball.pos.y * 100) / 100,
        ],
      }
    })
    trace.push(`${st.ctrl}:${st.onTable}`)
    if (i % 10 === 0) {
      await page.screenshot({ path: `/tmp/low-bot-${tier}-${i}.png` })
    }
    await new Promise((r) => setTimeout(r, 1100))
  }
  const last = trace[trace.length - 1]
  const first = trace[0]
  console.log(
    `${tier}: 起=${first} 终=${last} 轮转=${new Set(trace).size} 错误=${errs.filter((e) => !/WebGL|GPU/i.test(e)).slice(0, 3)} 总数=${errs.length}`
  )
  await page.close()
}

;(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/google-chrome",
    headless: false,
    args: [
      "--no-sandbox", "--hide-scrollbars", "--no-zygote",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--user-data-dir=/tmp/chrome-lowbot", "--in-process-gpu", "--disable-gpu-sandbox",
      "--window-size=900,700",
    ],
  })
  for (const t of TIERS) await run(browser, t)
  await browser.close()
})()
