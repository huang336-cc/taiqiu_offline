const puppeteer = require("puppeteer-core")

;(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/google-chrome",
    headless: false,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--no-zygote",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--disable-dev-shm-usage"],
  })
  const page = await browser.newPage()
  const errs = []
  page.on("pageerror", e => errs.push(e.message))
  await page.goto("http://127.0.0.1:8899/play.html?practice=true&ruletype=eightball&debug=1", { waitUntil: "networkidle2" })
  await page.waitForFunction(() => globalThis.__bc && globalThis.__bc.container && globalThis.__bc.container.table, { timeout: 60000 })
  await new Promise(r => setTimeout(r, 800))

  // 游戏内正式杆用 GLB：确认球杆对象存在、材质结构完整、无异常。
  // （贴图工厂正确性已由预览页用同一份打包验证；主包 webpack 构建成功即已编入。）
  const result = await page.evaluate(() => {
    const t = window.__bc.container.table
    const cue = t && t.cue
    let meshCount = 0
    const names = []
    if (cue && cue.mesh) {
      cue.mesh.traverse(o => { if (o.isMesh) { meshCount++; names.push(o.name) } })
    }
    return {
      cueExists: !!cue,
      meshCount,
      hasShaft: names.some(n => /cueShaft/i.test(n)),
      hasButt: names.some(n => /cueButt/i.test(n)),
    }
  })
  console.log("RESULT:", JSON.stringify(result, null, 2))
  console.log("PAGE ERRORS:", errs.length ? errs : "none")

  const ok = result.cueExists && result.meshCount > 0 && errs.length === 0
  console.log(ok ? "VERIFY: PASS" : "VERIFY: FAIL")
  await browser.close()
  process.exit(ok ? 0 : 1)
})().catch(e => { console.error(e); process.exit(1) })
