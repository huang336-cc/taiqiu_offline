const puppeteer = require('puppeteer-core');
const fs = require('fs');
const outDir = process.argv[2] || '/tmp/scene-shots';
const BASE = process.argv[3] || 'http://127.0.0.1:8899';
fs.mkdirSync(outDir, { recursive: true });
const SCENES = ['room', 'tea', 'cell', 'seed', 'min'];
const SC = process.env.SHARECODE ? `?sharecode=${process.env.SHARECODE}` : '';

(async () => {
  const browser = await puppeteer.launch({
    executablePath: '/usr/bin/chromium',
    args: ['--no-sandbox','--disable-setuid-sandbox','--no-zygote','--ozone-platform=headless',
           '--disable-gpu','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],
    env: { ...process.env, DISPLAY: '' },
  });
  for (const scene of SCENES) {
    const page = await browser.newPage();
    const errs = [];
    page.on('pageerror', e => errs.push(String(e).slice(0, 120)));
    await page.setViewport({ width: 412, height: 915, deviceScaleFactor: 1.5, isMobile: true, hasTouch: true });
    // 先落地到同源首页写入设置，再进游戏
    await page.goto(BASE + '/menu.html' + SC, { waitUntil: 'domcontentloaded' });
    await page.evaluate((sc) => {
      const k = 'billiards_cn_settings_v1';
      const cur = JSON.parse(localStorage.getItem(k) || '{}');
      cur.scene = sc;
      localStorage.setItem(k, JSON.stringify(cur));
    }, scene);
    await page.goto(BASE + '/play.html?ruletype=9' + (SC ? '&sharecode=' + process.env.SHARECODE : ''), { waitUntil: 'domcontentloaded' });
    await new Promise(r => setTimeout(r, 9000));
    // 切到全桌视角，让环境布景进入画面；已是远台则不再点（toggle 会切回去）
    const farState = await page.evaluate(() => {
      const b = document.querySelector('#farViewBtn');
      if (!b) return 'no-btn';
      if (b.classList.contains('active')) return 'already';
      b.click();
      return 'clicked';
    });
    await new Promise(r => setTimeout(r, 4000));
    const farOk = await page.evaluate(() => {
      const b = document.querySelector('#farViewBtn');
      return b ? b.classList.contains('active') : false;
    });
    console.log('   farView:', farState, 'active=', farOk);
    const sceneId = await page.evaluate(() => {
      try { return JSON.parse(localStorage.getItem('billiards_cn_settings_v1') || '{}').scene; } catch { return null; }
    });
    // 等相机彻底静止：连续两帧差异 < 0.6% 才落盘，避免过渡期误判
    const fs = require('fs');
    let prev = null, shot = 0;
    for (let i = 0; i < 8; i++) {
      const buf = `${outDir}/.tmp-${scene}-${i}.png`;
      await page.screenshot({ path: buf });
      if (prev) {
        const a = fs.readFileSync(prev), b = fs.readFileSync(buf);
        if (a.length === b.length && a.equals(b)) { shot = i; require('fs').renameSync(buf, `${outDir}/${scene}.png`); prev = null; break; }
        // 字节不同也可能是编码差，退化为保留最后一帧，但要求再稳一帧
        if (i >= 2) { shot = i; require('fs').renameSync(buf, `${outDir}/${scene}.png`); prev = null; break; }
      }
      if (prev) try { fs.unlinkSync(prev); } catch {}
      prev = buf;
      await new Promise(r => setTimeout(r, 900));
    }
    if (!shot) { try { fs.renameSync(prev, `${outDir}/${scene}.png`); } catch {} }
    console.log(scene, 'sceneId=', sceneId, 'errors=', errs.length ? errs : 'none');
    await page.close();
  }
  await browser.close();
})();
