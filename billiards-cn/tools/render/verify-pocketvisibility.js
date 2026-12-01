/**
 * v1.14.0：落袋球「卡在集球通道」视觉兜底验收（真实浏览器 · 真实渲染路径）
 *
 * 病灶：Pocket.updateFall 把落袋球夹在 restingDepth（= -3R - R*id/4，正是球桌
 * 模型「金色集球轨道」的高度）缓慢下沉，要再掉 1 个半径才转 InPocket。这段
 * 过渡球是可见的 → 玩家看到几颗球停在集球轨道上不动，像「卡在通道里」。
 *
 * 修复：ballmesh.updateAll 增加「球心沉到 z < -0.5R 即隐藏」的渲染兜底。
 *
 * 本脚本走容器真实渲染链 table.updateBallMesh() → Ball.updateMesh() →
 * BallMesh.updateAll()，锁死三件事：
 *   A. 球沉到台面以下 → 立刻不可见（不残留轨道上）；
 *   B. 只是刚过袋口（z ≈ 0）时仍可见，不会提前消失；
 *   C. 复位到台面 → 恢复可见；台面上其它球不被误隐藏。
 */
const puppeteer = require("puppeteer-core")
const BASE = "http://127.0.0.1:8161"
const CHROME = "/usr/bin/chromium"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const waitFor = async (p, fn, b, l) => {
  const t = Date.now()
  while (Date.now() - t < b) {
    if (await p.evaluate(fn).catch(() => false)) return true
    await sleep(100)
  }
  throw new Error("timeout " + l)
}
let pass = 0, fail = 0
const check = (name, cond, detail = "") => {
  if (cond) { pass++; console.log(`  ✓ ${name}${detail ? "  " + detail : ""}`) }
  else { fail++; console.log(`  ✗ ${name}${detail ? "  " + detail : ""}`) }
}

