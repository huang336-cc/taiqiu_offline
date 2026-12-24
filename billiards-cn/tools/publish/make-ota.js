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
// v2.6.0：在线下载页/履历页/预览图由站点 dist 直出，不属于游戏客户端资源，
// 不进 OTA 基线(update.json / ota-base.json)也不打进 APK。
const EXCLUDE_ROOT_FILES = new Set([
  "index.html", "changelog.html", "preview-render.html",
  "changelog-app.js", "changelog-data.js", "changelog-full.js",
  "previews-compare-v1.4.4.jpg", "share-qr.png",
])
const EXCLUDE_DIRS = new Set(["previews"])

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

function sha256(file) {
  const h = crypto.createHash("sha256")
  h.update(fs.readFileSync(file))
  return h.digest("hex")
}

/**
 * v2.4.6：清单签名（RSA-SHA256）。
 * 规范串两端必须逐字节一致：Java 侧 OtaCore.canonical() 用同一套字段顺序与分隔符
 * 重新拼串后验签，任何清单字段被改动都会导致验签失败、拒绝应用。
 */
function manifestCanonical(m) {
  const lines = ["ota-manifest-v1"]
  lines.push("app=billiards-cn")
  lines.push("version=" + (m.version || ""))
  lines.push("build=" + (m.build || ""))
  lines.push("minShell=" + (m.minShell || ""))
  lines.push("base=" + (m.base || ""))
  lines.push("sharecode=" + (m.sharecode || ""))
  if (m.apk) {
    lines.push("apk=" + [m.apk.name, m.apk.size, m.apk.sha1, m.apk.sha256 || ""].join("|"))
  } else {
    lines.push("apk=")
  }
  lines.push("deleted=" + [...(m.deleted || [])].sort().join(","))
  const files = m.files || {}
  for (const rel of Object.keys(files).sort()) {
    const f = files[rel]
    lines.push("file=" + [rel, f.s, f.h, f.sha256 || ""].join("|"))
  }
  return lines.join("\n") + "\n"
}

function signManifest(m, keyPath) {
  const key = fs.readFileSync(keyPath)
  const sig = crypto.sign("RSA-SHA256", Buffer.from(manifestCanonical(m), "utf8"), key)
  m.sig = sig.toString("base64")
  m.sigAlg = "RS256"
  m.sigKey = "ota-1"
  return m
}

function readVersion() {
  const menu = path.join(DIST, "menu.html")
  if (!fs.existsSync(menu)) return ""
  const src = fs.readFileSync(menu, "utf8")
  const m = src.match(/__BILLIARDS_VERSION__\s*=\s*"([^"]+)"/)
  if (!m) return ""
  return m[1].split("-")[0]
}

/**
 * v1.23.21：从变更履历提取「当前版本」的简介与发布日期，写进清单供原生更新弹窗展示。
 * 与 changelog-data.js 同源，避免两处文案不一致；找不到时留空，弹窗自动降级。
 */
