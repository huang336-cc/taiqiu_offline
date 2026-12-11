/**
 * v2.0.2 探针：
 *  A) 大厅选「自由训练」后对手区禁用（AI 四档 + 局域网隐藏，强制 solo）
 *  B) 工具条/弹窗配色随三套主题变化
 *  C) 设置弹窗底边不被底部操作区遮挡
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
      '--user-data-dir=/tmp/v202-' + Date.now(), '--window-size=1280,720',
    ],
    defaultViewport: { width: 1280, height: 720 },
  })
  const results = []
  const check = (name, ok, detail = '') => {
    results.push({ name, ok })
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`)
  }

  // ═══ A. 大厅对手区 ═══
  const m = await b.newPage()
  const errsM = []
  m.on('pageerror', (e) => errsM.push(String(e.message).slice(0, 200)))
  await m.goto('http://127.0.0.1:8190/menu.html', { waitUntil: 'load', timeout: 90000 })
  await sleep(1800)
  // 点自由训练卡
  await m.evaluate(() => {
    const card = document.querySelector('.mode-card[data-rule="freetraining"]')
    if (card) card.click()
  })
  await sleep(500)
  const opp = await m.evaluate(() => {
    const btns = [...document.querySelectorAll('#opponentSeg .seg-btn')]
    const info = (b) => ({
      op: b.getAttribute('data-opponent'),
      visible: getComputedStyle(b).display !== 'none',
      disabled: !!b.disabled,
      active: b.classList.contains('active'),
    })
    const lan = document.getElementById('btnLanEntry')
    return {
      btns: btns.map(info),
      lanVisible: lan ? getComputedStyle(lan).display !== 'none' : null,
      lanDisabled: lan ? !!lan.disabled : null,
      desc: document.getElementById('oppoDesc')?.textContent || '',
      metaVisible: (() => { const x = document.getElementById('opponentMeta'); return x ? getComputedStyle(x).display !== 'none' : null })(),
    }
  })
  const ai = opp.btns.filter((b) => b.op !== 'solo')
  check('自由训练：所有AI隐藏', ai.length >= 3 && ai.every((b) => !b.visible && b.disabled), JSON.stringify(ai.map((b) => b.op + ':' + b.visible)))
  check('自由训练：练习键可见可点', (() => { const s = opp.btns.find((b) => b.op === 'solo'); return !!s && s.visible && !s.disabled && s.active })())
  check('自由训练：局域网入口隐藏', opp.lanVisible === false && opp.lanDisabled === true, `visible=${opp.lanVisible} disabled=${opp.lanDisabled}`)
  check('自由训练：副标题隐藏', opp.metaVisible === false)
  check('自由训练：描述文案更新', /没有对手/.test(opp.desc), opp.desc)

  // 切回八球，对手区应恢复
  await m.evaluate(() => document.querySelector('.mode-card[data-rule="eightball"]')?.click())
  await sleep(400)
  const opp2 = await m.evaluate(() => {
    const btns = [...document.querySelectorAll('#opponentSeg .seg-btn')]
    const lan = document.getElementById('btnLanEntry')
    return {
      allVisible: btns.every((b) => getComputedStyle(b).display !== 'none' && !b.disabled),
      lanVisible: lan ? getComputedStyle(lan).display !== 'none' : null,
      metaVisible: (() => { const x = document.getElementById('opponentMeta'); return x ? getComputedStyle(x).display !== 'none' : null })(),
    }
  })
  check('切回八球：对手区恢复', opp2.allVisible && opp2.lanVisible === true && opp2.metaVisible === true, JSON.stringify(opp2))
  check('大厅无 JS 报错', errsM.length === 0, errsM.slice(0, 2).join(' | '))
  await m.close()

  // ═══ B/C. 游戏页主题 + 弹窗高度 ═══
  const p = await b.newPage()
  const errsP = []
  p.on('pageerror', (e) => errsP.push(String(e.message).slice(0, 200)))
  await p.goto('http://127.0.0.1:8190/play.html?ruletype=freetraining&practice=true&debug=1', { waitUntil: 'load', timeout: 120000 })
  await p.waitForFunction(() => {
    const c = globalThis.__bc?.container
    return !!(c && c.table && document.getElementById('trainingToolbar') && c.controller)
  }, { timeout: 90000 })
  await sleep(1200)

  // 开局只留母球（游戏页再确认一次）
  const balls = await p.evaluate(() => globalThis.__bc.container.table.balls.length)
  check('开局只有母球', balls === 1, String(balls))

  // 三套主题：逐一设置 data-ui-theme，读工具条与按钮的 computed 颜色
  const themeColors = {}
  for (const theme of ['ivory', 'felt', 'midnight']) {
    await p.evaluate((t) => { document.documentElement.setAttribute('data-ui-theme', t) }, theme)
    await sleep(200)
    themeColors[theme] = await p.evaluate(() => {
      const bar = document.querySelector('.training-toolbar')
      const btn = document.querySelector('.tb-btn')
      return {
        barBg: getComputedStyle(bar).backgroundImage,
        barBorder: getComputedStyle(bar).borderBottomColor,
        btnColor: getComputedStyle(btn).color,
      }
    })
  }
  const ivory = themeColors.ivory
  const midnight = themeColors.midnight
  check('工具条背景随主题变化', ivory.barBg !== midnight.barBg, `ivory≠midnight: ${ivory.barBg !== midnight.barBg}`)
  check('工具条边框随主题变化', ivory.barBorder !== midnight.barBorder, `${ivory.barBorder} vs ${midnight.barBorder}`)
  check('按钮文字色随主题变化', ivory.btnColor !== midnight.btnColor, `${ivory.btnColor} vs ${midnight.btnColor}`)
  check('主题色非硬编码木色', !/43,\s*33,\s*24|42,\s*32,\s*22/.test(midnight.barBg), midnight.barBg.slice(0, 60))

  // 弹窗高度：打开设置，量底边 vs 底部操作区顶边
  await p.evaluate(() => { document.documentElement.setAttribute('data-ui-theme', 'midnight') })
  await p.click('[data-act="open-settings"]')
  await sleep(350)
  const geo = await p.evaluate(() => {
    const panel = document.querySelector('.training-panel')
    const bar = document.querySelector('.bb-panel, .bottom-bar, [class*="bottom"]')
    const pr = panel.getBoundingClientRect()
    // 底部操作区：取页面里最底部的大型固定/静态面板
    let bottomTop = window.innerHeight
    document.querySelectorAll('div').forEach((d) => {
      const r = d.getBoundingClientRect()
      if (r.height > 50 && r.height < 120 && r.bottom >= window.innerHeight - 2 && r.top > window.innerHeight * 0.7) {
        bottomTop = Math.min(bottomTop, r.top)
      }
    })
    return {
      panelTop: Math.round(pr.top),
      panelBottom: Math.round(pr.bottom),
      panelHeight: Math.round(pr.height),
      bottomTop: Math.round(bottomTop),
      innerHeight: window.innerHeight,
      scrollable: panel.scrollHeight > panel.clientHeight + 1,
    }
  })
  check('弹窗底边不进底部操作区', geo.panelBottom <= geo.bottomTop + 1, `panelBottom=${geo.panelBottom} bottomTop=${geo.bottomTop}`)
  check('弹窗顶部贴工具条下方', geo.panelTop >= 40 && geo.panelTop < 70, `top=${geo.panelTop}`)
  check('内容超高时可滚动(或不超)', geo.scrollable || geo.panelHeight < geo.innerHeight - 130, `h=${geo.panelHeight} scrollable=${geo.scrollable}`)
  check('游戏页无 JS 报错', errsP.length === 0, errsP.slice(0, 2).join(' | '))

  const pass = results.filter((r) => r.ok).length
  console.log(`\n${pass}/${results.length} 通过`)
  await b.close()
  process.exit(pass === results.length ? 0 : 1)
})().catch((e) => {
  console.error(e)
  process.exit(2)
})
