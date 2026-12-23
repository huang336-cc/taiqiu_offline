#!/usr/bin/env node
/**
 * 同步 dist/*.html 里本地 JS/CSS 的缓存参数 ?v=<版本号>。
 *
 * v2.4.7（P2 版本同步漂移修复）：
 *   以前只有 menu.html 靠发布后脚本补 ?v=，play.html 的 index.js?v=2.3.3、
 *   three_core/module/examples.js 无参数，长期停在旧值，改了资源只能靠用户
 *   清缓存。现在所有顶层 HTML 里的相对 .js/.css 引用统一写入当前语义版本。
 *
 * 可单独运行：
 *   node tools/publish/sync-assets.js [--dist=/path/to/dist]
 * 也被 webpack.config.js 在每次编译前自动调用，保证构建产物版本一致。
 */
"use strict"

const fs = require("node:fs")
const path = require("node:path")

const WEB_ROOT = path.resolve(__dirname, "../..")
const DEFAULT_DIST = path.join(WEB_ROOT, "dist")

function arg(name, def) {
  const hit = process.argv.slice(2).find((a) => a === `--${name}` || a.startsWith(`--${name}=`))
  if (!hit) return def
  const eq = hit.indexOf("=")
  return eq < 0 ? true : hit.slice(eq + 1)
}

/** 从 menu.html 的 __BILLIARDS_VERSION__ 读取语义版本（去掉 -时间戳）。 */
function readVersion(dist = DEFAULT_DIST) {
  const menu = fs.readFileSync(path.join(dist, "menu.html"), "utf8")
  const m = menu.match(/__BILLIARDS_VERSION__\s*=\s*"([^"]+)"/)
  return m ? m[1].split("-")[0] : ""
}

/**
 * 纯函数：改写一段 HTML 中本地 .js/.css 的 src/href，附加 ?v=version。
 * 跳过外链（http/https//、data:、blob: 等）与目录/绝对根路径引用。
 */
function syncHtml(html, version) {
  if (!version) return html
  return html.replace(/(\b(?:src|href)=")([^"]+)(")/g, (full, pre, value, post) => {
    const m = value.match(/^([^?#]+)(?:\?[^#]*)?(#.*)?$/)
    if (!m) return full
    const base = m[1]
    const hash = m[2] || ""
    if (!/\.(?:js|css)$/i.test(base)) return full
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|\/)/i.test(base)) return full
    return `${pre}${base}?v=${version}${hash}${post}`
  })
}

/** 扫描 dist 顶层 HTML 并同步缓存参数；返回实际改动文件名列表。 */
function syncAssets(opts = {}) {
  const dist = opts.dist || DEFAULT_DIST
  const version = opts.version || readVersion(dist)
  if (!version) {
    console.warn("[sync-assets] 找不到版本号，跳过")
    return []
  }
  const changed = []
  for (const name of fs.readdirSync(dist)) {
    if (!name.endsWith(".html")) continue
    const file = path.join(dist, name)
    if (!fs.statSync(file).isFile()) continue
    const before = fs.readFileSync(file, "utf8")
    const after = syncHtml(before, version)
    if (after !== before) {
      fs.writeFileSync(file, after)
      changed.push(name)
    }
  }
  return changed
}

module.exports = { syncHtml, syncAssets, readVersion }

if (require.main === module) {
  const dist = String(arg("dist", DEFAULT_DIST))
  const changed = syncAssets({ dist })
  console.log(
    changed.length
      ? `✓ 资源缓存参数已同步 v${readVersion(dist)}：${changed.join(", ")}`
      : `· 资源缓存参数已是 v${readVersion(dist)}，无需改动`
  )
}
