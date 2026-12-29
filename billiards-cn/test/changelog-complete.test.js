const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")

const ROOT = path.resolve(__dirname, "..")
const DIST = path.join(ROOT, "dist")

function loadIngameChangelog() {
  const box = { window: {} }
  vm.createContext(box)
  vm.runInContext(
    fs.readFileSync(path.join(DIST, "changelog-data.js"), "utf8"),
    box
  )
  return box.window.__CHANGELOG_HTML
}

function groupsOf(html) {
  return html.match(/<div class="setting-group">[\s\S]*?<\/div>/g) || []
}

describe("变更履历：游戏内仅当前版本 + 在线完整归档", () => {
  const menu = fs.readFileSync(path.join(DIST, "menu.html"), "utf8")
  const ver = (menu.match(/__BILLIARDS_VERSION__\s*=\s*"([^"]+)"/) || [])[1].split("-")[0]

  test("游戏内仅保留当前版本 1 组（不加载完整历史）", () => {
    const html = loadIngameChangelog()
    const groups = groupsOf(html)
    expect(groups).toHaveLength(1)
    expect(groups[0]).toContain(`<h3>v${ver} `)
    expect(html).not.toContain("<h3>v1.0.4 ")
    expect(fs.statSync(path.join(DIST, "changelog-data.js")).size).toBeLessThan(8192)
  })

  test("游戏内当前版本为规范的 <li><b>小结</b>：说明 列表", () => {
    const html = loadIngameChangelog()
    expect(html).not.toMatch(/<p class="about-text dim">/)
    expect(html).toMatch(/<ul[^>]*>[\s\S]*<li><b>[^<]+<\/b>[：:][\s\S]+<\/li>/)
    for (const li of html.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)) {
      expect(li[1].trim()).toMatch(/^<b>[^<]+<\/b>[：:]/)
    }
  })

  test("在线完整履历数据保留全部历史版本且首条与当前版本一致", () => {
    const box = { window: {} }
    vm.createContext(box)
    vm.runInContext(fs.readFileSync(path.join(DIST, "changelog-full.js"), "utf8"), box)
    const body = box.window.__FULL_CHANGELOG_HTML || ""
    const groups = groupsOf(body)
    expect(groups.length).toBeGreaterThanOrEqual(448)
    expect(body).toContain("<h3>v1.0.4 ")
    expect(groups[0]).toContain(`<h3>v${ver} `)
    let checked = 0
    for (const g of groups) {
      const v = g.match(/<h3>v?([0-9.]+)/)
      expect(v).toBeTruthy()
      const parts = v[1].split(".").map(Number)
      // 1.14.0 起统一为 <ul><li><b>小结</b>：说明</li> 列表，早期归档原样保留
      if (parts[0] > 1 || (parts[0] === 1 && parts[1] >= 14)) {
        expect(g).not.toMatch(/<p class="about-text dim">/)
        expect(g).toMatch(/<ul[^>]*>[\s\S]*<li><b>[^<]+<\/b>[：:][\s\S]+<\/li>/)
        checked++
      }
    }
    expect(checked).toBeGreaterThanOrEqual(200)
  })

  test("在线页为轻量骨架：A 渲染跳过 + 数据分离 + 虚拟滚动脚本", () => {
    const page = fs.readFileSync(path.join(DIST, "changelog.html"), "utf8")
    expect(fs.statSync(path.join(DIST, "changelog.html")).size).toBeLessThan(16384)
    expect(page).toContain("content-visibility:auto")
    expect(page).toMatch(/src="changelog-full\.js(\?v=[0-9.]+)?"/)
    expect(page).toMatch(/src="changelog-app\.js(\?v=[0-9.]+)?"/)
    expect(page).not.toContain('<div class="setting-group">')
    // v2.13.1：关闭滚动锚定，避免虚拟滚动改 topSpacer 时被浏览器二次补偿 scrollTop
    expect(page).toContain("overflow-anchor:none")
    const app = fs.readFileSync(path.join(DIST, "changelog-app.js"), "utf8")
    expect(app).toContain("requestAnimationFrame")
    expect(app).toContain("clSearch")
    expect(app).toContain("overflowAnchor")
  })

  test("菜单就地展开而非独立屏，并提供在线完整履历跳转按钮", () => {
    expect(menu).toContain('id="changelogInline"')
    expect(menu).toContain('id="btnChangelogOnline"')
    expect(menu).toContain("changelog.html?sharecode=")
    expect(menu).not.toContain('id="screen-changelog"')
  })
})
