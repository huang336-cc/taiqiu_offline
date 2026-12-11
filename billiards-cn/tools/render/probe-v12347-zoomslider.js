/* v1.23.47 俯视/远台距离滑杆探针：
 *   俯视模式长按远台按钮 → 纵向滑杆、只调 CameraTop.zoomFactor
 *   非俯视模式长按        → 横向滑杆、只调 farCam.dist
 */
const puppeteer = require('/workspace/dev/source/billiards-cn/node_modules/puppeteer-core')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const results = []
const ok = (name, cond, info) => {
  results.push({ name, cond })
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}  ${JSON.stringify(info || {})}`)
}

;(async () => {
  const b = await puppeteer.launch({
    executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: [
      '--no-sandbox', '--disable-dev-shm-usage',
      '--use-gl=angle', '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader', '--disable-gpu-sandbox',
      '--user-data-dir=/tmp/chrome-v12347-' + Date.now(),
      '--window-size=1280,720',
    ],
    defaultViewport: { width: 1280, height: 720 },
  })
  const p = await b.newPage()
  const errs = []
  p.on('pageerror', (e) => errs.push(String(e.message).slice(0, 180)))
  await p.goto('http://127.0.0.1:8190/play.html?debug=1&bot=Professional', {
    waitUntil: 'load', timeout: 120000,
  })
  // 测的是 DOM/相机逻辑，不依赖 WebGL renderer（软件渲染下起得慢）
  await p.waitForFunction(
    () => {
      const v = globalThis.__bc?.container?.view
      return !!(v && v.assets && document.getElementById('farViewBtn') && document.getElementById('farZoomSlider'))
    },
    { timeout: 90000 }
  )
  await p.evaluate(() => {
    setInterval(() => { const c = globalThis.__bc?.container; if (c) c.lastEventTime = performance.now() }, 300)
    document.querySelectorAll('[data-tut-ack="1"]').forEach((e) => e.click())
    document.querySelectorAll('.tutorial-overlay, .tutorial-banner').forEach((e) => (e.style.display = 'none'))
  })
  await sleep(1200)

  const btnBox = await p.evaluate(() => {
    const btn = document.getElementById('farViewBtn')
    if (!btn) return null
    const r = btn.getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height }
  })
  ok('farViewBtn 存在', !!btnBox, btnBox)

  // 读取滑杆当前状态的辅助函数
  const readSlider = () => p.evaluate(() => {
    const pop = document.getElementById('farZoomSlider')
    const range = pop?.querySelector('.far-zoom-range')
    const cam = globalThis.__bc.container.view.camera
    return {
      hidden: pop?.hasAttribute('hidden'),
      vertical: pop?.classList.contains('far-zoom-vertical'),
      title: pop?.querySelector('.far-zoom-title')?.textContent,
      writingMode: range ? getComputedStyle(range).writingMode : '',
      aria: range?.getAttribute('aria-label'),
      value: range?.value,
      topZoom: cam.getTopDistance(),
      farDist: cam.getFarDistance(),
      target: globalThis.__bc.container.menu?.farZoomTarget,
      mode: String(cam.mode?.name || '').replace('bound ', ''),
    }
  })

  const longPress = async () => {
    await p.mouse.move(btnBox.x, btnBox.y)
    await p.mouse.down()
    await sleep(560) // > 420ms 触发长按
    const s = await readSlider()
    await p.mouse.up()
    await sleep(120)
    return s
  }

  // ---- 场景 A：俯视模式长按 ----
  await p.evaluate(() => {
    const cam = globalThis.__bc.container.view.camera
    if (cam.snapTopView) cam.snapTopView()
    else { cam.mode = cam.topView; cam.mainMode = cam.topView }
  })
  await sleep(300)
  const topBefore = await readSlider()
  const topState = await longPress()
  ok('A1 俯视长按弹滑杆（不隐藏）', topState.hidden === false, topState)
  ok('A2 俯视滑杆为纵向', topState.vertical === true && topState.writingMode === 'vertical-lr', { vertical: topState.vertical, wm: topState.writingMode })
  ok('A3 俯视标题=俯视距离 / aria 正确', topState.title === '俯视距离' && topState.aria === '俯视距离', { title: topState.title, aria: topState.aria })
  ok('A4 俯视 target=top', topState.target === 'top', { target: topState.target })

  // 拖动滑杆（纵向：改 value 触发 input），验证只动 zoom、不动 farCam
  const topDrag = await p.evaluate(() => {
    const pop = document.getElementById('farZoomSlider')
    const range = pop.querySelector('.far-zoom-range')
    const cam = globalThis.__bc.container.view.camera
    const before = { zoom: cam.getTopDistance(), far: cam.getFarDistance() }
    range.value = '100'
    range.dispatchEvent(new Event('input', { bubbles: true }))
    const after = { zoom: cam.getTopDistance(), far: cam.getFarDistance() }
    return { before, after }
  })
  ok('A5 俯视滑杆只改 zoomFactor、不改 farDist',
    Math.abs(topDrag.after.zoom - topDrag.before.zoom) > 0.01 &&
    Math.abs(topDrag.after.far - topDrag.before.far) < 1e-6, topDrag)
  // 复位 zoom
  await p.evaluate(() => {
    const cam = globalThis.__bc.container.view.camera
    cam.setTopDistance(0.92)
    document.getElementById('farZoomSlider')?.setAttribute('hidden', '')
  })
  await sleep(200)

  // ---- 场景 B：非俯视（全桌）模式长按 ----
  await p.evaluate(() => {
    const cam = globalThis.__bc.container.view.camera
    cam.mode = cam.farView
    cam.mainMode = cam.farView
  })
  await sleep(300)
  const farState = await longPress()
  ok('B1 全桌长按弹滑杆', farState.hidden === false, farState)
  ok('B2 全桌滑杆为横向（非纵向）', farState.vertical === false, { vertical: farState.vertical, wm: farState.writingMode })
  ok('B3 全桌标题=远台距离', farState.title === '远台距离', { title: farState.title })
  ok('B4 全桌 target=far', farState.target === 'far', { target: farState.target })

  const farDrag = await p.evaluate(() => {
    const pop = document.getElementById('farZoomSlider')
    const range = pop.querySelector('.far-zoom-range')
    const cam = globalThis.__bc.container.view.camera
    const before = { zoom: cam.getTopDistance(), far: cam.getFarDistance() }
    range.value = '100'
    range.dispatchEvent(new Event('input', { bubbles: true }))
    const after = { zoom: cam.getTopDistance(), far: cam.getFarDistance() }
    return { before, after }
  })
  ok('B5 全桌滑杆只改 farDist、不改 zoomFactor',
    Math.abs(farDrag.after.far - farDrag.before.far) > 0.01 &&
    Math.abs(farDrag.after.zoom - farDrag.before.zoom) < 1e-6, farDrag)

  ok('Z 无 JS 运行时报错', errs.length === 0, { errs })

  const pass = results.filter((r) => r.cond).length
  console.log(`\n==== ${pass}/${results.length} PASS ====`)
  await b.close()
  process.exit(pass === results.length ? 0 : 1)
})().catch((e) => { console.error(e); process.exit(2) })
