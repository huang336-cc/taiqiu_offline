/**
 * v1.14.0：集球盘恢复验收（真实浏览器）
 * 旧 filter 规则「材质名含 mscorecard 就整块剔除」误删了球桌模型自带的集球盘
 * （集球器节点 prim0，681顶点，有实体厚度），导致球滚到轨道末端无处承接「卡通道」。
 * 本脚本加载写实桌，检查集球盘几何是否已保留，并出图对比。
 */
const puppeteer = require("puppeteer-core")
const BASE = "http://127.0.0.1:8161"
const CHROME = "/usr/bin/chromium"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

;(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: "new", protocolTimeout: 180000,
    args: [
      "--no-sandbox","--hide-scrollbars","--disable-dev-shm-usage","--no-zygote",
      "--ozone-platform=headless","--use-gl=angle","--use-angle=swiftshader",
      "--enable-unsafe-swiftshader","--in-process-gpu","--disable-gpu-sandbox",
      "--window-size=900,700","--user-data-dir=/tmp/chrome-tray-"+Date.now(),
    ],
    env: { ...process.env, DISPLAY: "" },
  })
  const p = await browser.newPage()
  const errs=[]; p.on("pageerror",e=>errs.push(String(e)))
  try {
    console.log("== 打开对局 ==")
    await p.goto(`${BASE}/play.html?bot=ClawBreak`, { waitUntil:"domcontentloaded", timeout:120000 })
    const waitFor=async(fn,b,l)=>{const t=Date.now();while(Date.now()-t<b){if(await p.evaluate(fn).catch(()=>false))return true;await sleep(100)}throw new Error("timeout "+l)}
    await waitFor(()=>{const c=document.querySelector("#viewP1 canvas");return !!(c&&c.width>0)},90000,"canvas")
    await waitFor(()=>{const c=window.container;return !!(c&&c.table&&c.table.cue&&c.table.cue.aimInputs&&!c.table.cue.aimInputs.isDisabled())},150000,"aim")
    await sleep(1500)

    // 检查球桌 group 里的集球盘（合并后按材质名，mscorecard 的实心几何）
    const info = await p.evaluate(() => {
      const c = window.container
      const scene = c.view.scene
      let found = []
      scene.traverse((o) => {
        if (!o.isMesh) return
        const mats = Array.isArray(o.material) ? o.material : [o.material]
        for (const m of mats) {
          if (m && /mscorecard/i.test(String(m.name||""))) {
            const vc = o.geometry?.attributes?.position?.count ?? 0
            found.push({ name:o.name, mat:m.name, verts:vc })
          }
        }
      })
      return { meshes: found, hasTray: found.some(f=>f.verts>50) }
    })
    console.log("集球盘相关 mesh:", JSON.stringify(info))

    // 切到低角度看球桌端部集球盘
    await p.evaluate(() => {
      const c = window.container
      try { c.view.camera.forceMode("orbitView") } catch(e){}
      // 拉远并降低视角看端部
      const cam = c.view.camera.camera
      cam.position.set(-3.2, 0.6, 2.6)
      cam.lookAt(-0.6, -0.4, 0)
      cam.updateProjectionMatrix?.()
    }).catch(()=>{})
    await sleep(800)
    await p.screenshot({ path: "/tmp/balltray_fixed.png" })

    const pass = info.hasTray && errs.length===0
    console.log("\n=== 验收"+(pass?"通过 ✅":"失败 ❌")+" ===")
    console.log("  集球盘(实心>50顶点)存在:", info.hasTray)
    console.log("  页面错误:", errs.length?errs.slice(0,3):"无")
    await browser.close()
    process.exit(pass?0:1)
  } catch(e){
    console.error("异常:",e.message, errs.slice(0,3))
    await browser.close(); process.exit(2)
  }
})()
