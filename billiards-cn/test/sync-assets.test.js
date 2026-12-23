const { syncHtml } = require("../tools/publish/sync-assets.js")

describe("sync-assets", () => {
  test("相对 JS/CSS 统一写入当前版本并替换旧参数", () => {
    const html = [
      '<script defer src="index.js?v=2.3.3"></script>',
      '<script defer src="three_core.js"></script>',
      '<link rel="stylesheet" href="css/a.css?v=2.4.6" />',
      '<link rel="stylesheet" href="css/b.css" />',
    ].join("\n")
    const out = syncHtml(html, "2.4.7")
    expect(out).toContain('src="index.js?v=2.4.7"')
    expect(out).toContain('src="three_core.js?v=2.4.7"')
    expect(out).toContain('href="css/a.css?v=2.4.7"')
    expect(out).toContain('href="css/b.css?v=2.4.7"')
  })

  test("外链、绝对 URL、非脚本资源与锚点链接不被改写", () => {
    const html = [
      '<script src="https://cdn.example.com/x.js?v=1"></script>',
      '<script src="//cdn.example.com/y.js"></script>',
      '<link href="data:text/css,body{}" />',
      '<a href="billiards-cn-v2.4.6.apk">apk</a>',
      '<a href="#screen-settings">settings</a>',
      '<script src="/abs/z.js"></script>',
    ].join("\n")
    expect(syncHtml(html, "2.4.7")).toBe(html)
  })

  test("保留 hash 片段", () => {
    expect(syncHtml('<link href="a.css#x" />', "2.4.7")).toContain(
      'href="a.css?v=2.4.7#x"'
    )
  })
})