;(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: "new",
    protocolTimeout: 200000,
    args: [
      "--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--ozone-platform=headless", "--use-gl=angle", "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader", "--in-process-gpu", "--disable-gpu-sandbox",
      "--window-size=900,700", "--user-data-dir=/tmp/chrome-pv-" + Date.now(),
    ],
    env: { ...process.env, DISPLAY: "" },
  })
  const p = await browser.newPage()
  const errs = []
  p.on("pageerror", (e) => errs.push(String(e)))
  try {
    console.log("== 打开对局 ==")
    await p.goto(`${BASE}/play.html?bot=ClawBreak`, { waitUntil: "domcontentloaded", timeout: 120000 })
    await waitFor(p, () => { const c = document.querySelector("#viewP1 canvas"); return !!(c && c.width > 0) }, 90000, "canvas")
    await waitFor(p, () => {
      const c = window.container
      return !!(c && c.table && c.table.cue && c.table.cue.aimInputs && !c.table.cue.aimInputs.isDisabled())
    }, 150000, "aim")
    await sleep(1800)

    console.log("\n[T1] 沉入台面 → 立刻隐藏（不残留集球轨道）")
    const t1 = await p.evaluate(() => {
      const t = window.container.table
      const b = t.balls.find((x) => x.id !== 0)
      const R = b.ballmesh.mesh.geometry.parameters.radius
      const out = []
      for (const z of [-0.02, -0.05, -0.1, -0.2]) {
        b.state = "Falling"
        b.pos.z = z
        t.updateBallMesh(0.016)
        out.push({ z, vis: b.ballmesh.mesh.visible, shadow: b.ballmesh.shadow.visible })
      }
      return { R, out }
    })
    console.log("  R =", t1.R.toFixed(5), JSON.stringify(t1.out))
    check("z=-0.02 隐藏", t1.out[0].vis === false)
    check("z=-0.05 隐藏", t1.out[1].vis === false)
    check("z=-0.10（轨道高度）隐藏", t1.out[2].vis === false)
    check("z=-0.20 隐藏", t1.out[3].vis === false)
    check("接触阴影同步隐藏", t1.out.every((o) => o.shadow === false))

    console.log("\n[T2] 刚过袋口（z≈0 / 略低）仍可见 —— 不提前消失")
    const t2 = await p.evaluate(() => {
      const t = window.container.table
      const b = t.balls.find((x) => x.id !== 0)
      const out = []
      for (const z of [0, -0.008]) {
        b.state = "Falling"
        b.pos.z = z
        t.updateBallMesh(0.016)
        out.push({ z, vis: b.ballmesh.mesh.visible })
      }
      return out
    })
    console.log(" ", JSON.stringify(t2))
    check("z=0 可见", t2[0].vis === true)
    check("z=-0.008（<0.5R）可见", t2[1].vis === true)

    console.log("\n[T3] 复位到台面 → 恢复可见；同场其它球不受影响")
    const t3 = await p.evaluate(() => {
      const t = window.container.table
      const b = t.balls.find((x) => x.id !== 0)
      b.pos.z = 0
      b.state = "Stationary"
      t.updateBallMesh(0.016)
      const others = t.balls.filter((x) => x !== b).map((x) => ({
        id: x.id, z: +(x.pos.z || 0).toFixed(3),
        vis: !!(x.ballmesh && x.ballmesh.mesh.visible),
      }))
      return {
        self: b.ballmesh.mesh.visible,
        lost: others.filter((o) => !o.vis),
      }
    })
    check("复位后恢复可见", t3.self === true)
    check("其它球无一被误隐藏", t3.lost.length === 0, t3.lost.length ? JSON.stringify(t3.lost) : "")

    console.log("\n[T4] 真实物理落袋（走 Pocket.fall → updateFall 全链路）")
    const t4 = await p.evaluate(() => {
      const t = window.container.table
      const STEP = 1 / 512
      // 袋心：PocketGeometry.PX/PY = tableX + 1.6R / tableY + 1.6R，tableX=43R、tableY=21R
      const R = t.balls[0].ballmesh.mesh.geometry.parameters.radius
      const PX = 43 * R + 1.6 * R
      const PY = 21 * R + 1.6 * R
      const centres = [
        [-PX, PY], [PX, -PY], [0, PY], [0, -PY], [PX, PY], [-PX, -PY],
      ]
      const ids = [2, 3, 5, 6, 7, 8]
      const report = []
      for (let i = 0; i < centres.length; i++) {
        const b = t.balls.find((x) => x.id === ids[i])
        if (!b) continue
        b.pos.set(centres[i][0], centres[i][1], 0)
        b.vel.set(0, 0.02, 0)
        b.rvel.set(0, 0, 0)
        let fellAt = -1
        let hiddenAt = -1
        let minZ = 0
        let leak = null
        for (let k = 0; k < 400; k++) {
          try { t.advance(STEP) } catch (e) { break }
          t.updateBallMesh(STEP)
          const z = b.pos.z || 0
          if (z < minZ) minZ = z
          if (fellAt < 0 && b.state === "Falling") fellAt = k
          if (hiddenAt < 0 && b.ballmesh.mesh.visible === false) hiddenAt = k
          // 关键断言：只要球心已沉到台面以下 0.5R，就必须不可见
          if (z < -0.5 * R && b.ballmesh.mesh.visible && !leak) leak = { frame: k, z: +z.toFixed(4) }
        }
        report.push({
          id: ids[i], state: b.state, fellAt, hiddenAt, minZ: +minZ.toFixed(4), leak,
        })
      }
      return report
    })
    t4.forEach((r) => console.log("  ", JSON.stringify(r)))
    const fell = t4.filter((r) => r.fellAt >= 0)
    check("袋心物理落袋生效（至少 4 颗进入 Falling）", fell.length >= 4, `fell=${fell.length}/${t4.length}`)
    check("全部落袋球最终不可见", t4.every((r) => r.hiddenAt >= 0))
    check("无「低于台面仍可见」漏帧", t4.every((r) => !r.leak))

    await p.evaluate(() => {
      try { window.container.view.camera.forceMode("orbitView") } catch (e) {}
      const cam = window.container.view.camera.camera
      cam.position.set(-3.2, 0.6, 2.6)
      cam.lookAt(-0.6, -0.4, 0)
      cam.updateProjectionMatrix?.()
    }).catch(() => {})
    await sleep(600)
    await p.screenshot({ path: "/tmp/pocketvis_after.png" })

    console.log("\n=== 验收" + (fail === 0 && errs.length === 0 ? "通过 ✅" : "失败 ❌") + " ===")
    console.log(`  通过 ${pass} / 失败 ${fail}`)
    console.log("  页面错误:", errs.length ? errs.slice(0, 3) : "无")
    await browser.close()
    process.exit(fail === 0 && errs.length === 0 ? 0 : 1)
  } catch (e) {
    console.error("异常:", e.message, errs.slice(0, 3))
    await browser.close()
    process.exit(2)
  }
})()
