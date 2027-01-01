const puppeteer = require("puppeteer-core")
;(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/chromium", headless: "new",
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--no-zygote", "--ozone-platform=headless",
      "--disable-gpu", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  })
  const page = await browser.newPage()
  await page.setViewport({ width: 1000, height: 700 })
  async function check(mode) {
    await page.goto("http://127.0.0.1:8904/play.html?practice=true&ruletype=eightball&debug=1", { waitUntil: "networkidle2" })
    await page.evaluate(m => {
      const s = JSON.parse(localStorage.getItem("billiards_cn_settings_v1") || "{}")
      s.aimLineMode = m
      localStorage.setItem("billiards_cn_settings_v1", JSON.stringify(s))
    }, mode)
    await page.reload({ waitUntil: "networkidle2" })
    await page.waitForFunction(() => globalThis.__bc && globalThis.__bc.container && globalThis.__bc.container.controller, { timeout: 60000 })
    await new Promise(r => setTimeout(r, 1000))
    for (let i = 0; i < 30; i++) {
      const ok = await page.evaluate(() => {
        const c = window.__bc.container
        if (c.controller.name === "PlaceBall") { c.updateController(c.controller.handleInput({ key: "SpaceUp" })); return false }
        return c.controller.name === "Aim"
      })
      if (ok) break
      await new Promise(r => setTimeout(r, 200))
    }
    await new Promise(r => setTimeout(r, 400))
    return page.evaluate(() => {
      const c = window.__bc.container
      const cue = c.table.cue, cb = c.table.cueball
      const target = c.table.balls.filter(b => b !== cb).sort((a, b) => a.pos.distanceTo(cb.pos) - b.pos.distanceTo(cb.pos))[0]
      cue.aim.angle = Math.atan2(target.pos.y - cb.pos.y, target.pos.x - cb.pos.x) - 0.035
      cue.aim.power = 3.4
      cue.beginAimInteraction()
      cue.updateTargetLine(c.table)
      const al = cue.aimLine
      return {
        mode: c.table && document ? JSON.parse(localStorage.getItem("billiards_cn_settings_v1")).aimLineMode : null,
        solid: al.solid.mesh.visible, dashed: al.dashed.mesh.visible, cue: al.cuePred.mesh.visible,
        dashedQuads: al.dashed.quads, cueQuads: al.cuePred.quads,
      }
    })
  }
  for (const m of ["off", "aim", "pot", "walk", "full"]) {
    console.log(m, JSON.stringify(await check(m)))
  }
  await browser.close()
})()
