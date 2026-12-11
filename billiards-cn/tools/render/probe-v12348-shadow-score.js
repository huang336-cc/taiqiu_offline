/* v1.23.48 探针：
 *   A) 比分牌 bar 版式球串 = 每行 3 球自动换行（6 球应分 2 行）
 *   B) 球杆阴影彻底清除：GLB 子节点 castShadow=false、shadowMesh 不在场景中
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
      '--user-data-dir=/tmp/chrome-v12348-' + Date.now(),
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
      return !!(c && c.view && c.table && document.getElementById('p1Balls'))
    },
    { timeout: 90000 }
  )
  await sleep(1500)

  // ---------- A) 比分牌球串两行 ----------
  // 强制 bar 版式（确认布局分支）
  await p.evaluate(() => document.documentElement.setAttribute('data-sc-layout', 'bar'))
  await sleep(150)

  const cssState = await p.evaluate(() => {
    const el = document.getElementById('p1Balls')
    const card = document.getElementById('scoreCard')
    const cs = getComputedStyle(el)
    return {
      layout: document.documentElement.getAttribute('data-sc-layout'),
      wrap: cs.flexWrap,
      width: cs.width,
      maxWidth: cs.maxWidth,
      barBall: getComputedStyle(card).getPropertyValue('--bar-ball').trim(),
    }
  })
  ok('bar 版式生效', cssState.layout === 'bar', cssState)
  ok('球串 flex-wrap: wrap', cssState.wrap === 'wrap', { wrap: cssState.wrap })
  ok('球串宽度受 3 球限制（≤45px）', parseFloat(cssState.width) <= 45, { width: cssState.width, maxWidth: cssState.maxWidth })

  // 手动塞 6 个球到 p1Balls，测实际行数
  const rows = await p.evaluate(() => {
    const el = document.getElementById('p1Balls')
    el.innerHTML = ''
    for (let i = 1; i <= 6; i++) {
      const d = document.createElement('div')
      d.className = 'sc-ball'
      d.innerHTML = `<span class="sc-ball-num">${i}</span>`
      el.appendChild(d)
    }
    const tops = Array.from(el.querySelectorAll('.sc-ball')).map((b) => Math.round(b.getBoundingClientRect().top))
    const uniq = Array.from(new Set(tops))
    return { count: el.querySelectorAll('.sc-ball').length, tops, rows: uniq.length }
  })
  ok('6 球分成 2 行（每行 3）', rows.count === 6 && rows.rows === 2, rows)

  // 空串还原（避免影响后续）
  await p.evaluate(() => { document.getElementById('p1Balls').innerHTML = '' })

  // ---------- B) 球杆阴影清除 ----------
  const shadow = await p.evaluate(() => {
    const c = globalThis.__bc.container
    const cue = c.table.cue
    const scene = c.view.scene
    // GLB 杆身：cueBody 下所有 mesh 的 castShadow
    const meshes = []
    cue.cueBody?.traverse?.((o) => { if (o.isMesh) meshes.push(o) })
    const castOn = meshes.filter((m) => m.castShadow).length
    // shadowMesh 是否仍挂在场景树中
    let shadowInScene = false
    scene.traverse((o) => { if (o === cue.shadowMesh) shadowInScene = true })
    return {
      cueMeshCount: meshes.length,
      castShadowOnCount: castOn,
      shadowMeshExists: !!cue.shadowMesh,
      shadowMeshParent: cue.shadowMesh?.parent ? (cue.shadowMesh.parent.type || 'node') : null,
      shadowInScene,
    }
  })
  ok('球杆 GLB 无投影（castShadow 全 false）', shadow.castShadowOnCount === 0, shadow)
  ok('shadowMesh 不在场景树中', shadow.shadowInScene === false, shadow)

  ok('无 JS 运行报错', errs.length === 0, { errs: errs.slice(0, 3) })

  const pass = results.filter((r) => r.cond).length
  console.log(`\n==== ${pass}/${results.length} PASS ====`)
  await b.close()
  process.exit(pass === results.length ? 0 : 1)
})().catch((e) => { console.error('PROBE ERROR', e); process.exit(2) })
