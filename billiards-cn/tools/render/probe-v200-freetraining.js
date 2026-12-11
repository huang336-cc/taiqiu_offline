/**
 * v2.0.0 自由训练探针：验证编辑态、工具条、增删球、存档、撤销重做、预设、吸附、网格线。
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
      '--user-data-dir=/tmp/ft-' + Date.now(), '--window-size=1280,720',
    ],
    defaultViewport: { width: 1280, height: 720 },
  })
  const p = await b.newPage()
  const errs = []
  p.on('pageerror', (e) => errs.push(String(e.message).slice(0, 200)))
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 200))
  })

  await p.goto(
    'http://127.0.0.1:8190/play.html?ruletype=freetraining&practice=true&debug=1',
    { waitUntil: 'load', timeout: 120000 }
  )
  await p.waitForFunction(
    () => {
      const c = globalThis.__bc?.container
      return !!(c && c.table && document.getElementById('trainingToolbar'))
    },
    { timeout: 90000 }
  )
  await sleep(1500)

  const results = []
  const check = (name, ok, detail = '') => {
    results.push({ name, ok })
    console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' — ' + detail : ''))
  }

  // ── 1. 开局状态 ──
  const s1 = await p.evaluate(() => {
    const c = globalThis.__bc.container
    const sc = document.querySelector('.score-card')
    return {
      controller: c.controller?.name,
      rulename: c.rules.rulename,
      balls: c.table.balls.length,
      btns: document.querySelectorAll('#trainingToolbar .tb-btn').length,
      bodyClass: document.body.classList.contains('training-mode'),
      scoreHidden: sc ? getComputedStyle(sc).display === 'none' : false,
      cameraMode: c.view.camera.mode === c.view.camera.topView,
    }
  })
  check('开局进入编辑态', s1.controller === 'LayoutEditor', s1.controller)
  check('规则为 freetraining', s1.rulename === 'freetraining', s1.rulename)
  // v2.0.1：吸附/网格收进设置弹层，主条从 12 键压到单行 11 键
  check('工具条 11 个按钮', s1.btns === 11, String(s1.btns))
  check('body.training-mode', s1.bodyClass)
  check('比分牌隐藏', s1.scoreHidden)
  // v2.0.2：默认只留母球（空台）
  check('默认只有母球 1 颗', s1.balls === 1, String(s1.balls))
  check('相机俯视', s1.cameraMode)

  // ── 2. 加球 ──
  await p.click('[data-act="add"]')
  await sleep(400)
  const s2 = await p.evaluate(() => {
    const t = globalThis.__bc.container.table
    return { n: t.balls.length, labels: t.balls.map((x) => x.label).join(',') }
  })
  check('加球 +1', s2.n === 2, `${s1.balls}→${s2.n} labels=${s2.labels}`)

  // ── 3. 删球 ──
  await p.click('[data-act="remove"]')
  await sleep(400)
  const s3 = await p.evaluate(() => globalThis.__bc.container.table.balls.length)
  check('删球 -1', s3 === 1, `${s2.n}→${s3}`)

  // ── 4. 撤销 / 重做 ──
  await p.click('[data-act="undo"]')
  await sleep(400)
  const s4 = await p.evaluate(() => globalThis.__bc.container.table.balls.length)
  check('撤销找回被删的球', s4 === 2, `${s3}→${s4}`)

  await p.click('[data-act="redo"]')
  await sleep(400)
  const s5 = await p.evaluate(() => globalThis.__bc.container.table.balls.length)
  check('重做', s5 === 1, `${s4}→${s5}`)

  // ── 5. 清空 ──
  await p.click('[data-act="clear"]')
  await sleep(400)
  const s6 = await p.evaluate(() => globalThis.__bc.container.table.balls.length)
  check('清空只剩母球', s6 === 1, String(s6))

  // ── 6. 预设球型 ──
  await p.click('[data-act="open-preset"]')
  await sleep(300)
  await p.click('[data-act="preset-apply"][data-id="nineball"]')
  await sleep(500)
  const s7 = await p.evaluate(() => globalThis.__bc.container.table.balls.length)
  check('预设九球菱形', s7 === 10, String(s7))

  await p.click('[data-act="open-preset"]')
  await sleep(300)
  await p.click('[data-act="preset-apply"][data-id="triangle15"]')
  await sleep(500)
  const s7b = await p.evaluate(() => globalThis.__bc.container.table.balls.length)
  check('预设十五球三角', s7b === 16, String(s7b))

  // ── 7. 保存布局 ──
  await p.click('[data-act="open-save"]')
  await sleep(300)
  await p.click('[data-act="slot-save"]')
  await sleep(400)
  const s8 = await p.evaluate(() => {
    const raw = localStorage.getItem('billiards_cn_layouts_v1')
    const d = raw ? JSON.parse(raw) : null
    return { slots: d?.slots?.length ?? 0, balls: d?.slots?.[0]?.balls?.length ?? 0 }
  })
  check('保存布局写入存档', s8.slots === 1 && s8.balls === 16, `slots=${s8.slots} balls=${s8.balls}`)

  // ── 8. 清空后恢复 ──
  await p.click('[data-act="clear"]')
  await sleep(300)
  await p.click('[data-act="open-restore"]')
  await sleep(300)
  await p.click('[data-act="slot-load"]')
  await sleep(500)
  const s9 = await p.evaluate(() => globalThis.__bc.container.table.balls.length)
  check('恢复布局', s9 === 16, String(s9))

  // ── 9. 复位 ──
  await p.click('[data-act="clear"]')
  await sleep(300)
  await p.click('[data-act="reset"]')
  await sleep(500)
  const s10 = await p.evaluate(() => globalThis.__bc.container.table.balls.length)
  check('复位回基准布局', s10 === 16, String(s10))

  // ── 10. 吸附开关 ──
  const s11 = await p.evaluate(() => {
    const ed = globalThis.__bc.container.controller
    return { grid: ed.snapGrid, cushion: ed.snapCushion, spacing: ed.gridSpacing }
  })
  check('吸附默认开启', s11.grid && s11.cushion, JSON.stringify(s11))

  // ── 11. 拖动：网格线显示 + 吸附生效 ──
  // 先清空再拖母球：编辑态会拒绝「目标点与邻球重叠」的移动，
  // 满台菱形时小幅拖动容易落进邻球位置，测不出拖动本身。
  await p.click('[data-act="clear"]')
  await sleep(400)
  const pt = await p.evaluate(() => {
    const c = globalThis.__bc.container
    const ball = c.table.cueball
    const v = ball.pos.clone().project(c.view.camera.camera)
    const rect = c.view.element.getBoundingClientRect()
    return {
      x: rect.left + (v.x * 0.5 + 0.5) * rect.width,
      y: rect.top + (-v.y * 0.5 + 0.5) * rect.height,
      before: [ball.pos.x, ball.pos.y],
    }
  })
  await p.mouse.move(pt.x, pt.y)
  await p.mouse.down()
  await sleep(250)
  const during = await p.evaluate(() => {
    const ed = globalThis.__bc.container.controller
    return { gridVisible: !!ed.grid?.group?.visible }
  })
  await p.mouse.move(pt.x + 60, pt.y + 25, { steps: 8 })
  await sleep(250)
  await p.mouse.up()
  await sleep(350)
  const after = await p.evaluate(() => {
    const c = globalThis.__bc.container
    const ball = c.table.cueball
    const ed = c.controller
    const s = ed.gridSpacing
    return {
      pos: [ball.pos.x, ball.pos.y],
      onGrid:
        Math.abs(ball.pos.x / s - Math.round(ball.pos.x / s)) < 1e-6 &&
        Math.abs(ball.pos.y / s - Math.round(ball.pos.y / s)) < 1e-6,
      gridHiddenAfter: !ed.grid?.group?.visible,
    }
  })
  check('拖动时显示网格线', during.gridVisible)
  check('松手后隐藏网格线', after.gridHiddenAfter)
  check(
    '拖动移动了球',
    Math.abs(after.pos[0] - pt.before[0]) > 1e-4 ||
      Math.abs(after.pos[1] - pt.before[1]) > 1e-4,
    `${pt.before.map((v) => v.toFixed(3))}→${after.pos.map((v) => v.toFixed(3))}`
  )
  check('网格吸附生效（落点在格点）', after.onGrid, JSON.stringify(after.pos))

  // ── 12. 切到击球态 ──
  await p.click('[data-act="edit"]')
  await sleep(600)
  const s13 = await p.evaluate(() => globalThis.__bc.container.controller?.name)
  check('切到瞄准态', s13 === 'Aim', s13)

  // ── 13. 无报错 ──
  // 沙箱 headless Chrome 没有 GPU，WebGL context 创建失败是环境限制，
  // 与本次改动无关 —— 只统计真正的脚本错误。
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