function readReleaseInfo(version) {
  const file = path.join(DIST, "changelog-data.js")
  if (!fs.existsSync(file)) return { notes: "", releaseDate: "" }
  try {
    const src = fs.readFileSync(file, "utf8")
    // 发布前语法自检：v1.23.25 曾把换行写成真实换行，整个文件语法出错，
    // 客户端加载失败后履历页只剩「履历内容缺失」。这里编译一次，坏文件直接拦住。
    try {
      new Function(src)
    } catch (e) {
      console.error("✗ dist/changelog-data.js 语法错误，已阻止发布：" + e.message)
      process.exit(1)
    }
    // 负向前瞻避免 1.23.2 误匹配 1.23.20
    const re = new RegExp("<h3>v" + version.replace(/\./g, "\\.") + "(?![0-9])")
    const m = re.exec(src)
    if (!m) return { notes: "", releaseDate: "" }
    let seg = src.slice(m.index, m.index + 4000)
    // 只取「本版本这一个 block」：碰到下一个 setting-group 就截断，
    // 否则会把上一版的条目也当成这次更新内容列进弹窗。
    // 源码里 class 的引号是转义形态（class=\"setting-group\"），不能直接比字符串
    const nextBlock = seg.indexOf('setting-group', 5)
    if (nextBlock > 0) seg = seg.slice(0, nextBlock)
    // 发布时间精确到时分秒：优先取履历标题里的「YYYY-MM-DD HH:MM:SS」，
    // 旧条目只有日期时也兼容（可选分组），弹窗会原样把这段字符串显示出来。
    const dm = seg.match(/·\s*(\d{4}-\d{2}-\d{2}(?:\s+\d{2}:\d{2}:\d{2})?)/)
    // 更新弹窗只列「每条变更的标题」：优先取 <b>标题</b>，没有加粗的旧条目
    // 退化为「第一个标点前的短语」，一条一行，最多 5 条 —— 不再把整段说明塞进弹窗。
    const clean = (x) =>
      x.replace(/<[^>]*>/g, "")
        .replace(/\\"/g, '"')
        .replace(/\\n/g, " ")
        .replace(/\s+/g, " ")
        .trim()
    const liRe = /<li[^>]*>([\s\S]*?)<\/li>/g
    const titles = []
    let lm
    while ((lm = liRe.exec(seg)) && titles.length < 5) {
      const raw = lm[1]
      const bm = raw.match(/<b[^>]*>([\s\S]*?)<\/b>/)
      let t = bm ? clean(bm[1]) : clean(raw).split(/[：:，,；;。]/)[0]
      if (!t) continue
      if (t.length > 16) t = t.slice(0, 15) + "…"
      titles.push(t)
    }
    const notes = titles.length
      ? titles.map((t) => "· " + t).join("\n")
      : ""
    return { releaseDate: dm ? dm[1] : "", notes }
  } catch {
    return { notes: "", releaseDate: "" }
  }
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
  // v1.23.21：notes 未显式给定时，自动从变更履历提取本版简介；发布日期同理。
  const releaseInfo = readReleaseInfo(version)
  const notes = String(arg("notes", "")) || releaseInfo.notes
  const releaseDate = String(arg("release-date", "")) || releaseInfo.releaseDate
  let prevPath = String(arg("prev", ""))
  const out = path.join(DIST, "update.json")

  // 没显式给 --prev 时，拿上一次的清单做参照（只有版本不同才有意义）。
  // 这样每次发布都会自动算出「删了哪些文件」并打印真实增量，不必人工维护。
  if (!prevPath && fs.existsSync(out)) {
    try {
      const old = JSON.parse(fs.readFileSync(out, "utf8"))
      if (old && old.version && old.version !== version) prevPath = out
    } catch {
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
    if (EXCLUDE_DIRS.has(rel.split("/")[0])) continue
    if (!rel.includes("/") && EXCLUDE_ROOT_FILES.has(rel)) continue
    if (rel.startsWith(".")) continue
    // 下划线开头的临时/测试页（如 _scoretest.html）不进清单，避免幽灵条目导致 404
    if (path.basename(full).startsWith("_")) continue
    const st = fs.statSync(full)
    if (st.size === 0) {
      console.warn(`  ! 跳过 0 字节文件：${rel}`)
      continue
    }
    files[rel] = { s: st.size, h: sha1(full), sha256: sha256(full) }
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
    } catch {
      /* 旧清单坏了就当没有 */
    }
  }
  const minShell = String(arg("min-shell", "")) || prevMinShell || inheritMinShell

  // v1.23.2：需要重装壳时，旧客户端要在应用内直接拉新版 APK。
  // 把安装包的名字 / 大小 / SHA-1 一并写进清单，客户端就不必猜文件名，
  // 也能在下载后做完整性校验（见 ApkInstaller.java）。
  // 注意：发布流程里 APK 是在 build-apk 之后才拷进 dist 的，所以第一次生成
  // 清单（步骤 4）通常没有 apk 字段，投包后的第二次生成（步骤 7）才会带上。
  let apk = null
  const apkName = `billiards-cn-v${version}.apk`
  const apkPath = path.join(DIST, apkName)
  if (fs.existsSync(apkPath)) {
    const st = fs.statSync(apkPath)
    if (st.isFile() && st.size > 0) {
      apk = { version, name: apkName, size: st.size, sha1: sha1(apkPath), sha256: sha256(apkPath) }
    }
  }
  // v1.23.34：纯前端更新（没重新构建 APK）时，dist 里只有上一版的壳安装包。
  // 壳版本没变，apk 字段必须继续指向这个最新的可用安装包，否则低版本壳用户
  // 在需要重装时会拿不到下载地址而卡死。按版本号取 dist 里最大的那个 APK。
  if (!apk) {
    const candidates = fs.readdirSync(DIST)
      .filter((f) => /^billiards-cn-v\d+\.\d+\.\d+\.apk$/.test(f))
      .sort((a, b) => {
        const va = a.match(/v(\d+)\.(\d+)\.(\d+)/).slice(1).map(Number)
        const vb = b.match(/v(\d+)\.(\d+)\.(\d+)/).slice(1).map(Number)
        for (let i = 0; i < 3; i++) if (va[i] !== vb[i]) return vb[i] - va[i]
        return 0
      })
    if (candidates.length) {
      const name = candidates[0]
      const p = path.join(DIST, name)
      const st = fs.statSync(p)
      if (st.isFile() && st.size > 0) {
        const apkVer = name.match(/v(\d+\.\d+\.\d+)/)[1]
        apk = { version: apkVer, name, size: st.size, sha1: sha1(p), sha256: sha256(p) }
      }
    }
  }

  const manifest = {
    app: "billiards-cn",
    version,
    build: String(arg("build", "")) || buildStamp(),
    generated: new Date().toISOString(),
    releaseDate,
    base,
    sharecode,
    ...(minShell ? { minShell } : {}),
    ...(apk ? { apk } : {}),
    notes,
    totalBytes: total,
    files,
    deleted,
  }

  // v2.4.6：OTA 清单签名（防篡改/防伪造镜像）。私钥只存在构建机私有目录，
  // 公钥内置在 OtaCore.java；签名覆盖 version/build/minShell/base/sharecode/
  // apk/files/deleted 全部安全关键字段。
  const signKey = String(arg("sign-key", process.env.OTA_SIGN_KEY || path.join(process.env.HOME || "/root", ".config/taiqiu-release/ota-signing.pem")))
  if (!fs.existsSync(signKey)) {
    console.error("✗ 找不到 OTA 清单签名私钥：" + signKey + "（拒绝生成未签名清单）")
    process.exit(1)
  }
  // 内置基线不需要 base/sharecode（客户端只拿它做本地哈希比对），但保留同构便于复用同一套解析。
  // apk 字段也去掉：基线描述的是「包内自带的内容」，不该指向外部安装包
  // （重装壳升级只用服务端 update.json 里的 apk 信息）。
  const baseManifest = { ...manifest, base: "", sharecode: "" }
  delete baseManifest.apk
  signManifest(manifest, signKey)
  signManifest(baseManifest, signKey)

  fs.writeFileSync(out, JSON.stringify(manifest, null, 2) + "\n")
  fs.writeFileSync(path.join(DIST, "ota-base.json"), JSON.stringify(baseManifest) + "\n")

  console.log(`✓ ${out}`)
  console.log(`  版本 ${version} · ${count} 个文件 · 全量 ${human(total)} · 清单 ${human(fs.statSync(out).size)}`)
  if (prevPath && fs.existsSync(prevPath)) {
    let delta = 0
    for (const p of changed.concat(added)) delta += files[p].s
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
