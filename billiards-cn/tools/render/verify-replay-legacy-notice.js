/**
 * v1.12.0 验收：老格式回放必须有「诚实提示」，新格式不得有。
 *
 * 做法：
 *  1) 真实浏览器打几杆，导出整局回放数据（含 recordedShots）；
 *  2) 加载「原样」数据 → 新格式回放 → 不应出现 #replayLegacyNotice；
 *  3) 复制一份，删掉 recordedShots 及 SCORE 里的球色快照 → 模拟 v1.11.0 之前
 *     的老回放 → 加载 → 应出现 #replayLegacyNotice，且文字说明原因；
 *  4) 断言 timeline 构建正常（usedRecording 标志经 UI 提示体现）。
 */
const puppeteer = require("puppeteer-core")
const BASE = "http://127.0.0.1:8160"
const CHROME = "/usr/bin/chromium"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function waitFor(p, fn, b, l) {
  const t = Date.now()
  while (Date.now() - t < b) {
    if (await p.evaluate(fn).catch(() => false)) return true
    await sleep(80)
  }
  throw new Error("timeout " + l)
}
let fail = 0
function check(name, cond, detail) {
  console.log(`${cond ? "  ✅" : "  ❌"} ${name}${detail ? "  " + detail : ""}`)
  if (!cond) fail++
}
async function loadReplay(p, compressed, tag) {
  const id = tag + "_" + Date.now() + "_" + Math.floor(Math.random() * 1e6)
  await p.evaluate((id, compressed) => {
    sessionStorage.setItem("bcr:" + id, compressed)
    location.href = "play.html?replayId=" + encodeURIComponent(id) + "&ruletype=nineball"
  }, id, compressed)
  await waitFor(p, () => !!document.querySelector("#viewP1 canvas")?.width, 90000, tag + " canvas")
  await waitFor(p, () => window.container?.controller?.name === "Replay", 60000, tag + " replay ctrl")
  await sleep(600)
}
;(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: "new", protocolTimeout: 180000,
    args: [
      "--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--ozone-platform=headless", "--use-gl=angle", "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader", "--in-process-gpu", "--disable-gpu-sandbox",
      "--window-size=393,851", "--user-data-dir=/tmp/chrome-legacynotice-" + Date.now(),
    ],
    env: { ...process.env, DISPLAY: "" },
  })
  const p = await browser.newPage()
  const errs = []
  p.on("pageerror", (e) => errs.push(String(e)))
  try {
    console.log("== 造局：真实打 2 杆 ==")
    await p.goto(`${BASE}/play.html?bot=ClawBreak`, { waitUntil: "domcontentloaded", timeout: 120000 })
    await waitFor(p, () => {
      const c = document.querySelector("#viewP1 canvas"); const l = document.getElementById("view3dLoading")
      return !!(c && c.width > 0) && (!l || getComputedStyle(l).display === "none")
    }, 90000, "canvas")
    await waitFor(p, () => {
      const c = window.container
      return !!(c && c.table && c.table.cue && c.table.cue.aimInputs && !c.table.cue.aimInputs.isDisabled())
    }, 150000, "aim ready")
    for (let k = 0; k < 2; k++) {
      const ready = await waitFor(p, () => {
        const c = window.container, ctrl = c && c.controller
        if (!ctrl) return false
        if (ctrl.name === "PlaceBall") { document.getElementById("cueHit")?.click(); return false }
        return typeof ctrl.playShot === "function"
      }, 45000, "aim" + k).catch(() => false)
      if (!ready) break
      await sleep(200)
      await p.evaluate((ang) => {
        const c = window.container
        c.table.cue.setAimAngle(ang, c.table)
        c.table.cue.setPower(0.8)
        c.controller = c.controller.playShot()
      }, 0.2 + k * 0.3)
      await waitFor(p, () => window.container.controller?.name !== "PlayShot", 60000, "done" + k).catch(() => {})
      await sleep(400)
    }
    await waitFor(p, () => {
      const c = window.container
      return c && c.table && c.table.allStationary() && !["PlayShot", "WatchShot"].includes(c.controller?.name)
    }, 30000, "settle").catch(() => {})

    const data = await p.evaluate(() => {
      const c = window.container
      const compressed = c.recorder.getWholeGameCompressed()
      let st = null
      try { st = JSON.parse(compressed) } catch (e) {
        try { st = JSON.parse(JSONCrush.uncrush(compressed)) } catch (e2) {}
      }
      return {
        compressed,
        hasFrames: !!(st && Array.isArray(st.recordedShots) && st.recordedShots.length > 0),
        aimCount: st?.shots?.filter((s) => s.type === "AIM").length ?? -1,
      }
    })
    console.log("  录制含录像帧:", data.hasFrames, " AIM 杆数:", data.aimCount)
    check("造局产生了真实录像帧", data.hasFrames && data.aimCount > 0, "")

    // ---- 场景 A：新格式回放（原样数据）不应有提示 ----
    console.log("\n== 场景 A：新格式回放（v1.11.0+）==")
    await loadReplay(p, data.compressed, "new")
    const newState = await p.evaluate(() => ({
      notice: !!document.getElementById("replayLegacyNotice"),
      noticeVisible: (() => { const e = document.getElementById("replayLegacyNotice"); return !!e && !e.hidden })(),
      shots: window.container.controller.timeline?.shots?.length ?? -1,
    }))
    console.log("  ", JSON.stringify(newState))
    check("新格式回放无「旧版本」提示条", !newState.notice, "")
    check("新格式回放 timeline 正常", newState.shots > 0, "shots=" + newState.shots)

    // ---- 场景 B：老格式回放（删掉 recordedShots 和球色快照）应提示 ----
    console.log("\n== 场景 B：老格式回放（v1.11.0 之前）==")
    const legacy = await p.evaluate((compressed) => {
      let st = null
      try { st = JSON.parse(compressed) } catch (e) {
        try { st = JSON.parse(JSONCrush.uncrush(compressed)) } catch (e2) {}
      }
      delete st.recordedShots
      // 老 SCORE 事件没有 p1Balls/p2Balls
      if (Array.isArray(st.shots)) {
        for (const s of st.shots) {
          if (s.type === "SCORE") { delete s.p1Balls; delete s.p2Balls }
        }
      }
      return JSON.stringify(st)
    }, data.compressed)
    await loadReplay(p, legacy, "legacy")
    const legacyState = await p.evaluate(() => {
      const e = document.getElementById("replayLegacyNotice")
      return {
        notice: !!e,
        noticeVisible: !!e && !e.hidden,
        title: e?.querySelector(".rln-title")?.textContent ?? "",
        body: e?.querySelector(".rln-body")?.textContent ?? "",
        shots: window.container.controller.timeline?.shots?.length ?? -1,
      }
    })
    console.log("  ", JSON.stringify(legacyState).slice(0, 400))
    check("老格式回放出现「旧版本」提示条", legacyState.notice && legacyState.noticeVisible, "")
    check("提示文字说明缺录像/球路不准", /不含逐帧真实球位/.test(legacyState.body) && /乱打|不符/.test(legacyState.body), "")
    check("提示给出解决办法（重新对局保存）", /重新打一局|重新对局/.test(legacyState.body), "")
    check("老格式回放 timeline 仍能构建（降级不崩）", legacyState.shots > 0, "shots=" + legacyState.shots)

    check("无 pageerror", errs.length === 0, errs.slice(0, 2).join(" | "))
  } catch (e) {
    console.error("FAIL", e.message)
    console.error("errs", errs.slice(0, 3))
    fail++
  } finally {
    await browser.close()
  }
  console.log("\n" + "=".repeat(64))
  console.log(fail === 0 ? "✅ 全部通过" : `❌ ${fail} 项未通过`)
  console.log("=".repeat(64))
  process.exit(fail === 0 ? 0 : 1)
})().catch((e) => { console.error("FATAL", e.message); process.exit(1) })
