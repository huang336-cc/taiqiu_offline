/**
 * v1.14.3 轨迹示意出图：隐藏球桌实体（桌面/木框/桌腿），只留
 * 「金色框架 + 斜轨道 + 端部集球盘 + 轨迹球」，从侧面直接看倾斜关系。
 */
const puppeteer = require("puppeteer-core")
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const BASE = "http://127.0.0.1:8161"

;(async () => {
  const b = await puppeteer.launch({
    executablePath: "/usr/bin/chromium",
    headless: "new",
    protocolTimeout: 200000,
    args: [
      "--no-sandbox", "--disable-dev-shm-usage", "--no-zygote",
      "--ozone-platform=headless", "--use-gl=angle", "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader", "--in-process-gpu",
      "--window-size=1200,760", "--user-data-dir=/tmp/chrome-shot3b-" + Date.now(),
    ],
    env: { ...process.env, DISPLAY: "" },
  })
  const p = await b.newPage()
  await p.goto(`${BASE}/play.html?bot=ClawBreak`, { waitUntil: "domcontentloaded", timeout: 120000 })
  const w = async (fn, t) => {
    const s = Date.now()
    while (Date.now() - s < t) {
      if (await p.evaluate(fn).catch(() => 0)) return 1
      await sleep(200)
    }
    return 0
  }
  await w(() => { const c = document.querySelector("#viewP1 canvas"); return !!(c && c.width > 0) }, 90000)
  await w(() => {
    const c = window.container
    return !!(c && c.table && c.table.balls && c.table.balls.length > 3 && c.ballReturn)
  }, 150000)
  await sleep(2500)

  const info = await p.evaluate(() => {
    const c = window.container
    const t = c.table
    const sc = c.view.scene
    const R = t.balls[0].ballmesh.mesh.geometry.parameters.radius
    const PX = 43 * R + 1.6 * R
    const PY = 21 * R + 1.6 * R
    const ball = t.balls.find((v) => v.id === 2)
    c.ballReturn.update(1 / 60, [], true)
    const g = sc.getObjectByName("BallReturn")
    ball.pos.set(PX, PY, 0)
    ball.vel.set(0, 0.02, 0)
    for (let k = 0; k < 400; k++) { try { t.advance(1 / 512) } catch (e) { break } }
    t.updateBallMesh(1 / 512)
    if (ball.state !== "InPocket") return { err: "not in pocket " + ball.state }

    const dots = []
    for (let i = 0; i < 900; i++) {
      c.ballReturn.update(1 / 60, [ball], false)
      let f = null
      g.traverse((o) => { if (o.isMesh && o.visible && !f) f = [+o.position.x, +o.position.y, +o.position.z] })
      if (f && (dots.length === 0 || Math.hypot(f[0] - dots[dots.length - 1][0], f[1] - dots[dots.length - 1][1], f[2] - dots[dots.length - 1][2]) > 1e-4)) dots.push(f)
    }

    const src = t.balls[0].ballmesh.mesh
    const grp = src.clone()
    grp.name = "TraceDots"
    grp.position.set(0, 0, 0)
    grp.children.length = 0
    let n = 0
    for (let i = 0; i < dots.length; i += 3) {
      const m = src.clone()
      m.visible = true
      m.position.set(dots[i][0], dots[i][1], dots[i][2])
      m.scale.setScalar(1.0)
      grp.add(m); n++
    }
    sc.add(grp)

    // 只留金属结构（材质.002 = 金色框架+斜轨道；mscorecard = 集球盘；
    // 材质.005 = 收集网），以及代理球与轨迹点
    const keepRe = /材质\.002|mscorecard|材质\.005/
    let hidden = 0
    sc.traverse((o) => {
      if (!o.isMesh) return
      // TraceDots 自身是克隆出来的 Mesh（位置原点），它的 visible=false 会连带
      // 把所有子标记球一起灭掉 —— 必须显式放行。
      if (o.name === "TraceDots" || o.name === "BallReturn") return
      if (o.parent && (o.parent.name === "BallReturn" || o.parent.name === "TraceDots")) return
      const mats = Array.isArray(o.material) ? o.material : [o.material]
      const keep = mats.some((m) => keepRe.test(String((m && m.name) || "")))
      if (!keep) { o.visible = false; hidden++ }
    })
    // 环境背景也淡掉，避免地面抢镜
    sc.traverse((o) => {
      if (o.isMesh && /SnowTerrain|Ground|floor/i.test(o.name || "")) o.visible = false
    })
    // 深色底更衬白色轨迹球
    const bg = sc.background
    if (bg && bg.isColor) bg.setRGB(0.055, 0.07, 0.085)
    return { n, hidden, R }
  })
  console.log("轨迹点:", info.n, " 隐藏网格:", info.hidden, " 错误:", info.err || "无")

  const shoot = async (pos, look, fov, out, up) => {
    await p.evaluate((a) => {
      const cam = window.container.view.camera
      cam.mode = () => {
        cam.camera.fov = a.fov
        cam.camera.updateProjectionMatrix()
        cam.camera.up.set(a.up[0], a.up[1], a.up[2])
        cam.camera.position.set(a.pos[0], a.pos[1], a.pos[2])
        cam.camera.lookAt(a.look[0], a.look[1], a.look[2])
      }
    }, { pos, look, fov, up: up || [0, 0, 1] })
    await sleep(900)
    await p.screenshot({ path: out })
    console.log("出图", out)
  }

  // 1) 从桌心一侧（−y）穿过空腔看 +y 侧轨道内侧 —— 球在通道里也能看见
  await shoot([-0.10, -2.35, -0.42], [-0.75, 0.55, -0.36], 36, "/tmp/v1143_side.png", [0, 0, 1])
  // 2) 更近的 3/4 角，看斜杆走向与端部弯头
  await shoot([0.55, -1.45, -0.50], [-1.05, 0.50, -0.38], 44, "/tmp/v1143_obl.png", [0, 0, 1])
  // 3) 端部特写：弯头 + 集球盘
  await shoot([-0.55, -1.55, -0.72], [-1.42, 0.15, -0.44], 40, "/tmp/v1143_end.png", [0, 0, 1])

  await b.close()
  process.exit(0)
})()
