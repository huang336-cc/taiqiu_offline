/**
 * v2.0.0 自由训练 · 击球流程探针：
 * 验证「打一杆不判胜负、落袋球留在袋里、复位能还原布局」。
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
      '--user-data-dir=/tmp/ft2-' + Date.now(), '--window-size=1280,720',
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

  // 记录初始布局
  const before = await p.evaluate(() => {
    const c = globalThis.__bc.container
    return c.table.balls.map((x) => ({ label: x.label, x: x.pos.x, y: x.pos.y }))
  })

  // 切到瞄准态并击球
  await p.click('[data-act="edit"]')
  await sleep(600)
  const aimName = await p.evaluate(() => globalThis.__bc.container.controller?.name)
  check('进入瞄准态', aimName === 'Aim', aimName)

  await p.evaluate(() => {
    const c = globalThis.__bc.container
    c.table.cue.aim.power = 0.6
  })
  await p.click('#cueHit')

  // 先确认真的进了击球控制器（球刚被击出时 state 还没切到 Rolling，
  // 直接等 allStationary 会立刻返回 true，测不到击球）
  const enteredPlayShot = await p
    .waitForFunction(
      () => globalThis.__bc.container.controller?.name === 'PlayShot',
      { timeout: 5000 }
    )
    .then(() => true)
    .catch(() => false)
  check('击球进入 PlayShot', enteredPlayShot)

  // 再等这一杆打完
  await p.waitForFunction(
    () => {
      const c = globalThis.__bc.container
      return c.controller?.name !== 'PlayShot' && c.table.allStationary()
    },
    { timeout: 60000 }
  )
  await sleep(1200)

  const afterShot = await p.evaluate(() => {
    const c = globalThis.__bc.container
    return {
      controller: c.controller?.name,
      balls: c.table.balls.map((x) => ({
        label: x.label,
        x: x.pos.x,
        y: x.pos.y,
        onTable: x.onTable(),
      })),
    }
  })
  check('击球后回到瞄准（不判胜负）', afterShot.controller === 'Aim', afterShot.controller)

  const moved = afterShot.balls.filter((x, i) => {
    const o = before[i]
    return o && (Math.abs(o.x - x.x) > 1e-3 || Math.abs(o.y - x.y) > 1e-3)
  }).length
  check('球确实被打动了', moved > 0, `${moved} 颗移动`)

  // 复位：回到开局布局
  await p.click('[data-act="reset"]')
  await sleep(700)
  const afterReset = await p.evaluate(() => {
    const c = globalThis.__bc.container
    return {
      controller: c.controller?.name,
      balls: c.table.balls.map((x) => ({
        label: x.label,
        x: x.pos.x,
        y: x.pos.y,
        onTable: x.onTable(),
      })),
    }
  })

  const restored = afterReset.balls.filter((x) => {
    const o = before.find((y) => y.label === x.label)
    return (
      o &&
      x.onTable &&
      Math.abs(o.x - x.x) < 1e-3 &&
      Math.abs(o.y - x.y) < 1e-3
    )
  }).length
  check('复位还原全部球位', restored === before.length, `${restored}/${before.length}`)
  check('复位后球数不变', afterReset.balls.length === before.length,
    `${afterReset.balls.length} vs ${before.length}`)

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
