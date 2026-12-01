/* v1.17.6：局域网弹窗闪烁修复验收
   核心：逐帧采样 #lanPanel 的 opacity，确认点击后全程稳定（无 <0.9 的谷值），
   位置不跳变、hidden 只切换一次，且关闭/建房/加入功能正常。
   环境：file://(APK解包) / http:// / 线上分享链接；横屏 + 竖屏。 */
const puppeteer = require("puppeteer-core")

const arg = process.argv.find(a => a.startsWith("--base="))
const BASE = arg ? arg.slice("--base=".length) : "http://127.0.0.1:8190"

function mkUrl(base) {
  if (base.indexOf("sharecode=") >= 0) {
    const u = new URL(base)
    u.pathname = u.pathname.replace(/\/?$/, "/") + "menu.html"
    return u.toString()
  }
  return base.replace(/\/$/, "") + "/menu.html"
}

async function run(br, url, viewport, label, out) {
  const p = await br.newPage()
  await p.setViewport(viewport)
  await p.goto(url, { waitUntil: "load", timeout: 90000 })
  // 重置对手存档为 solo，确保面板初始关闭（避免测试间 localStorage 串扰）
  await p.evaluate(() => {
    try {
      const k = "billiards_cn_settings_v1"
      const s = JSON.parse(localStorage.getItem(k) || "{}")
      s.lastOpponent = "solo"
      localStorage.setItem(k, JSON.stringify(s))
    } catch (e) {}
  })
  await p.reload({ waitUntil: "load", timeout: 90000 })
  await new Promise(r => setTimeout(r, 1200))

  // 安装逐帧采样 + hidden 变化计数
  await p.evaluate(() => {
    window.__frames = []
    window.__hiddenMut = 0
    window.__t0 = performance.now()
    const el = document.getElementById("lanPanel")
    new MutationObserver(() => { window.__hiddenMut++ }).observe(el, { attributes: true, attributeFilter: ["hidden"] })
    function tick() {
      if (el && !el.hidden) {
        const cs = getComputedStyle(el)
        const r = el.getBoundingClientRect()
        window.__frames.push({
          t: Math.round(performance.now() - window.__t0),
          op: +(+cs.opacity).toFixed(3),
          y: Math.round(r.y), h: Math.round(r.height)
        })
      }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })

  await p.click("#btnLanEntry")
  await new Promise(r => setTimeout(r, 1400))
  const data = await p.evaluate(() => ({ frames: window.__frames, hiddenMut: window.__hiddenMut }))
  await p.close()

  const dips = data.frames.filter(f => f.op < 0.9)
  const ys = [...new Set(data.frames.map(f => f.y))]
  const passed = dips.length === 0 && data.hiddenMut === 1 && ys.length <= 1 && data.frames.length > 5

  out.push({ label, passed, frames: data.frames.length, dips: dips.length,
    minOp: Math.min(...data.frames.map(f => f.op)), hiddenMut: data.hiddenMut, yVals: ys })
}

;(async () => {
  const br = await puppeteer.launch({
    executablePath: "/usr/bin/chromium", headless: true, protocolTimeout: 300000,
    args: ["--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--allow-file-access-from-files", "--user-data-dir=/tmp/chrome-lanfix-" + Date.now()]
  })
  const url = mkUrl(BASE)
  const out = []
  await run(br, url, { width: 960, height: 540, deviceScaleFactor: 2 }, "横屏960x540", out)
  await run(br, url, { width: 412, height: 915, deviceScaleFactor: 2 }, "竖屏412x915", out)

  // 功能验收（另开一页，验证关闭/建房/加入提示）
  const p = await br.newPage()
  await p.setViewport({ width: 960, height: 540, deviceScaleFactor: 2 })
  await p.goto(url, { waitUntil: "load", timeout: 90000 })
  await p.evaluate(() => {
    try {
      const k = "billiards_cn_settings_v1"
      const s = JSON.parse(localStorage.getItem(k) || "{}")
      s.lastOpponent = "solo"
      localStorage.setItem(k, JSON.stringify(s))
    } catch (e) {}
  })
  await p.reload({ waitUntil: "load", timeout: 90000 })
  await new Promise(r => setTimeout(r, 1000))
  let funcOk = {}
  await p.click("#btnLanEntry")
  await new Promise(r => setTimeout(r, 400))
  funcOk.opened = await p.evaluate(() => !document.getElementById("lanPanel").hidden)
  funcOk.hasHost = await p.evaluate(() => !!document.getElementById("lanHostBtn"))
  funcOk.hasJoin = await p.evaluate(() => !!document.getElementById("lanJoinBtn") && !!document.getElementById("lanPeerInput"))
  await p.click("#lanClose")
  await new Promise(r => setTimeout(r, 300))
  funcOk.closed = await p.evaluate(() => document.getElementById("lanPanel").hidden)
  await p.close()
  await br.close()

  console.log("=== 闪烁逐帧验收 ===")
  out.forEach(o => console.log((o.passed ? "PASS" : "FAIL"), o.label,
    "帧数=" + o.frames, "谷值帧=" + o.dips, "minOp=" + o.minOp,
    "hidden切换=" + o.hiddenMut, "y坐标=" + JSON.stringify(o.yVals)))
  const funcAll = funcOk.opened && funcOk.hasHost && funcOk.hasJoin && funcOk.closed
  console.log((funcAll ? "PASS" : "FAIL"), "功能验收", JSON.stringify(funcOk))
  const allPass = out.every(o => o.passed) && funcAll
  console.log("总计:", (out.filter(o => o.passed).length + (funcAll ? 1 : 0)) + "/" + (out.length + 1), allPass ? "全绿" : "有失败")
  process.exit(allPass ? 0 : 1)
})().catch(e => { console.error(e); process.exit(1) })
