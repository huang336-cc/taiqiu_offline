const puppeteer = require("puppeteer-core")

;(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/google-chrome", headless: false,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--no-zygote",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--disable-dev-shm-usage"],
  })
  const page = await browser.newPage()
  const errs = []
  page.on("pageerror", e => errs.push(e.message))

  // 预置青竹主题
  await page.evaluateOnNewDocument(() => {
    try {
      localStorage.setItem("billiards_cn_settings_v1", JSON.stringify({
        cueTheme: "qingzhutingfeng", skin: "classic", tableSkin: "classic",
      }))
    } catch (e) {}
  })

  await page.goto("http://127.0.0.1:8899/play.html?practice=true&ruletype=eightball&debug=1",
    { waitUntil: "domcontentloaded" })
  await page.waitForFunction(() => globalThis.__bc && globalThis.__bc.container && globalThis.__bc.container.table, { timeout: 60000 })
  await new Promise(r => setTimeout(r, 1500))

  const info = await page.evaluate(() => {
    const t = window.__bc.container.table
    const cue = t && t.cue
    const out = { theme: null, meshes: [] }
    try { out.theme = window.Settings ? window.Settings.get().cueTheme : "(no Settings)" } catch (e) {}
    if (!cue || !cue.cueBody) return { ...out, err: "no cueBody" }
    cue.cueBody.traverse(o => {
      if (!o.isMesh) return
      const g = o.geometry
      const uv = g && g.attributes && g.attributes.uv
      let vmin = null, vmax = null, umin = null, umax = null, count = 0
      if (uv) {
        count = uv.count
        for (let i = 0; i < uv.count; i++) {
          const u = uv.getX(i), v = uv.getY(i)
          if (vmin === null || v < vmin) vmin = v
          if (vmax === null || v > vmax) vmax = v
          if (umin === null || u < umin) umin = u
          if (umax === null || u > umax) umax = u
        }
      }
      // v 方向分析：uv.y 与沿杆长坐标（position.x，GLB 原始轴向）的相关性
      let corr = null, vAtXmin = null, vAtXmax = null
      const pos = g && g.attributes && g.attributes.position
      if (uv && pos && uv.count === pos.count) {
        let xmin = Infinity, xmax = -Infinity
        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i)
          if (x < xmin) xmin = x
          if (x > xmax) xmax = x
        }
        // 线性相关系数
        let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, n = uv.count
        for (let i = 0; i < n; i++) {
          const x = pos.getX(i), y = uv.getY(i)
          sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y
        }
        const num = n * sxy - sx * sy
        const den = Math.sqrt((n * sxx - sx * sx) * (n * syy - sy * sy)) || 1
        corr = +(num / den).toFixed(3)
        // 端点处平均 v
        let vLo = [], vHi = []
        for (let i = 0; i < n; i++) {
          const x = pos.getX(i)
          if (x <= xmin + (xmax - xmin) * 0.02) vLo.push(uv.getY(i))
          if (x >= xmax - (xmax - xmin) * 0.02) vHi.push(uv.getY(i))
        }
        const avg = a => a.length ? +(a.reduce((p, c) => p + c, 0) / a.length).toFixed(3) : null
        vAtXmin = avg(vLo); vAtXmax = avg(vHi)
      }
      const mat = o.material || {}
      out.meshes.push({
        name: o.name,
        hasUV: !!uv, uvCount: count,
        u: [umin, umax].map(x => x === null ? null : +x.toFixed(3)),
        v: [vmin, vmax].map(x => x === null ? null : +x.toFixed(3)),
        hasMap: !!mat.map,
        mapW: mat.map && mat.map.image ? mat.map.image.width : null,
        color: mat.color ? "#" + mat.color.getHexString() : null,
        corr_vs_x: corr,       // >0: v 随 x 增大而增大
        vAtXmin, vAtXmax,      // GLB 原始轴向两端处的平均 v
      })
    })
    return out
  })

  console.log("DIAG:", JSON.stringify(info, null, 2))
  console.log("PAGE ERRORS:", errs.length ? errs : "none")
  await browser.close()
})().catch(e => { console.error(e); process.exit(1) })
