const puppeteer = require("puppeteer-core")
;(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/chromium", headless: "new",
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--no-zygote", "--ozone-platform=headless",
      "--disable-gpu", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  })
  const page = await browser.newPage()
  await page.setViewport({ width: 1000, height: 700 })
  await page.goto("http://127.0.0.1:8904/play.html?practice=true&ruletype=eightball&debug=1", { waitUntil: "networkidle2" })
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
  const res = await page.evaluate(() => {
    const c = window.__bc.container
    const cue = c.table.cue, cb = c.table.cueball
    const target = c.table.balls.filter(b => b !== cb).sort((a, b) => a.pos.distanceTo(cb.pos) - b.pos.distanceTo(cb.pos))[0]
    cue.aim.angle = Math.atan2(target.pos.y - cb.pos.y, target.pos.x - cb.pos.x) - 0.035
    cue.aim.power = 3.4
    cue.beginAimInteraction()
    function len(f) { let l = 0; for (let i = 2; i < f.length; i += 2) l += Math.hypot(f[i] - f[i - 2], f[i + 1] - f[i - 1]); return l }
    function run(mode) {
      const al = cue.aimLine
      al.update(c.table, cue.aim.angle, Infinity, { x: 0, y: 0 }, 0, 3.4, mode)
      const pred = al.predData
      return {
        mode,
        cuePts: pred ? pred.cueAfter.length / 2 : -1,
        cueLen: pred ? +len([0, 0].concat(pred.cueAfter)).toFixed(3) : -1,
        tgtLen: pred ? +len(pred.target).toFixed(3) : -1,
        cueQuads: al.cuePred.quads,
        dashedQuads: al.dashed.quads,
      }
    }
    return [run("full"), run("walk"), run("full")]
  })
  console.log(JSON.stringify(res, null, 0))
  await browser.close()
})()
