#!/usr/bin/env node
/**
 * 生成内容热更新清单（v1.15.0）。
 *
 * 产出两个文件：
 *   dist/update.json    服务端清单，客户端每次启动拉它（约 20KB），据此做差量下载
 *   dist/ota-base.json  同一份数据的「内置基线」，随 APK 打进 assets/dist，
 *                       让新装的客户端第一次检查时就知道哪些文件与内置版本一致
 *
 * 用法：
 *   node tools/publish/make-ota.js                       # 版本号从 dist/menu.html 解析
 *   node tools/publish/make-ota.js --prev=old-update.json  # 额外输出「相对上一版」的增删统计
 *   node tools/publish/make-ota.js --base=https://x/ --sharecode=ABC
 *
 * 约定：
 *   · 只收录真正会被页面请求的文件；.apk / .zip / .map / 清单自身一律排除
 *   · 每个文件记 sha1 + 字节数，客户端比对二者，任一不同就重下
 *   · 与上一版对比时，消失的文件写进 deleted，客户端会对其返回 404（而不是回退旧副本）
 */
"use strict"

const fs = require("node:fs")
const path = require("node:path")
const crypto = require("node:crypto")

const ROOT = path.resolve(__dirname, "../..")
const DIST = path.join(ROOT, "dist")

const DEFAULT_BASE = "https://a7b9dc0cd0da80587.app.workbuddy.host/"
const DEFAULT_SHARECODE = "I67DJCFW6E"

// 不进清单的文件：安装包 / 发布包 / sourcemap / 清单自身 / 系统垃圾
const EXCLUDE_EXT = new Set([".apk", ".zip", ".tar", ".gz", ".bundle", ".map", ".idsig"])
const EXCLUDE_NAME = new Set(["update.json", "ota-base.json", ".DS_Store", "Thumbs.db"])

function arg(name, def) {
  const hit = process.argv.slice(2).find((a) => a === `--${name}` || a.startsWith(`--${name}=`))
  if (!hit) return def
  const eq = hit.indexOf("=")
  return eq < 0 ? true : hit.slice(eq + 1)
}

function walk(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name)
    const st = fs.statSync(full)
    if (st.isDirectory()) {
      // 源码目录 / 依赖目录不该出现在 dist，但万一有也不收
      if (name === "node_modules" || name === ".git") continue
      walk(full, out)
    } else if (st.isFile()) {
      out.push(full)
    }
  }
  return out
}

function sha1(file) {
  const h = crypto.createHash("sha1")
  h.update(fs.readFileSync(file))
  return h.digest("hex")
}

function readVersion() {
  const menu = path.join(DIST, "menu.html")
  if (!fs.existsSync(menu)) return ""
  const src = fs.readFileSync(menu, "utf8")
  const m = src.match(/__BILLIARDS_VERSION__\s*=\s*"([^"]+)"/)
  if (!m) return ""
  return m[1].split("-")[0]
}

function human(n) {
  if (n < 1024) return `${n}B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)}KB`
  return `${(n / 1024 / 1024).toFixed(2)}MB`
}

