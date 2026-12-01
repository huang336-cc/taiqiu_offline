/**
 * v1.13.0：对局结束卡死修复验收（真实浏览器）
 * 复现用户场景：整局录像数据很大时，游戏结束（End.onFirst）不应卡死。
 * 方法：
 *  1) 打开真实对局，确认录像器工作；
 *  2) 注入「放大到整局规模」的 recordedShots 到 frameRecorder（模拟玩家打4分钟/大量进球）；
 *  3) 触发 End controller（真实结束路径），测量 onFirst 耗时；
 *  4) 断言：耗时 < 3s（旧版 crush 对2MB要200s+），且 replayData 是裸JSON可被解析、含 recordedShots。
 */
const puppeteer = require("puppeteer-core")
const BASE = "http://127.0.0.1:8160"
const CHROME = "/usr/bin/chromium"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function waitFor(p, fn, budget, label) {
  const t = Date.now()
  while (Date.now() - t < budget) {
    if (await p.evaluate(fn).catch(() => false)) return true
    await sleep(80)
  }
  throw new Error("timeout: " + label)
}

;(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: "new", protocolTimeout: 240000,
    args: [
      "--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--ozone-platform=headless", "--use-gl=angle", "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader", "--in-process-gpu", "--disable-gpu-sandbox",
      "--window-size=393,851", "--user-data-dir=/tmp/chrome-end-" + Date.now(),
    ],
    env: { ...process.env, DISPLAY: "" },
  })
  const p = await browser.newPage()
  const errs = []
  p.on("pageerror", (e) => errs.push(String(e)))
  try {
    console.log("== 打开真实对局 ==")
    await p.goto(`${BASE}/play.html?bot=ClawBreak`, { waitUntil: "domcontentloaded", timeout: 120000 })
    await waitFor(p, () => {
      const c = document.querySelector("#viewP1 canvas")
      return !!(c && c.width > 0)
    }, 90000, "canvas")
    await waitFor(p, () => {
      const c = window.container
      return !!(c && c.table && c.table.cue && c.table.cue.aimInputs && !c.table.cue.aimInputs.isDisabled())
    }, 150000, "aim ready")
    console.log("  录像器存在:", await p.evaluate(() => !!window.container.frameRecorder))

    // 打一杆产生真实录像样本
    console.log("== 打 1 杆产生真实录像 ==")
    const ready = await waitFor(p, () => {
      const c = window.container, ctrl = c && c.controller
      if (ctrl && ctrl.name === "PlaceBall") { document.getElementById("cueHit")?.click(); return false }
      return !!(ctrl && typeof ctrl.playShot === "function")
    }, 45000, "aim").catch(() => false)
    if (ready) {
      await p.evaluate(() => {
        const c = window.container
        c.table.cue.setAimAngle(0.3, c.table)
        c.table.cue.setPower(0.8)
        c.controller = c.controller.playShot()
      })
      await waitFor(p, () => window.container.controller?.name !== "PlayShot", 60000, "shot settle").catch(() => {})
    }
    const realCount = await p.evaluate(() => window.container.frameRecorder?.count ?? 0)
    console.log("  真实录杆数:", realCount)

    // 注入放大到整局规模的录像（模拟4分钟对局，约2MB base64）
    console.log("== 注入整局规模录像(模拟4分钟对局) ==")
    const injected = await p.evaluate(() => {
      const c = window.container
      const fr = c.frameRecorder
      // 取真实样本；若无则造一份最小合法样本
      let base = fr.snapshot()
      if (!base.length) {
        base = [{ frameCount: 60, ballCount: 16, frameMs: 16,
          posB64: btoa(new Array(60*16*3).fill(0).map((_,i)=>i%256).join('').slice(0,1000)),
          stateB64: btoa(new Array(60*16).fill(0).map((_,i)=>i%256).join('').slice(0,300)),
          durationMs: 1000, pots: [] }]
      }
      // 放大：让单杆 posB64 达到 ~100KB，复制成 20 杆 → 约 2MB
      const one = base[0]
      const bigStr = one.posB64.repeat(Math.max(1, Math.ceil(100000 / Math.max(1, one.posB64.length))))
      const bigShot = { ...one, posB64: bigStr }
      const shots = new Array(20).fill(0).map(() => bigShot)
      // 直接覆盖内部 shots 数组
      fr.shots = shots
      const game = c.recorder.wholeGame()
      const json = JSON.stringify(game)
      return { shotCount: shots.length, jsonMB: +(json.length/1024/1024).toFixed(2) }
    })
    console.log("  注入后:", injected)

    // 触发对局结束（真实 End.onFirst 路径）——测量耗时
    console.log("== 触发对局结束，测量 End.onFirst 耗时 ==")
    const endResult = await p.evaluate(async () => {
      const c = window.container
      // 找 End 构造器：从模块拿不到，用 rules.handleGameEnd 返回的 controller 即为 End
      const endCtrl = c.rules.handleGameEnd(true)
      c.controller = endCtrl
      const t0 = performance.now()
      endCtrl.onFirst()
      const cost = performance.now() - t0
      const rd = endCtrl.result && endCtrl.result.replayData
      let parseOk = false, hasFrames = false, isBareJson = false
      if (typeof rd === "string") {
        isBareJson = rd.trimStart().startsWith("{")
        try { const o = JSON.parse(rd); parseOk = true; hasFrames = !!(o.recordedShots && o.recordedShots.length) } catch (e) {}
      }
      return {
        costMs: Math.round(cost),
        controllerName: endCtrl.name,
        replayDataKB: typeof rd === "string" ? Math.round(rd.length/1024) : 0,
        isBareJson, parseOk, hasFrames,
      }
    })
    console.log("  结束处理结果:", JSON.stringify(endResult))

    const pass = endResult.costMs < 3000 && endResult.parseOk && endResult.hasFrames && endResult.isBareJson && errs.length === 0
    console.log("\n=== 验收" + (pass ? "通过 ✅" : "失败 ❌") + " ===")
    console.log("  End.onFirst 耗时:", endResult.costMs + "ms  (旧版 crush 对2MB需 200000ms+)")
    console.log("  replayData 裸JSON:", endResult.isBareJson, " 可解析:", endResult.parseOk, " 含录像帧:", endResult.hasFrames)
    console.log("  页面错误:", errs.length ? errs.slice(0,3) : "无")
    await p.screenshot({ path: "/tmp/endgame-freeze-fixed.png" })
    await browser.close()
    process.exit(pass ? 0 : 1)
  } catch (e) {
    console.error("验收异常:", e.message)
    console.error("页面错误:", errs.slice(0,5))
    await browser.close()
    process.exit(2)
  }
})()
