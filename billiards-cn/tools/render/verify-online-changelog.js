/**
 * 变更履历版式验收：真实浏览器打开 menu.html → 点「变更履历」→
 * 检查前几条的结构（h3 标题、li 必须有 ul 父节点、不得出现 h2），
 * 并对比老条目的字号/颜色，确认视觉一致。
 */
"use strict"
const puppeteer = require("puppeteer-core")

const BASE = process.env.BASE || "http://127.0.0.1:8190"
const SC = process.env.SC || ""
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

;(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/chromium",
    headless: false,
    args: [
      "--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--window-size=430,900",
    ],
  })
  const page = await browser.newPage()
  await page.setViewport({ width: 430, height: 900, deviceScaleFactor: 2 })
  await page.goto(BASE + "/menu.html" + SC, { waitUntil: "domcontentloaded", timeout: 90000 })
  await page.waitForFunction(() => !!document.getElementById("btnChangelog"), { timeout: 30000 })
  await page.evaluate(() => document.getElementById("btnChangelog").click())
  await page.waitForFunction(
    () => document.getElementById("changelogBody")?.getAttribute("data-filled") === "1",
    { timeout: 30000 }
  )
  await sleep(400)

  const r = await page.evaluate(() => {
    const box = document.getElementById("changelogBody")
    const groups = [...box.querySelectorAll(".setting-group")]
    const probe = (g) => {
      const h3 = g.querySelector("h3")
      const lis = [...g.querySelectorAll("li")]
      const first = lis[0]
      const cs = first ? getComputedStyle(first) : null
      const ul = first ? first.parentElement : null
      return {
        title: h3 ? h3.textContent.trim() : "(无 h3)",
        liCount: lis.length,
        parentTag: ul ? ul.tagName.toLowerCase() : "-",
        parentClass: ul ? ul.className : "-",
        h2Count: g.querySelectorAll("h2").length,
        fontSize: cs ? cs.fontSize : "-",
        color: cs ? cs.color : "-",
        liLeft: first ? Math.round(first.getBoundingClientRect().left) : -1,
        ulLeft: ul ? Math.round(ul.getBoundingClientRect().left) : -1,
      }
    }
    const pass = groups.filter((g) => /v1\.1[45]\./.test(g.querySelector("h3")?.textContent || ""))
    return {
      total: groups.length,
      sample: pass.slice(0, 5).map(probe),
      older: groups
        .filter((g) => /v1\.14\.3/.test(g.querySelector("h3")?.textContent || ""))
        .slice(0, 1)
        .map(probe),
      badBare: [...box.querySelectorAll("li")].filter((li) => !/^(UL|OL)$/.test(li.parentElement.tagName)).length,
      h2Inside: box.querySelectorAll(".setting-group h2").length,
    }
  })

  console.log("条目总数:", r.total)
  console.log("裸 li（父节点非列表）:", r.badBare, "| 卡片内 h2:", r.h2Inside)
  console.log("\n最近几条:")
  for (const s of r.sample) console.log("  ", JSON.stringify(s))
  console.log("\n老条目基准:")
  for (const s of r.older) console.log("  ", JSON.stringify(s))

  const ok =
    r.badBare === 0 && r.h2Inside === 0 &&
    r.sample.every((s) => s.liCount === 0 || (s.parentTag === "ul" && s.h2Count === 0)) &&
    r.sample.every((s) => s.liCount === 0 || s.fontSize === r.older[0]?.fontSize)
  console.log("\n结果:", ok ? "PASS" : "FAIL")

  // 设置页「游戏更新」文案
  const otaHint = await page.evaluate(() => {
    const g = document.getElementById("otaGroup")
    if (!g) return "(没有 otaGroup)"
    const hint = g.querySelector(".setting-hint")
    return hint ? hint.textContent.replace(/\s+/g, " ").trim() : "(无说明)"
  })
  console.log("\n设置页说明:", otaHint)
  await page.screenshot({ path: "/workspace/changelog-online-v1155.png" })
  await browser.close()
  process.exit(ok ? 0 : 3)
})().catch((e) => {
  console.error("FATAL", e.message.slice(0, 300))
  process.exit(2)
})
