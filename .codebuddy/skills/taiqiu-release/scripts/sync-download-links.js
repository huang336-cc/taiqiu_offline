#!/usr/bin/env node
/**
 * 同步发布页(index.html/menu.html)的下载链接版本号到当前发布版本。
 * 发布脚本在「下架旧包」后调用本脚本，避免页面链接仍指向已删除的旧 APK/ZIP 造成 404。
 *
 * 用法：
 *   node sync-download-links.js --version=1.15.1
 *   node sync-download-links.js --version=1.15.1 --dist=/path/to/dist
 *
 * 规则：
 *  - index.html 中所有「下载链接 / 文件名说明 / 复制按钮」里的旧版本号 → 新版本号
 *  - 保留各版本「vX.Y.Z 更新要点」历史卡片标题（不篡改历史）
 *  - 顶部版本栏日期时间同步为当前（精确到秒）
 *  - menu.html 中资源缓存参数 ?v= 同步为新版本号（历史说明文字不动）
 */
"use strict"

const fs = require("node:fs")
const path = require("node:path")

function arg(name, def) {
  const hit = process.argv.slice(2).find((a) => a === `--${name}` || a.startsWith(`--${name}=`))
  if (!hit) return def
  const i = hit.indexOf("=")
  return i < 0 ? true : hit.slice(i + 1)
}

const REPO_ROOT = path.resolve(__dirname, "../../../..")
const defaultDist = () => {
  for (const base of [path.join(REPO_ROOT, "billiards-cn"), path.join(REPO_ROOT, "dev/source/billiards-cn")]) {
    if (fs.existsSync(base)) return path.join(base, "dist")
  }
  return path.join(REPO_ROOT, "billiards-cn/dist")
}
const DIST = String(arg("dist", process.env.WEB_DIR ? path.join(process.env.WEB_DIR, "dist") : defaultDist()))
const version = String(arg("version", "")).trim()
if (!/^\d+\.\d+\.\d+$/.test(version)) {
  console.error("用法：node sync-download-links.js --version=1.15.1")
  process.exit(1)
}

const now = new Date()
const pad = (n) => String(n).padStart(2, "0")
const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
const stamp = `${today} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`

// ---------- index.html ----------
const index = path.join(DIST, "index.html")
let html = fs.readFileSync(index, "utf8")
const dm = html.match(/billiards-cn-v(\d+\.\d+\.\d+)\.apk/)
if (!dm) {
  console.error("index.html 里找不到 APK 下载链接，无法推断旧版本号")
  process.exit(1)
}
const oldVer = dm[1]
console.log(`下载链接版本：${oldVer} → ${version}`)

if (oldVer !== version) {
  // v1.18.19：只替换「文件名」里的版本号，绝不整行/全文替换。
  // 旧写法 line.split(`v${oldVer}`).join(...) 会把更新要点正文里的
  // “与 v1.18.17 完全一致”改成“与 v1.18.18 完全一致”，文案全错。
  const lines = html.split("\n").map((line) => {
    if (/class="ver"/.test(line)) {
      return line.replace(/v\d+\.\d+\.\d+\s*·\s*[\d-]+(?:\s+[\d:]+)?/, `v${version} · ${stamp}`)
    }
    return line
      .replace(new RegExp(`billiards-cn-v${oldVer}\\.apk`, "g"), `billiards-cn-v${version}.apk`)
      .replace(new RegExp(`release-v${oldVer}\\.zip`, "g"), `release-v${version}.zip`)
  })
  html = lines.join("\n")

  // 同步下载卡片上的体积标注为真实文件大小（原来写死的「约 29 MB」发几版就失真了）
  const mb = (p) => {
    try {
      return (fs.statSync(p).size / 1048576).toFixed(1)
    } catch {
      return null
    }
  }
  const apkMb = mb(path.join(DIST, `billiards-cn-v${version}.apk`))
  const zipMb = mb(path.join(DIST, `release-v${version}.zip`))
  if (apkMb) {
    html = html.replace(
      new RegExp(`(billiards-cn-v${version.replace(/\./g, "\\.")}\\.apk · 约 )\\s*\\d+(?:\\.\\d+)? MB`, "g"),
      `$1${apkMb} MB`
    )
  }
  if (zipMb) {
    html = html.replace(
      new RegExp(`(release-v${version.replace(/\./g, "\\.")}\\.zip · 约 )\\s*\\d+(?:\\.\\d+)? MB`, "g"),
      `$1${zipMb} MB`
    )
  }
  fs.writeFileSync(index, html)
  console.log("✓ index.html 下载链接已同步" + (apkMb ? `（体积标注 APK ${apkMb}MB / ZIP ${zipMb}MB）` : ""))
} else {
  console.log("· index.html 已是当前版本，跳过")
}

// ---------- menu.html ----------
const menu = path.join(DIST, "menu.html")
if (fs.existsSync(menu)) {
  let mh = fs.readFileSync(menu, "utf8")
  const before = mh
  mh = mh.replace(/([?&]v=)\d+\.\d+\.\d+/g, `$1${version}`)
  if (mh !== before) {
    fs.writeFileSync(menu, mh)
    console.log("✓ menu.html 资源缓存参数已同步")
  } else {
    console.log("· menu.html 无需同步")
  }
}

// ---------- 校验 ----------
const check = fs.readFileSync(index, "utf8")
const stale = [...check.matchAll(/billiards-cn-v(\d+\.\d+\.\d+)\.apk|release-v(\d+\.\d+\.\d+)\.zip/g)]
  .map((x) => x[1] || x[2])
  .filter((v) => v !== version)
if (stale.length) {
  console.error(`✗ 仍有旧版本号残留：${[...new Set(stale)].join(", ")}`)
  process.exit(1)
}
console.log(`✓ 校验通过：所有下载链接均指向 v${version}`)
