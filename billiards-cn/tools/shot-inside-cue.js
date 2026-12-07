const puppeteer = require("puppeteer-core")
const fs = require("fs")

const THEME = process.env.CUE_THEME || "qingzhutingfeng"
const TAG = process.env.SHOT_TAG || "v1.22.7-inside"

;(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/google-chrome", headless: false,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--no-zygote",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--disable-dev-shm-usage"],
  })
  const page = await browser.newPage()
  await page.setViewport({ width: 1200, height: 620, deviceScaleFactor: 1 })
  const errs = []
  page.on("pageerror", e => errs.push(e.message))
  await page.evaluateOnNewDocument((th) => {
    try { localStorage.setItem("billiards_cn_settings_v1", JSON.stringify({ cueTheme: th })) } catch (e) {}
  }, THEME)

  await page.goto("http://127.0.0.1:8899/play.html?practice=true&ruletype=eightball&debug=1",
    { waitUntil: "networkidle2" })
  await page.waitForFunction(() => globalThis.__bc && globalThis.__bc.container && globalThis.__bc.container.table, { timeout: 60000 })
  // 等 GLB 球杆替换完成（cueShaft 有归一化后的 uv）
  await page.waitForFunction(() => {
    const t = window.__bc.container.table
    const cb = t && t.cue && t.cue.cueBody
    let ok = false
    if (cb) cb.traverse(o => { if (o.isMesh && o.name === "cueShaft") ok = true })
    return ok
  }, { timeout: 30000 }).catch(() => {})
  await new Promise(r => setTimeout(r, 800))

  // 准备：暂停游戏 rAF，注入相机/bbox/渲染工具
  const prep = await page.evaluate(() => {
    try {
      window.requestAnimationFrame = () => 0 // 停循环
      const c = window.__bc.container
      c.tornDown = true // animate() 开头 return，彻底冻结渲染循环
      const v = c.view
      const cam = v.camera.camera
      const cb = c.table.cue.cueBody
      function bboxOf(root) {
        root.updateWorldMatrix(true, true)
        let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]
        root.traverse(o => {
          if (!o.isMesh || !o.geometry || !o.geometry.attributes.position) return
          const p = o.geometry.attributes.position, m = o.matrixWorld.elements
          const step = Math.max(1, Math.floor(p.count / 400))
          for (let i = 0; i < p.count; i += step) {
            const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
            const wx = m[0] * x + m[4] * y + m[8] * z + m[12]
            const wy = m[1] * x + m[5] * y + m[9] * z + m[13]
            const wz = m[2] * x + m[6] * y + m[10] * z + m[14]
            if (wx < mn[0]) mn[0] = wx; if (wy < mn[1]) mn[1] = wy; if (wz < mn[2]) mn[2] = wz
            if (wx > mx[0]) mx[0] = wx; if (wy > mx[1]) mx[1] = wy; if (wz > mx[2]) mx[2] = wz
          }
        })
        return { mn, mx, center: [(mn[0]+mx[0])/2, (mn[1]+mx[1])/2, (mn[2]+mx[2])/2], size: [mx[0]-mn[0], mx[1]-mn[1], mx[2]-mn[2]] }
      }
      const bbWhole = bboxOf(cb)
      let buttMesh = null, shaftMesh = null
      cb.traverse(o => { if (o.isMesh && o.name === "cueButt") buttMesh = o; if (o.isMesh && o.name === "cueShaft") shaftMesh = o })
      const bbButt = buttMesh ? bboxOf(buttMesh) : bbWhole
      const bbShaft = shaftMesh ? bboxOf(shaftMesh) : bbWhole
      window.__shot = { v, cam, cb, bbWhole, bbButt, bbShaft }
      return { theme: (window.Settings && window.Settings.get) ? undefined : undefined,
        whole: bbWhole, butt: bbButt, shaft: bbShaft }
    } catch (e) { return { err: (e && e.stack) || String(e) } }
  })
  console.log("PREP:", JSON.stringify(prep).slice(0, 400))
  if (prep.err) { console.log("PREP ERR"); await browser.close(); process.exit(1) }
  await new Promise(r => setTimeout(r, 400)) // 让在途帧结束、循环彻底停

  async function shot(name, viewSpec) {
    const dataUrl = await page.evaluate((spec) => {
      const S = window.__shot
      const cam = S.cam, v = S.v
      const tgt = spec.bb === "butt" ? S.bbButt : spec.bb === "shaft" ? S.bbShaft : S.bbWhole
      const c = spec.center || tgt.center
      const L = Math.max(tgt.size[0], tgt.size[1], tgt.size[2])
      // 用全新相机（无父级、世界坐标），绕开游戏相机可能的 rig 父级变换
      const Cam = cam.constructor
      const c2 = new Cam(spec.fov || 40, 1200 / 620, 0.01, 200)
      const d = L * (spec.dist || 1.5)
      c2.position.set(c[0] + d * (spec.dx != null ? spec.dx : 0.12), c[1] + d * (spec.dy != null ? spec.dy : 0.5), c[2] + d * (spec.dz != null ? spec.dz : 1.0))
      c2.up.set(0, 1, 0)
      c2.lookAt(c[0], c[1], c[2])
      c2.updateMatrix(); c2.updateMatrixWorld(true)
      // 用独立 renderer（preserveDrawingBuffer）渲染，避免原 renderer 双缓冲被清
      const R = v.renderer.constructor
      const cv = document.createElement("canvas")
      cv.width = 1200; cv.height = 620
      const r2 = new R({ canvas: cv, antialias: true, preserveDrawingBuffer: true, alpha: false })
      r2.setSize(1200, 620, false)
      try { r2.outputColorSpace = v.renderer.outputColorSpace } catch (e) {}
      try { r2.toneMapping = v.renderer.toneMapping } catch (e) {}
      try { r2.toneMappingExposure = v.renderer.toneMappingExposure } catch (e) {}
      r2.setClearColor(0x1a2230, 1)
      r2.render(v.scene, c2)
      const url = cv.toDataURL("image/png")
      try { r2.dispose(); if (r2.forceContextLoss) r2.forceContextLoss() } catch (e) {}
      return { url, type: c2.type, pos: [c2.position.x, c2.position.y, c2.position.z],
        target: [c[0], c[1], c[2]], bbsize: tgt.size }
    }, viewSpec)
    const out = `/workspace/${TAG}-${name}.png`
    console.log("DBG", name, JSON.stringify({ type: dataUrl && dataUrl.type, pos: dataUrl && dataUrl.pos, target: dataUrl && dataUrl.target, bbsize: dataUrl && dataUrl.bbsize }))
    const b64 = ((dataUrl && dataUrl.url) || "").split(",")[1]
    if (!b64) { console.log("NO DATA:", name); return }
    fs.writeFileSync(out, Buffer.from(b64, "base64"))
    console.log("SHOT:", out, "(" + Math.round(b64.length * 0.75 / 1024) + "KB)")
  }

  await shot("全杆", { bb: "whole", fov: 42, dist: 1.35, dy: 0.45, dz: 1.0 })
  await shot("杆尾竹叶", { bb: "butt", fov: 32, dist: 1.15, dy: 0.35, dz: 0.95 })
  await shot("杆身竹节", { bb: "shaft", fov: 26, dist: 0.9, dy: 0.4, dz: 0.95 })

  console.log("PAGE ERRORS:", errs.length ? errs.slice(0, 5) : "none")
  await browser.close()
})().catch(e => { console.error(e); process.exit(1) })
