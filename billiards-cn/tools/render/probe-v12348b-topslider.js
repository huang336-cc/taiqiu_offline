/* v1.23.48b 探针：
 *   A) 俯视距离下限=0.92（默认即最近，只能调远）
 *   B) 纵向滑杆面板缩小：轨道 96px、拇指 16px、面板高度明显变小
 *   C) 轨道填充 --far-zoom-fill 跟随数值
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
      '--user-data-dir=/tmp/chrome-v12348b-' + Date.now(),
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
  await p.waitForFunction(
    () => {
      const c = globalThis.__bc?.container
      return !!(c && c.view && c.table && document.getElementById('farViewBtn'))
    },
    { timeout: 90000 }
  )
  await sleep(1200)

  // ---------- A) 俯视下限 ----------
  const range = await p.evaluate(() => {
    const cam = globalThis.__bc.container.view.camera
    const r = cam.topDistanceRange()
    cam.setTopDistance(0.5) // 试图调到旧下限
    const clampedLow = cam.getTopDistance()
    cam.setTopDistance(r.min)
    return { min: r.min, max: r.max, clampedLow }
  })
  ok('俯视下限抬到 0.92', Math.abs(range.min - 0.92) < 1e-6, range)
  ok('setTopDistance(0.5) 被夹到下限（不能更近）', Math.abs(range.clampedLow - 0.92) < 1e-6, range)

  // ---------- B) 弹出纵向面板并量尺寸 ----------
  await p.evaluate(() => {
    const c = globalThis.__bc.container
    c.view.camera.snapTopView()
    c.lastEventTime = performance.now()
  })
  const btnBox = await p.evaluate(() => {
    const r = document.getElementById('farViewBtn').getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  })
  await p.mouse.move(btnBox.x, btnBox.y)
  await p.mouse.down()
  await sleep(560)
  await p.mouse.up()
  await sleep(150)

  const panel = await p.evaluate(() => {
    const pop = document.getElementById('farZoomSlider')
    const inp = pop?.querySelector('.far-zoom-range')
    const cs = inp ? getComputedStyle(inp) : null
    const pr = pop?.getBoundingClientRect()
    // 拇指尺寸无法直接 getComputedStyle 伪元素；读取规则文本佐证
    const cssText = Array.from(document.styleSheets)
      .flatMap((s) => { try { return Array.from(s.cssRules) } catch { return [] } })
      .map((r) => r.cssText || '')
      .join('\n')
    return {
      hidden: pop?.hasAttribute('hidden'),
      vertical: pop?.classList.contains('far-zoom-vertical'),
      panelH: pr ? Math.round(pr.height) : -1,
      panelW: pr ? Math.round(pr.width) : -1,
      rangeH: cs ? cs.height : '',
      rangeW: cs ? cs.width : '',
      appearance: cs ? (cs.webkitAppearance || cs.appearance) : '',
      thumb16: /far-zoom-range::-webkit-slider-thumb[^}]*width:\s*16px/.test(cssText.replace(/\s+/g, ' ')),
      fill: pop?.style.getPropertyValue('--far-zoom-fill'),
    }
  })
  ok('纵向面板弹出', panel.hidden === false && panel.vertical === true, panel)
  ok('轨道缩短到 96px', panel.rangeH === '96px', { rangeH: panel.rangeH, rangeW: panel.rangeW })
  ok('自定义 appearance（缩小拇指生效）', panel.appearance === 'none' && panel.thumb16, { appearance: panel.appearance, thumb16: panel.thumb16 })
  ok('面板高度明显缩小（<170px）', panel.panelH > 0 && panel.panelH < 170, { panelH: panel.panelH, panelW: panel.panelW })

  // ---------- C) 填充跟随 ----------
  await p.evaluate(() => {
    const inp = document.querySelector('#farZoomSlider .far-zoom-range')
    inp.value = '60'
    inp.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await sleep(100)
  const fill = await p.evaluate(() => ({
    fill: document.getElementById('farZoomSlider').style.getPropertyValue('--far-zoom-fill'),
    val: document.querySelector('#farZoomSlider .far-zoom-range').value,
  }))
  ok('填充跟随数值（60% → 60%）', fill.fill === '60%' && fill.val === '60', fill)

  ok('无 JS 运行报错', errs.length === 0, { errs: errs.slice(0, 3) })

  const pass = results.filter((r) => r.cond).length
  console.log(`\n==== ${pass}/${results.length} PASS ====`)
  await b.close()
  process.exit(pass === results.length ? 0 : 1)
})().catch((e) => { console.error('PROBE ERROR', e); process.exit(2) })