function main() {
  const version = String(arg("version", "") || readVersion())
  if (!version) {
    console.error("✗ 无法从 dist/menu.html 解析版本号，请用 --version=1.15.0 指定")
    process.exit(1)
  }
  const base = String(arg("base", DEFAULT_BASE))
  const sharecode = String(arg("sharecode", DEFAULT_SHARECODE))
  const notes = String(arg("notes", ""))
  let prevPath = String(arg("prev", ""))
  const out = path.join(DIST, "update.json")

  // 没显式给 --prev 时，拿上一次的清单做参照（只有版本不同才有意义）。
  // 这样每次发布都会自动算出「删了哪些文件」并打印真实增量，不必人工维护。
  if (!prevPath && fs.existsSync(out)) {
    try {
      const old = JSON.parse(fs.readFileSync(out, "utf8"))
      if (old && old.version && old.version !== version) prevPath = out
    } catch (e) {
      /* 旧清单坏了就当没有 */
    }
  }

  const files = {}
  let total = 0
  let count = 0
  for (const full of walk(DIST)) {
    const rel = path.relative(DIST, full).split(path.sep).join("/")
    const ext = path.extname(full).toLowerCase()
    if (EXCLUDE_EXT.has(ext)) continue
    if (EXCLUDE_NAME.has(path.basename(full))) continue
    if (rel.startsWith(".")) continue
    const st = fs.statSync(full)
    if (st.size === 0) {
      console.warn(`  ! 跳过 0 字节文件：${rel}`)
      continue
    }
    files[rel] = { s: st.size, h: sha1(full) }
    total += st.size
    count++
  }

  // 与上一版对比：消失的文件需要显式删除，否则客户端会继续用旧副本
  let deleted = []
  let changed = []
  let added = []
  let prevMinShell = ""
  if (prevPath && fs.existsSync(prevPath)) {
    const prev = JSON.parse(fs.readFileSync(prevPath, "utf8"))
    const prevFiles = prev.files || {}
    deleted = Object.keys(prevFiles).filter((p) => !files[p])
    changed = Object.keys(files).filter((p) => prevFiles[p] && prevFiles[p].h !== files[p].h)
    added = Object.keys(files).filter((p) => !prevFiles[p])
    prevMinShell = String(prev.minShell || "")
  }

  // 最低壳版本：显式 --min-shell 优先，其次沿用上一版清单，最后沿用磁盘上现有的清单。
  // 「粘住」是为了避免下一版忘记传参，又让旧壳静默更新 —— 那样界面文案说
  // 「会先询问」，旧壳实际却在自动下载，行为与承诺不一致。
  // 第三层兜底是给 build-apk.sh 用的：它只刷新基线、不传 --prev，若不继承就会把
  // 刚写好的 minShell 抹掉。
  let inheritMinShell = ""
  if (!prevMinShell && fs.existsSync(out)) {
    try {
      inheritMinShell = String(JSON.parse(fs.readFileSync(out, "utf8")).minShell || "")
    } catch (e) {
      /* 旧清单坏了就当没有 */
    }
  }
  const minShell = String(arg("min-shell", "")) || prevMinShell || inheritMinShell

  const manifest = {
    app: "billiards-cn",
    version,
    build: String(arg("build", "")) || buildStamp(),
    generated: new Date().toISOString(),
    base,
    sharecode,
    ...(minShell ? { minShell } : {}),
    notes,
    totalBytes: total,
    files,
    deleted,
  }

  fs.writeFileSync(out, JSON.stringify(manifest, null, 2) + "\n")

  // 内置基线不需要 base/sharecode（客户端只拿它做本地哈希比对），但保留同构便于复用同一套解析
  const baseManifest = { ...manifest, base: "", sharecode: "" }
  fs.writeFileSync(path.join(DIST, "ota-base.json"), JSON.stringify(baseManifest) + "\n")

  console.log(`✓ ${out}`)
  console.log(`  版本 ${version} · ${count} 个文件 · 全量 ${human(total)} · 清单 ${human(fs.statSync(out).size)}`)
  if (prevPath && fs.existsSync(prevPath)) {
    let delta = 0
    for (const p of changed.concat(added)) delta += files[p].s
    for (const p of deleted) delta += 0
    console.log(`  相对上一版：改 ${changed.length} 个 / 新增 ${added.length} 个 / 删除 ${deleted.length} 个`)
    console.log(`  实际需要下载 ${human(delta)}（约全量的 ${((delta / total) * 100).toFixed(1)}%）`)
    if (changed.length) console.log(`    改动：${changed.slice(0, 8).join(", ")}${changed.length > 8 ? " …" : ""}`)
    if (deleted.length) console.log(`    删除：${deleted.slice(0, 8).join(", ")}`)
  }
}

function buildStamp() {
  const d = new Date(Date.now() + 8 * 3600 * 1000) // 统一按北京时间
  const p = (n, w = 2) => String(n).padStart(w, "0")
  return `${p(d.getUTCFullYear() % 100)}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}.${p(d.getUTCHours())}${p(d.getUTCMinutes())}`
}

main()
