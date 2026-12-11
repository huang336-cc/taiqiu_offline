/**
 * v2.0.1 探针：验证工具条单行收缩 + 吸附/网格开关收进「设置」弹层，
 * 且开关切换真实作用于编辑器、偏好持久化、提示点更新。
 */
const puppeteer = require('/workspace/dev/source/billiards-cn/node_modules/puppeteer-core')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

;(async () => {
  const b = await puppeteer.launch({
    executablePath: '/usr/bin/google-chrome',
    headless: 'new',
    args: [
      '--no-sandbox', '--disable-dev-shm-usage',
      '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
      '--disable-gpu-sandbox',
      '--user-data-dir=/tmp/tset-' + Date.now(), '--window-size=1280,720',
    ],
    defaultViewport: { width: 1280, height: 720 },
  })
  const p = await b.newPage()
  const errs = []
  p.on('pageerror', (e) => errs.push(String(e.message).slice(0, 200)))
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 200))
  })
  const results = []
  const check = (name, ok, detail = '') => {
    results.push({ name, ok })
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`)
  }

  await p.goto(
    'http://127.0.0.1:8190/play.html?ruletype=freetraining&practice=true&debug=1',
    { waitUntil: 'load', timeout: 120000 }
  )
  await p.waitForFunction(
    () => {
      const c = globalThis.__bc?.container
      return !!(c && c.table && document.getElementById('trainingToolbar') && c.controller)
    },
    { timeout: 90000 }
  )
  await sleep(1200)

  // ── 1. 主条单行 11 键 ──
  const bar = await p.evaluate(() => {
    const root = document.getElementById('trainingToolbar')
    const btns = [...root.querySelectorAll('[data-act]')]
    const rect = root.getBoundingClientRect()
    return {
      count: btns.length,
      acts: btns.map((b) => b.dataset.act),
      height: Math.round(rect.height),
      rows: btns.map((b) => Math.round(b.getBoundingClientRect().top)).filter((v, i, a) => a.indexOf(v) === i).length,
    }
  })
  check('主条 11 键', bar.count === 11, `count=${bar.count}`)
  check('主条单行', bar.rows === 1, `rows=${bar.rows} height=${bar.height}px`)
  check('主条高度已收缩(<50px)', bar.height < 50, `${bar.height}px`)
  check('吸附/网格不再常驻主条', !bar.acts.includes('grid') && !bar.acts.includes('open-snap'), bar.acts.join(','))
  check('设置键在主条', bar.acts.includes('open-settings'))

  // ── 2. 设置弹层默认折叠 ──
  const beforePanel = await p.evaluate(() => !!document.querySelector('.training-panel'))
  check('设置弹层默认折叠', !beforePanel)

  // ── 3. 点设置弹出，含三类开关 ──
  await p.click('[data-act="open-settings"]')
  await sleep(300)
  const panel = await p.evaluate(() => {
    const el = document.querySelector('.training-panel')
    if (!el) return null
    return {
      acts: [...el.querySelectorAll('[data-act]')].map((b) => b.dataset.act),
      title: el.querySelector('.tp-head span')?.textContent,
      top: Math.round(el.getBoundingClientRect().top),
    }
  })
  check('点设置弹出面板', !!panel)
  check('面板含网格线开关', !!panel && panel.acts.includes('show-grid'))
  check('面板含库边吸附开关', !!panel && panel.acts.includes('snap-cushion'))
  check('面板含网格吸附开关', !!panel && panel.acts.includes('snap-grid'))
  check('面板含间距选项', !!panel && panel.acts.filter((a) => a === 'spacing').length === 3)
  check('面板贴近工具条(top<70)', !!panel && panel.top < 70, panel ? `top=${panel.top}px` : '')

  // ── 4. 切换库边吸附：面板仍在、状态翻转、编辑器同步 ──
  const st0 = await p.evaluate(() => {
    const ed = globalThis.__bc.container.controller
    return { cushion: ed.snapCushion, grid: ed.snapGrid, showGrid: ed.showGridOnDrag }
  })
  await p.click('.training-panel [data-act="snap-cushion"]')
  await sleep(300)
  const st1 = await p.evaluate(() => {
    const ed = globalThis.__bc.container.controller
    const stillOpen = !!document.querySelector('.training-panel')
    const btn = document.querySelector('.training-panel [data-act="snap-cushion"]')
    return {
      cushion: ed.snapCushion,
      stillOpen,
      label: btn?.querySelector('em')?.textContent,
      toast: document.getElementById('trainingToast')?.textContent,
    }
  })
  check('切换库边吸附生效', st1.cushion !== st0.cushion, `${st0.cushion}→${st1.cushion}`)
  check('切换后面板保持展开', st1.stillOpen)
  check('开关状态文字同步', st1.label === (st1.cushion ? '开' : '关'), st1.label)

  // ── 5. 切换网格线显示开关 ──
  await p.click('.training-panel [data-act="show-grid"]')
  await sleep(300)
  const sg = await p.evaluate(() => ({
    showGrid: globalThis.__bc.container.controller.showGridOnDrag,
    stillOpen: !!document.querySelector('.training-panel'),
  }))
  check('拖动网格线开关生效', sg.showGrid !== st0.showGrid, `${st0.showGrid}→${sg.showGrid}`)
  check('网格开关后面板仍展开', sg.stillOpen)

  // ── 6. 关闭面板后设置键出现自定义提示点 ──
  await p.click('.training-panel [data-act="panel-close"]')
  await sleep(800) // 等 refresh 定时器（400ms）跑一轮
  const afterClose = await p.evaluate(() => {
    const el = document.querySelector('[data-act="open-settings"]')
    const raw = globalThis.localStorage?.getItem('billiards_cn_training_v1')
    return {
      panelGone: !document.querySelector('.training-panel'),
      modified: el?.classList.contains('modified'),
      saved: raw ? JSON.parse(raw) : null,
    }
  })
  check('关闭后面板消失', afterClose.panelGone)
  check('设置键出现自定义提示点', afterClose.modified)
  check('偏好已持久化', !!afterClose.saved && afterClose.saved.snapCushion === st1.cushion, JSON.stringify(afterClose.saved))

  // ── 7. 间距切换 ──
  await p.click('[data-act="open-settings"]')
  await sleep(250)
  await p.click('.training-panel [data-act="spacing"][data-v="4"]')
  await sleep(300)
  const sp = await p.evaluate(() => ({
    spacing: globalThis.__bc.container.controller.gridSpacing,
    on: document.querySelector('.training-panel [data-act="spacing"][data-v="4"]')?.classList.contains('on'),
  }))
  check('间距切到2球生效', Math.abs(sp.spacing - 4 * 0.028575) < 1e-3 || sp.on, `spacing=${sp.spacing} on=${sp.on}`)

  // ── 8. 恢复默认后提示点消失 ──
  await p.click('.training-panel [data-act="snap-cushion"]') // 复原
  await sleep(200)
  await p.click('.training-panel [data-act="show-grid"]') // 复原
  await sleep(200)
  await p.click('.training-panel [data-act="spacing"][data-v="2"]') // 复原间距
  await sleep(200)
  await p.click('.training-panel [data-act="panel-close"]')
  await sleep(800)
  const restored = await p.evaluate(() => !!document.querySelector('[data-act="open-settings"]')?.classList.contains('modified'))
  check('恢复默认后提示点消失', !restored)

  // ── 9. 无报错（排除沙箱 WebGL/GPU 环境限制）──
  const realErrs = errs.filter((e) => !/webgl|gpu|context/i.test(e))
  check('无 JS 报错', realErrs.length === 0, realErrs.slice(0, 3).join(' | '))

  const pass = results.filter((r) => r.ok).length
  console.log(`\n${pass}/${results.length} 通过`)
  await b.close()
  process.exit(pass === results.length ? 0 : 1)
})().catch((e) => {
  console.error(e)
  process.exit(2)
})
