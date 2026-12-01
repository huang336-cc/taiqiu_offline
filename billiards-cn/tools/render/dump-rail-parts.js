/** 把 材质.002 按几何连通性拆成独立零件，输出每个零件的包围盒与顶点数，判断轨道由几段组成 */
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
    args: ["--no-sandbox","--hide-scrollbars","--disable-dev-shm-usage","--no-zygote","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--window-size=1000,700","--user-data-dir=/tmp/chrome-parts-"+Date.now()] })
  const p = await br.newPage()
  await p.goto(`${BASE}/menu.html`, { waitUntil: "load", timeout: 60000 })
  await p.evaluate(() => { const k="billiards_cn_settings_v1"; let o={}; try{o=JSON.parse(localStorage.getItem(k)||"{}")}catch(e){}; o.scene="room"; localStorage.setItem(k,JSON.stringify(o)) })
  await p.goto(`${BASE}/play.html?debug=1&practice`, { waitUntil: "load", timeout: 120000 })
  await waitFor(p, () => { const c=globalThis.__bc?.container; return !!(c&&c.view?.scene&&c.view?.sceneEnv?.children?.length>0) }, 90000, "scene")
  await sleep(1500)
  const parts = await p.evaluate(() => {
    const c = globalThis.__bc.container, scene = c.view.scene
    scene.updateMatrixWorld(true)
    let target = null
    scene.traverse((o) => { if (o.isMesh && o.material?.name === "材质.002") target = o })
    const g = target.geometry, pos = g.attributes.position, idx = g.index
    const m = target.matrixWorld.elements
    const V = []
    for (let i = 0; i < pos.count; i++) {
      const x=pos.getX(i), y=pos.getY(i), z=pos.getZ(i)
      V.push([m[0]*x+m[4]*y+m[8]*z+m[12], m[1]*x+m[5]*y+m[9]*z+m[13], m[2]*x+m[6]*y+m[10]*z+m[14]])
    }
    const tri = []
    if (idx) for (let i = 0; i < idx.count; i += 3) tri.push([idx.getX(i), idx.getX(i+1), idx.getX(i+2)])
    else for (let i = 0; i < V.length; i += 3) tri.push([i, i+1, i+2])

    // 顶点按位置合并（量化到 0.1mm），再做并查集
    const key = (v) => `${Math.round(v[0]*1e4)},${Math.round(v[1]*1e4)},${Math.round(v[2]*1e4)}`
    const mapK = new Map(), rep = []
    for (let i = 0; i < V.length; i++) {
      const k = key(V[i])
      if (!mapK.has(k)) mapK.set(k, mapK.size)
      rep[i] = mapK.get(k)
    }
    const n = mapK.size
    const par = Array.from({ length: n }, (_, i) => i)
    const find = (a) => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a] } return a }
    const uni = (a, b) => { a = find(a); b = find(b); if (a !== b) par[a] = b }
    for (const t of tri) { uni(rep[t[0]], rep[t[1]]); uni(rep[t[1]], rep[t[2]]) }

    const groups = new Map()
    for (let i = 0; i < V.length; i++) {
      const r = find(rep[i])
      if (!groups.has(r)) groups.set(r, [])
      groups.get(r).push(V[i])
    }
    const out = []
    for (const [, vs] of groups) {
      if (vs.length < 12) continue
      let min=[9,9,9], max=[-9,-9,-9]
      for (const v of vs) for (let i=0;i<3;i++){ if(v[i]<min[i])min[i]=v[i]; if(v[i]>max[i])max[i]=v[i] }
      out.push({ n: vs.length, min: min.map(v=>+v.toFixed(3)), max: max.map(v=>+v.toFixed(3)) })
    }
    out.sort((a,b)=>b.n-a.n)
    return { nVerts: n, nTris: tri.length, nParts: out.length, parts: out.slice(0, 40) }
  })
  console.log(`唯一顶点 ${parts.nVerts} 三角 ${parts.nTris} 零件 ${parts.nParts}`)
  for (const q of parts.parts) console.log(`n=${String(q.n).padStart(5)} x[${q.min[0]},${q.max[0]}] y[${q.min[1]},${q.max[1]}] z[${q.min[2]},${q.max[2]}]`)
  await br.close()
})().catch(e=>{console.error(e);process.exit(1)})
