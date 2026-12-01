/** 查 .hero-head / .eyebrow 的最终计算样式与全部匹配规则 */
const puppeteer = require("puppeteer-core")
;(async () => {
  const br = await puppeteer.launch({
    executablePath: "/usr/bin/chromium", headless: true, protocolTimeout: 120000,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--no-zygote", "--use-gl=angle",
      "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--user-data-dir=/tmp/chrome-hh-" + Date.now()]
  })
  const p = await br.newPage()
  await p.setViewport({ width: 1200, height: 540, isLandscape: true, deviceScaleFactor: 2 })
  await p.goto("http://127.0.0.1:8190/menu.html", { waitUntil: "load" })
  await new Promise(r => setTimeout(r, 900))

  const cdp = await p.target().createCDPSession()
  await cdp.send("DOM.enable"); await cdp.send("CSS.enable")
  const { root } = await cdp.send("DOM.getDocument")
  for (const sel of [".hero-head", ".hero-head .eyebrow", ".hero-title"]) {
    const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector: sel })
    if (!nodeId) { console.log(sel, "NOT FOUND"); continue }
    const m = await cdp.send("CSS.getMatchedStylesForNode", { nodeId })
    console.log("=== " + sel + " 全部匹配规则 ===")
    for (const e of m.matchedCSSRules) {
      const keep = e.rule.style.cssProperties.filter(x =>
        ["display", "justify-content", "align-items", "text-align", "padding", "max-width", "width", "margin", "position", "flex-direction", "font-size", "flex", "flex-wrap"].includes(x.name))
      if (keep.length) console.log("  ", e.rule.selectorList.text, "=>", keep.map(k => k.name + ":" + k.value).join("; "), "| media:", (e.rule.media || []).map(x => x.text).join(",") || "-")
    }
    const cs = await p.evaluate(s => {
      const el = document.querySelector(s); const c = getComputedStyle(el)
      return { display: c.display, justifyContent: c.justifyContent, alignItems: c.alignItems, textAlign: c.textAlign, padding: c.padding, maxWidth: c.maxWidth, width: c.width, margin: c.margin, fontSize: c.fontSize }
    }, sel)
    console.log("   最终计算:", JSON.stringify(cs))
  }
  await br.close()
})().catch(e => { console.error(e); process.exit(1) })
