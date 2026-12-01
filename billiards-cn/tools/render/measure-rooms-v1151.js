/* v1.15.1 实测：5 个封闭室内场景的真实包围盒 + 相机安全盒关系。
 * 用 headless:false + xvfb + swiftshader 保证 WebGL 可用。
 */
const puppeteer = require("puppeteer-core")

const BASE = process.env.BASE || "http://127.0.0.1:8190"
const KEY = "billiards_cn_settings_v1"
const SCENES = ["room", "tea", "cell", "seed", "min"]

;(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/chromium",
    headless: false,
    args: [
      "--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--window-size=1280,900", "--user-data-dir=/tmp/chrome-meas1151-" + Date.now(),
    ],
  })

  for (const scene of SCENES) {
    const page = await browser.newPage()
    await page.setViewport({ width: 1280, height: 900 })
    const errs = []
    page.on("pageerror", (e) => errs.push(String(e.message).slice(0, 120)))
    // 先在同源 menu 页写 localStorage，再进 play
    await page.goto(BASE + "/menu.html", { waitUntil: "load", timeout: 60000 })
    await page.evaluate((k, s) => {
      let o = {}
      try { o = JSON.parse(localStorage.getItem(k) || "{}") } catch (e) {}
      o.scene = s
      localStorage.setItem(k, JSON.stringify(o))
    }, KEY, scene)
    await page.goto(BASE + "/play.html?debug=1&practice", { waitUntil: "load", timeout: 120000 })
    // 等 sceneEnv 挂载且有子对象
    try {
      await page.waitForFunction(() => {
        const e = globalThis.__bc?.container?.view?.sceneEnv
        return !!(e && e.children && e.children.length > 0)
      }, { timeout: 60000 })
    } catch (e) { console.log(scene, "TIMEOUT sceneEnv", errs); await page.close(); continue }
    await new Promise((r) => setTimeout(r, 1500))

    const data = await page.evaluate(() => {
      const view = globalThis.__bc.container.view
      const env = view.sceneEnv
      // 找 THREE 构造器
      let Box3 = null, Vector3 = null
      env.traverse((o) => {
        if (!Box3 && o.geometry) { try { o.geometry.computeBoundingBox() } catch (e) {} }
      })
      // 手动取一个 mesh 的 boundingBox 构造器拿构造器引用不可行，改为顶点遍历
      const box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }
      const ceilBox = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }
      const merge = (target, x, y, z) => {
        target.min[0] = Math.min(target.min[0], x); target.min[1] = Math.min(target.min[1], y); target.min[2] = Math.min(target.min[2], z)
        target.max[0] = Math.max(target.max[0], x); target.max[1] = Math.max(target.max[1], y); target.max[2] = Math.max(target.max[2], z)
      }
      env.updateMatrixWorld(true)
      env.traverse((o) => {
        if (!o.isMesh || !o.geometry || !o.geometry.attributes.position) return
        const pos = o.geometry.attributes.position
        const e = o.matrixWorld.elements
        const inCeil = !!o.parent && o.parent.name === "CeilingGroup"
        const target = inCeil ? ceilBox : box
        // 采样顶点（步长控制速度）
        const step = Math.max(1, Math.floor(pos.count / 4000))
        for (let i = 0; i < pos.count; i += step) {
          const vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i)
          const x = e[0]*vx + e[4]*vy + e[8]*vz + e[12]
          const y = e[1]*vx + e[5]*vy + e[9]*vz + e[13]
          const z = e[2]*vx + e[6]*vy + e[10]*vz + e[14]
          merge(target, x, y, z)
        }
      })
      // 合并整体（含顶棚）
      const all = {
        min: [Math.min(box.min[0],ceilBox.min[0]),Math.min(box.min[1],ceilBox.min[1]),Math.min(box.min[2],ceilBox.min[2])],
        max: [Math.max(box.max[0],ceilBox.max[0]),Math.max(box.max[1],ceilBox.max[1]),Math.max(box.max[2],ceilBox.max[2])],
      }
      const cam = view.camera
      return {
        envName: env.name,
        body: box, ceiling: ceilBox, all,
        cam: {
          farCam: JSON.parse(JSON.stringify(cam.farCam)),
          freeCam: JSON.parse(JSON.stringify(cam.freeCam)),
          ceilingZ: cam.ceilingZ,
          farRoomMin: cam.constructor.FAR_ROOM_MIN ? cam.constructor.FAR_ROOM_MIN.toArray() : null,
          farRoomMax: cam.constructor.FAR_ROOM_MAX ? cam.constructor.FAR_ROOM_MAX.toArray() : null,
          farDistMax: cam.constructor.FAR_DIST_MAX,
          camPos: cam.camera.position.toArray(),
          fov: cam.camera.fov,
        },
      }
    })
    const f = (a) => a.map((v) => Number.isFinite(v) ? v.toFixed(2) : String(v)).join(", ")
    console.log(`\n=== ${scene} (${data.envName}) ===`)
    console.log(`  主体  x[${f(data.body.min.slice(0,1))}..${f(data.body.max.slice(0,1))}] y[${data.body.min[1].toFixed(2)}..${data.body.max[1].toFixed(2)}] z[${data.body.min[2].toFixed(2)}..${data.body.max[2].toFixed(2)}]`)
    console.log(`  顶棚  y[${data.ceiling.min[1].toFixed(2)}..${data.ceiling.max[1].toFixed(2)}] z[${data.ceiling.min[2].toFixed(2)}..${data.ceiling.max[2].toFixed(2)}]`)
    console.log(`  整体  x[${data.all.min[0].toFixed(2)}..${data.all.max[0].toFixed(2)}] y[${data.all.min[1].toFixed(2)}..${data.all.max[1].toFixed(2)}] z[${data.all.min[2].toFixed(2)}..${data.all.max[2].toFixed(2)}]`)
    console.log(`  安全盒 MIN ${data.cam.farRoomMin} MAX ${data.cam.farRoomMax} distMax ${Number(data.cam.farDistMax).toFixed(2)} ceilingZ ${data.cam.ceilingZ}`)
    console.log(`  机位  pos[${data.cam.camPos.map(x=>x.toFixed(2)).join(',')}] fov ${data.cam.fov.toFixed(1)}`)
    if (errs.length) console.log(`  ERR ${errs.join(' | ')}`)
    await page.close()
  }
  await browser.close()
})().catch((e) => { console.error("FATAL", e.message.slice(0, 300)); process.exit(2) })
