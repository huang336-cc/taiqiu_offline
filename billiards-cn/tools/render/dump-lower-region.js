/** 定位「桌侧下方金色细管」属于哪个 mesh：统计各 mesh 在 y∈[0.6,1.05], z∈[-0.7,-0.15] 的顶点数 */
const puppeteer = require("puppeteer-core")
const BASE = "http://127.0.0.1:8190"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const waitFor = async (p, fn, budget, label) => {
  const t = Date.now()
  while (Date.now() - t < budget) { if (await p.evaluate(fn).catch(() => false)) return true; await sleep(120) }
  throw new Error("timeout " + label)
}
;(async () => {
  const br = await puppeteer.launch({ executablePath: "/usr/bin/chromium", headless: false, protocolTimeout: 300000,
    args: ["--no-sandbox","--hide-scrollbars","--disable-dev-shm-usage","--no-zygote","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--window-size=1000,700","--user-data-dir=/tmp/chrome-lr-"+Date.now()] })
  const p = await br.newPage()
  await p.goto(`${BASE}/menu.html`, { waitUntil: "load", timeout: 60000 })
  await p.evaluate(() => { const k="billiards_cn_settings_v1"; let o={}; try{o=JSON.parse(localStorage.getItem(k)||"{}")}catch(e){}; o.scene="room"; localStorage.setItem(k,JSON.stringify(o)) })
  await p.goto(`${BASE}/play.html?debug=1&practice`, { waitUntil: "load", timeout: 120000 })
  await waitFor(p, () => { const c=globalThis.__bc?.container; return !!(c&&c.view?.scene&&c.view?.sceneEnv?.children?.length>0) }, 90000, "scene")
  await sleep(1500)
  const rows = await p.evaluate(() => {
    const c = globalThis.__bc.container, scene = c.view.scene
    scene.updateMatrixWorld(true)
    const out = []
    scene.traverse((o) => {
      if (!o.isMesh || !o.geometry?.attributes?.position) return
      const pos = o.geometry.attributes.position, m = o.matrixWorld.elements
      let n = 0, min=[9,9,9], max=[-9,-9,-9]
      for (let i = 0; i < pos.count; i++) {
        const x=pos.getX(i), y=pos.getY(i), z=pos.getZ(i)
        const wx=m[0]*x+m[4]*y+m[8]*z+m[12], wy=m[1]*x+m[5]*y+m[9]*z+m[13], wz=m[2]*x+m[6]*y+m[10]*z+m[14]
        if (wy > 0.6 && wy < 1.05 && wz > -0.7 && wz < -0.15 && Math.abs(wx) < 1.75) {
          n++
          if(wx<min[0])min[0]=wx; if(wy<min[1])min[1]=wy; if(wz<min[2])min[2]=wz
          if(wx>max[0])max[0]=wx; if(wy>max[1])max[1]=wy; if(wz>max[2])max[2]=wz
        }
      }
      if (!n) return
      out.push({ name:o.name, mat:Array.isArray(o.material)?o.material.map(x=>x?.name).join("|"):o.material?.name, n, total: pos.count,
        min:min.map(v=>+v.toFixed(3)), max:max.map(v=>+v.toFixed(3)), parent:o.parent?.name, type:o.geometry.type })
    })
    out.sort((a,b)=>b.n-a.n)
    return out
  })
  for (const r of rows) console.log(`${String(r.n).padStart(5)}/${String(r.total).padEnd(6)} ${(r.mat||"?").padEnd(18)} x[${r.min[0]},${r.max[0]}] y[${r.min[1]},${r.max[1]}] z[${r.min[2]},${r.max[2]}] ${r.name} <${r.parent}> ${r.type}`)
  await br.close()
})().catch(e=>{console.error(e);process.exit(1)})
