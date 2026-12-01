/**
 * v1.14.0 线上验收（真实浏览器 · 直接打线上分享链接）
 * 目的：证明**已发布的那一份产物**（不是本地 dist）包含本次修复：
 *   A. 集球盘（mscorecard，681 顶点）在位；
 *   B. 落袋球沉到台面以下即不可见、无「低于台面仍可见」漏帧；
 *   C. 菜单场景列表含「极简」且能进游戏；
 *   D. 页面零 JS 报错。
 */
const puppeteer = require("puppeteer-core")
const HOST = "https://a7b9dc0cd0da80587.app.workbuddy.host"
const SC = "?sharecode=I67DJCFW6E"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const waitFor = async (p, fn, b, l) => {
  const t = Date.now()
  while (Date.now() - t < b) {
    if (await p.evaluate(fn).catch(() => false)) return true
    await sleep(150)
  }
  throw new Error("timeout " + l)
}
let pass = 0, fail = 0
const check = (n, c, d = "") => {
  if (c) { pass++; console.log(`  ✓ ${n}${d ? "  " + d : ""}`) }
  else { fail++; console.log(`  ✗ ${n}${d ? "  " + d : ""}`) }
}

;(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/chromium",
    headless: "new",
    protocolTimeout: 240000,
    args: [
      "--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--ozone-platform=headless", "--use-gl=angle", "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader", "--in-process-gpu", "--disable-gpu-sandbox",
      "--window-size=900,760", "--user-data-dir=/tmp/chrome-live-" + Date.now(),
    ],
    env: { ...process.env, DISPLAY: "" },
  })
  const p = await browser.newPage()
  const errs = []
  p.on("pageerror", (e) => errs.push(String(e)))
  try {
    console.log("== 领取分享码 cookie ==")
    await p.goto(`${HOST}/${SC}`, { waitUntil: "domcontentloaded", timeout: 120000 })
    await sleep(800)

    console.log("== 菜单：场景列表 ==")
    await p.goto(`${HOST}/menu.html`, { waitUntil: "domcontentloaded", timeout: 120000 })
    await sleep(1500)
    const menu = await p.evaluate(() => {
      const cards = Array.from(document.querySelectorAll("#sceneCards .skin-card"))
      return {
        ids: cards.map((c) => c.getAttribute("data-scene")),
        names: cards.map((c) => (c.querySelector(".skin-name") || {}).textContent || ""),
        ver: window.__BILLIARDS_VERSION__,
      }
    })
    console.log("  场景:", JSON.stringify(menu.ids), " 版本:", menu.ver)
    check("场景列表含 min（极简）", menu.ids.includes("min"))
    check("版本为 1.14.0", String(menu.ver).startsWith("1.14.0"), menu.ver)

    console.log("== 对局：集球盘 + 落袋球可见性 ==")
    await p.goto(`${HOST}/play.html?bot=ClawBreak`, { waitUntil: "domcontentloaded", timeout: 150000 })
    await waitFor(p, () => { const c = document.querySelector("#viewP1 canvas"); return !!(c && c.width > 0) }, 120000, "canvas")
    await waitFor(p, () => {
      const c = window.container
      return !!(c && c.table && c.table.cue && c.table.cue.aimInputs && !c.table.cue.aimInputs.isDisabled())
    }, 180000, "aim")
    await sleep(2500)

    const tray = await p.evaluate(() => {
      const out = []
      window.container.view.scene.traverse((o) => {
        if (!o.isMesh) return
        const mats = Array.isArray(o.material) ? o.material : [o.material]
        for (const m of mats) {
          if (m && /mscorecard/i.test(String(m.name || ""))) {
            out.push({ name: o.name, verts: o.geometry?.attributes?.position?.count ?? 0 })
          }
        }
      })
      return out
    })
    console.log("  mscorecard mesh:", JSON.stringify(tray))
    check("集球盘（>50 顶点）在位", tray.some((t) => t.verts > 50))

    const vis = await p.evaluate(() => {
      const t = window.container.table
      const R = t.balls[0].ballmesh.mesh.geometry.parameters.radius
      const PX = 43 * R + 1.6 * R
      const PY = 21 * R + 1.6 * R
      const centres = [[-PX, PY], [PX, -PY], [0, PY], [0, -PY], [PX, PY], [-PX, -PY]]
      const ids = [2, 3, 5, 6, 7, 8]
      const STEP = 1 / 512
      const rep = []
      for (let i = 0; i < centres.length; i++) {
        const b = t.balls.find((x) => x.id === ids[i])
        if (!b) continue
        b.pos.set(centres[i][0], centres[i][1], 0)
        b.vel.set(0, 0.02, 0)
        b.rvel.set(0, 0, 0)
        let hiddenAt = -1
        let leak = null
        for (let k = 0; k < 400; k++) {
          try { t.advance(STEP) } catch (e) { break }
          t.updateBallMesh(STEP)
          const z = b.pos.z || 0
          if (hiddenAt < 0 && b.ballmesh.mesh.visible === false) hiddenAt = k
          if (z < -0.5 * R && b.ballmesh.mesh.visible && !leak) leak = { k, z: +z.toFixed(4) }
        }
        rep.push({ id: ids[i], state: b.state, hiddenAt, leak })
      }
      return rep
    })
    vis.forEach((r) => console.log("  ", JSON.stringify(r)))
    check("六球全部落袋并隐藏", vis.length === 6 && vis.every((r) => r.hiddenAt >= 0))
    check("零「低于台面仍可见」漏帧", vis.every((r) => !r.leak))

    await p.screenshot({ path: "/tmp/live_v1140.png" })
    check("页面零 JS 报错", errs.length === 0, errs.slice(0, 2).join(" | "))

    console.log("\n=== 线上验收" + (fail === 0 ? "通过 ✅" : "失败 ❌") + " ===")
    console.log(`  通过 ${pass} / 失败 ${fail}`)
    await browser.close()
    process.exit(fail === 0 ? 0 : 1)
  } catch (e) {
    console.error("异常:", e.message, errs.slice(0, 3))
    await browser.close()
    process.exit(2)
  }
})()
