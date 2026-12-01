/** 查 hero-title span / eyebrow / skin-card 的确切覆盖来源 */
const puppeteer = require("puppeteer-core")
;(async () => {
  const br = await puppeteer.launch({
    executablePath: "/usr/bin/chromium", headless: true, protocolTimeout: 120000,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--no-zygote", "--use-gl=angle",
      "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--user-data-dir=/tmp/chrome-cs-" + Date.now()]
  })
  const p = await br.newPage()
  await p.setViewport({ width: 1200, height: 540, isLandscape: true, deviceScaleFactor: 2 })
  await p.goto("http://127.0.0.1:8190/menu.html", { waitUntil: "load" })
  await new Promise(r => setTimeout(r, 900))
  const cdp = await p.target().createCDPSession()
  await cdp.send("DOM.enable"); await cdp.send("CSS.enable")
  const { root } = await cdp.send("DOM.getDocument")
  for (const [label, sel, prop] of [
    ["hero-title span", ".hero-title span", "font-size"],
    ["eyebrow", ".hero-head .eyebrow", "text-align"],
    ["skin-card", ".skin-card", "width"],
    ["skin-row", ".skin-row", "grid-template-columns"],
  ]) {
    const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector: sel })
    if (!nodeId) { console.log(label, "NOT FOUND"); continue }
    const m = await cdp.send("CSS.getMatchedStylesForNode", { nodeId })
    console.log("=== " + label + " · " + prop + " ===")
    for (const e of m.matchedCSSRules) {
      const o = e.rule.style.cssProperties.find(x => x.name === prop)
      if (o) console.log("  ", e.rule.selectorList.text, "=>", o.value, "| media:", (e.rule.media || []).map(x => x.text).join(",") || "-")
    }
  }
  await br.close()
})().catch(e => { console.error(e); process.exit(1) })
