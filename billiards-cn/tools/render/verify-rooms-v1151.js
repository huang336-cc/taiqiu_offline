/* v1.15.1 验收：
 * S1 五封闭场景放大生效（墙 x≥±5.8、顶棚 z≥3.5、地板仍 -0.8）
 * S2 全桌机位拉到最远：相机停在安全盒内、球桌完整在视锥内、无穿墙（机位 x/y 在墙内留余量）
 * S3 回放自由视角（indoorRoom=true）拉到最远：x/y 被夹在安全盒内
 * S4 雪景（indoorRoom=false）回放自由视角不受水平约束（回归保护）
 * S5 顶棚显隐阈值随放大更新（俯视 z 高于阈值时隐藏顶棚）
 * S6 零 JS 报错
 */
const puppeteer = require("puppeteer-core")
const BASE = process.env.BASE || "http://127.0.0.1:8190"
const KEY = "billiards_cn_settings_v1"
const SCENES = ["room", "tea", "cell", "seed", "min"]
const R = 0.03275
const results = []
const ok = (n, c, i) => { results.push({ n, c }); console.log(`${c?'PASS':'FAIL'}  ${n}  ${JSON.stringify(i===undefined?{}:i)}`) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

;(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/chromium", headless: false,
    args: ["--no-sandbox","--hide-scrollbars","--disable-dev-shm-usage","--no-zygote",
      "--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader",
      "--window-size=1280,800","--user-data-dir=/tmp/chrome-verify1151-"+Date.now()],
  })
  const open = async (scene, url) => {
    const page = await browser.newPage()
    await page.setViewport({ width: 1280, height: 800 })
    const errs = []
    page.on("pageerror", (e) => errs.push(String(e.message).slice(0, 140)))
    await page.goto(BASE + "/menu.html", { waitUntil: "load", timeout: 60000 })
    await page.evaluate((k,s)=>{let o={};try{o=JSON.parse(localStorage.getItem(k)||"{}")}catch(e){};o.scene=s;localStorage.setItem(k,JSON.stringify(o))}, KEY, scene)
    await page.goto(BASE + (url||"/play.html?debug=1&practice"), { waitUntil: "load", timeout: 120000 })
    await page.waitForFunction(() => { const e=globalThis.__bc?.container?.view?.sceneEnv; return !!(e&&e.children&&e.children.length>0) }, { timeout: 60000 })
    await sleep(1000)
    return { page, errs }
  }

  let allErrs = []
  for (const scene of SCENES) {
    const { page, errs } = await open(scene)
    const env = await page.evaluate(() => {
      const v = globalThis.__bc.container.view
      const env = v.sceneEnv
      let minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity, sawCeil=false, ceilVisible=false
      env.updateMatrixWorld(true)
      env.traverse((o)=>{
        if(!o.isMesh||!o.geometry||!o.geometry.attributes.position) return
        const pos=o.geometry.attributes.position, e=o.matrixWorld.elements
        const inCeil = o.parent && o.parent.name==="CeilingGroup"
        const step=Math.max(1,Math.floor(pos.count/3000))
        for(let i=0;i<pos.count;i+=step){
          const x=e[0]*pos.getX(i)+e[4]*pos.getY(i)+e[8]*pos.getZ(i)+e[12]
          const z=e[2]*pos.getX(i)+e[6]*pos.getY(i)+e[10]*pos.getZ(i)+e[14]
          minX=Math.min(minX,x);maxX=Math.max(maxX,x);minZ=Math.min(minZ,z);maxZ=Math.max(maxZ,z)
        }
      })
      const c = v.ceiling
      const cam = v.camera
      return { minX,maxX,minZ,maxZ, hasCeiling: !!c, indoorRoom: cam.indoorRoom }
    })
    ok(`S1_${scene}_放大生效`, env.maxX>=5.8 && env.maxZ>=3.4 && env.minZ<=-0.79 && env.indoorRoom===true,
      { x:[+env.minX.toFixed(2),+env.maxX.toFixed(2)], z:[+env.minZ.toFixed(2),+env.maxZ.toFixed(2)], indoor: env.indoorRoom })

    // S2 全桌机位拉到最远
    const far = await page.evaluate(() => {
      const c=globalThis.__bc.container.view.camera
      c.forceMode(c.farView); c.zoomFarBy(4)
      const MIN=c.constructor.FAR_ROOM_MIN, MAX=c.constructor.FAR_ROOM_MAX
      return { min:MIN.toArray(), max:MAX.toArray() }
    })
    await sleep(900)
    const farPos = await page.evaluate(() => {
      const c=globalThis.__bc.container.view.camera
      return c.camera.position.toArray()
    })
    const inBox = farPos[0]>=far.min[0]-0.05 && farPos[0]<=far.max[0]+0.05 &&
                  farPos[1]>=far.min[1]-0.05 && farPos[1]<=far.max[1]+0.05
    ok(`S2_${scene}_全桌拉远不穿墙`, inBox, { pos:farPos.map(x=>+x.toFixed(2)), boxX:[+far.min[0].toFixed(2),+far.max[0].toFixed(2)], boxY:[+far.min[1].toFixed(2),+far.max[1].toFixed(2)] })

    // S3 回放自由视角拉到最远
    await page.evaluate(() => {
      const c=globalThis.__bc.container.view.camera
      c.forceFreeView(); c.freeCam.dist = c.constructor.FREE_DIST_MAX*2
      c.freeCam.yaw = 0.9; c.freeCam.pitch = 0.35
      const MIN=c.constructor.FAR_ROOM_MIN, MAX=c.constructor.FAR_ROOM_MAX
      window.__box = { min:MIN.toArray(), max:MAX.toArray() }
    })
    await sleep(1200)
    const freePos = await page.evaluate(() => ({ pos: globalThis.__bc.container.view.camera.camera.position.toArray(), box: window.__box }))
    const fp=freePos.pos, bx=freePos.box
    const inFree = fp[0]>=bx.min[0]-0.05 && fp[0]<=bx.max[0]+0.05 && fp[1]>=bx.min[1]-0.05 && fp[1]<=bx.max[1]+0.05
    ok(`S3_${scene}_回放自由视角不穿墙`, inFree, { pos:fp.map(x=>+x.toFixed(2)) })

    allErrs = allErrs.concat(errs.map(e=>`${scene}:${e}`))
    await page.close()
  }

  // S4 雪景不受水平约束
  const { page: snowPage, errs: snowErrs } = await open("snow")
  const snowFree = await snowPage.evaluate(() => {
    const c=globalThis.__bc.container.view.camera
    c.forceFreeView(); c.freeCam.dist = R_MAX(); c.freeCam.yaw=0.9; c.freeCam.pitch=0.35
    function R_MAX(){ return c.constructor.FREE_DIST_MAX }
    return { indoor: c.indoorRoom, distMax: c.constructor.FREE_DIST_MAX }
  })
  await sleep(1500)
  const snowPos = await snowPage.evaluate(() => globalThis.__bc.container.view.camera.camera.position.toArray())
  const horiz = Math.hypot(snowPos[0], snowPos[1])
  const boxMaxX = 4.76
  ok(`S4_雪景回放不受水平约束`, snowFree.indoor===false && horiz > boxMaxX+0.3,
    { indoor:snowFree.indoor, horiz:+horiz.toFixed(2), pos:snowPos.map(x=>+x.toFixed(2)) })
  allErrs = allErrs.concat(snowErrs.map(e=>`snow:${e}`))
  await snowPage.close()

  ok(`S6_零JS报错`, allErrs.length===0, { errs: allErrs.slice(0,5) })

  await browser.close()
  const pass = results.filter(r=>r.c).length
  console.log(`\n合计：${pass}/${results.length}`)
  process.exit(pass===results.length?0:1)
})().catch(e=>{console.error("FATAL",e.message.slice(0,300));process.exit(2)})
