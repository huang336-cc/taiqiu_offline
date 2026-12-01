/**
 * v1.14.0：极简(min)场景接入验收（真实浏览器）
 * 从菜单切到「极简」场景 → 进入对局 → 确认环境几何已加载、球桌存在、无报错，出图。
 */
const puppeteer = require("puppeteer-core")
const BASE = "http://127.0.0.1:8161"
const CHROME = "/usr/bin/chromium"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const waitFor=async(p,fn,b,l)=>{const t=Date.now();while(Date.now()-t<b){if(await p.evaluate(fn).catch(()=>false))return true;await sleep(100)}throw new Error("timeout "+l)}

;(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: "new", protocolTimeout: 200000,
    args: [
      "--no-sandbox","--hide-scrollbars","--disable-dev-shm-usage","--no-zygote",
      "--ozone-platform=headless","--use-gl=angle","--use-angle=swiftshader",
      "--enable-unsafe-swiftshader","--in-process-gpu","--disable-gpu-sandbox",
      "--window-size=900,760","--user-data-dir=/tmp/chrome-min-"+Date.now(),
    ],
    env: { ...process.env, DISPLAY: "" },
  })
  const p = await browser.newPage()
  const errs=[]; p.on("pageerror",e=>errs.push(String(e)))
  try {
    // 先写 settings.scene = min 再进游戏，确保走该场景
    console.log("== 打开菜单设置 min 场景 ==")
    await p.goto(`${BASE}/menu.html`, { waitUntil:"domcontentloaded", timeout:120000 })
    await sleep(1200)
    const keys = await p.evaluate(() => {
      // 找 settings 存储 key
      const k = Object.keys(localStorage).filter(x=>/billiard|settings|bcr|bsettings/i.test(x))
      return k
    })
    console.log("  localStorage keys:", keys)
    // 直接写入 scene=min（沿用菜单的 store 逻辑：读-改-写）
    const wrote = await p.evaluate(() => {
      // 尝试常见 key
      const cands = Object.keys(localStorage).filter(x=>/settings|billiard|bcr/i.test(x))
      let done=false
      for (const k of cands) {
        try {
          const v = JSON.parse(localStorage.getItem(k))
          if (v && typeof v === "object" && "scene" in v) { v.scene="min"; localStorage.setItem(k, JSON.stringify(v)); done=true }
        } catch(e){}
      }
      return done
    })
    console.log("  wrote scene=min:", wrote)

    console.log("== 进入对局 ==")
    await p.goto(`${BASE}/play.html?bot=ClawBreak`, { waitUntil:"domcontentloaded", timeout:120000 })
    await waitFor(p,()=>{const c=document.querySelector("#viewP1 canvas");return !!(c&&c.width>0)},90000,"canvas")
    await waitFor(p,()=>{const c=window.container;return !!(c&&c.table&&c.table.cue&&c.table.cue.aimInputs&&!c.table.cue.aimInputs.isDisabled())},150000,"aim")
    await sleep(2500) // 等环境 GLB 异步加载

    const info = await p.evaluate(() => {
      const c = window.container
      const sc = c.view.scene
      let envRoot=null, envMeshes=0, hasTable=false, hasBall=false, tableName=null
      sc.traverse((o) => {
        if (o.name && /PoolEnvRoot_min|PoolEnv_min/i.test(o.name)) envRoot = o.name
        if (o.isMesh) {
          let cur=o; let inEnv=false
          while(cur){ if(cur.name && /PoolEnv_min|PoolEnvRoot_min/.test(cur.name)){inEnv=true;break} cur=cur.parent }
          if (inEnv) envMeshes++
          const mats = Array.isArray(o.material) ? o.material : [o.material]
          if (mats.some((m) => /Cn9ft_Albedo/i.test(String(m && m.name || "")))) { hasTable=true; tableName = o.name || "(anon)" }
        }
      })
      const s = (()=>{try{return JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>/settings|billiard|bcr/i.test(k))||""))||{}}catch(e){return {}}})()
      return { scene: c.settings?.scene, envRoot, envMeshes, hasTable, tableName, ballCount: c.table?.balls?.length }
    })
    console.log("  场景信息:", JSON.stringify(info))

    await p.screenshot({ path:"/tmp/minscene.png" })
    const pass = info.envMeshes>0 && info.hasTable && errs.length===0
    console.log("\n=== 验收"+(pass?"通过 ✅":"失败 ❌")+" ===")
    console.log("  环境网格数:", info.envMeshes, " 球桌(Cn9ft_Albedo):", info.hasTable, " 球数:", info.ballCount, " 场景:", info.envRoot)
    console.log("  页面错误:", errs.length?errs.slice(0,3):"无")
    await browser.close(); process.exit(pass?0:1)
  } catch(e){ console.error("异常:",e.message, errs.slice(0,3)); await browser.close(); process.exit(2) }
})()
