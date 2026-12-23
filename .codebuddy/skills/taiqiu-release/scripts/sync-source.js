#!/usr/bin/env node
/**
 * 【已停用 · 2026-11-21】发布流程不再同步 GitHub 源码树。
 * 保留此文件仅为留档：用户明确要求时才手动执行，不要放进 publish.sh。
 *
 * 把本地源码镜像到 GitHub 仓库（huang336-cc/taiqiu_offline），走 Git Data API。
 *
 * 为什么不 git push：本环境 github.com:443 会超时，只有 api / uploads / codeload 可达。
 *
 * 特点：
 *   · 只上传内容真正变化的 blob（用 git blob sha1 对比远端 tree），常规发布只有几个文件
 *   · 受管范围固定（billiards-cn/、billiards-apk/、根级文档），范围外的远端文件不碰
 *   · 大文件（默认 >5MB，如 40MB 球桌 glb）、安装包、依赖、构建中间产物一律跳过
 *   · 一次调用 = 一个 commit
 *
 * 用法：
 *   node sync-source.js --message "v1.15.1: 修复回放进度条"
 *   node sync-source.js --dry              # 只看差异，不提交
 */
"use strict"

const fs = require("node:fs")
const path = require("node:path")
const crypto = require("node:crypto")
const { execSync } = require("node:child_process")

const OWNER = "huang336-cc"
const REPO = "taiqiu_offline"
const BRANCH = "main"
const API = "https://api.github.com"

const WORKSPACE = path.resolve(__dirname, "../../../..")
const MAPS = [
  { local: path.join(WORKSPACE, "dev/source/billiards-cn"), remote: "billiards-cn" },
  { local: path.join(WORKSPACE, "dev/source/billiards-apk"), remote: "billiards-apk" },
  {
    local: WORKSPACE,
    remote: "",
    files: ["README.md", "RELEASE_NOTES.md", "BUILDING.md", "ARCHITECTURE.md", "PUBLISH_RULES.md"],
  },
]

const SKIP_DIR = new Set([
  "node_modules", ".git", "obj", "compiled", "apk_content", "lib",
  "__pycache__", ".vscode", ".idea", ".yarn",
  // 本地发布前的回滚备份（_backup/pre-xxx），内容与正式产物重复，不进仓库
  "_backup",
])
const SKIP_EXT = new Set([".apk", ".zip", ".idsig", ".dex", ".map", ".tar", ".gz", ".ap_", ".glb"])
const SKIP_NAME = new Set([
  "update.json", "ota-base.json", ".DS_Store", "Thumbs.db",
  // node-gyp 在本地生成的环境快照，与源码无关
  "config.gypi",
])

function arg(name, def) {
  const hit = process.argv.slice(2).find((a) => a === `--${name}` || a.startsWith(`--${name}=`))
  if (!hit) return def
  const i = hit.indexOf("=")
  return i < 0 ? true : hit.slice(i + 1)
}

const MESSAGE = String(arg("message", "")) || `chore: 同步源码 ${new Date().toISOString().slice(0, 16)}`
const DRY = !!arg("dry", false)
const MAX_MB = Number(arg("max-mb", 5))
const ONLY = String(arg("only", "")).split(",").filter(Boolean)

function token() {
  const env = process.env.GITHUB_TOKEN || ""
  // 用户显式提供的 PAT 优先；ghu_/ghs_ 是临时令牌，可能已过期或权限被降级，
  // 必须向端点要当前授权对应的那一份，否则重新授权后仍会用旧值（403）。
  if (/^(ghp_|github_pat_)/.test(env)) return env
  try {
    const out = execSync(
      `bash -c 'source /root/.codebuddy/skills/github-connector/scripts/get_token.sh github >/dev/null 2>&1; printf "%s" "$GITHUB_TOKEN"'`,
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }
    ).trim()
    if (out) return out
  } catch {
    /* 端点不可用时退回环境变量 */
  }
  return env
}

const TOKEN = token()
if (!TOKEN) {
  console.error("拿不到 GITHUB_TOKEN，请确认 GitHub 连接器已授权")
  process.exit(1)
}

async function api(method, url, body) {
  const res = await fetch(url.startsWith("http") ? url : API + url, {
    method,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "taiqiu-release",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  if (!res.ok) {
    if (res.status === 403 && /Resource not accessible|not accessible by integration/.test(text)) {
      throw new Error(
        "GitHub 拒绝写入（403）：当前连接器只有只读权限。\n" +
        "请到 CodeBuddy 设置 → 连接器 → GitHub 重新授权（需要 Contents 读写 + Releases）。\n" +
        "授权后重跑本脚本即可，已生成的产品无需重建。"
      )
    }
    throw new Error(`${method} ${url} → ${res.status}\n${text.slice(0, 400)}`)
  }
  return text ? JSON.parse(text) : null
}

function blobSha(buf) {
  const h = crypto.createHash("sha1")
  h.update(Buffer.from(`blob ${buf.length}\0`))
  h.update(buf)
  return h.digest("hex")
}

function walk(dir, base, out) {
  for (const name of fs.readdirSync(dir)) {
    if (SKIP_DIR.has(name)) continue
    if (SKIP_NAME.has(name)) continue
    if (/^core\.\d+$/.test(name)) continue
    const full = path.join(dir, name)
    const rel = base ? `${base}/${name}` : name
    let st
    try {
      st = fs.lstatSync(full)
    } catch {
      continue
    }
    if (st.isSymbolicLink()) continue
    if (st.isDirectory()) {
      // billiards-apk/assets 是构建产物；billiards-cn/dist/assets 是运行时资源，要保留
      if (rel === "billiards-apk/assets") continue
      walk(full, rel, out)
    } else if (st.isFile()) {
      const ext = path.extname(name).toLowerCase()
      if (SKIP_EXT.has(ext)) continue
      if (st.size > MAX_MB * 1024 * 1024) {
        out.skipped.push({ rel, size: st.size })
        continue
      }
      out.files.push({ full, rel, size: st.size })
    }
  }
}

async function main() {
// ---------- 1. 收集本地文件 ----------
const collected = { files: [], skipped: [] }
for (const m of MAPS) {
  if (ONLY.length && !ONLY.includes(m.remote || "root")) continue
  if (m.files) {
    for (const f of m.files) {
      const full = path.join(m.local, f)
      if (!fs.existsSync(full)) continue
      const st = fs.statSync(full)
      if (st.size <= MAX_MB * 1024 * 1024) collected.files.push({ full, rel: f, size: st.size })
    }
  } else if (fs.existsSync(m.local)) {
    walk(m.local, m.remote, collected)
  }
}
console.log(`本地受管文件 ${collected.files.length} 个，跳过大文件 ${collected.skipped.length} 个`)

// ---------- 2. 读远端 tree ----------
const ref = await api("GET", `/repos/${OWNER}/${REPO}/git/ref/heads/${BRANCH}`)
const headSha = ref.object.sha
const commit = await api("GET", `/repos/${OWNER}/${REPO}/git/commits/${headSha}`)
const treeSha = commit.tree.sha
const tree = await api("GET", `/repos/${OWNER}/${REPO}/git/trees/${treeSha}?recursive=1`)
if (tree.truncated) {
  console.error("远端 tree 被截断，无法安全增量同步")
  process.exit(1)
}
const remote = new Map(tree.tree.filter((x) => x.type === "blob").map((x) => [x.path, x.sha]))

// ---------- 3. 算差异 ----------
const local = new Map()
const uploads = []
for (const f of collected.files) {
  const buf = fs.readFileSync(f.full)
  const sha = blobSha(buf)
  local.set(f.rel, sha)
  const old = remote.get(f.rel)
  if (old !== sha) uploads.push({ ...f, sha, buf, state: old ? "M" : "A" })
}

// 只在受管前缀内删远端多余文件
const prefixes = MAPS.filter((m) => !m.files && (!ONLY.length || ONLY.includes(m.remote))).map((m) => `${m.remote}/`)
const rootFiles = new Set(
  ONLY.length && !ONLY.includes("root") ? [] : (MAPS.find((m) => m.files) || {}).files || []
)
const deletions = []
for (const p of remote.keys()) {
  if (rootFiles.has(p)) {
    if (!local.has(p)) deletions.push(p)
    continue
  }
  if (!prefixes.some((pre) => p.startsWith(pre))) continue
  if (!local.has(p)) deletions.push(p)
}

const upBytes = uploads.reduce((s, x) => s + x.size, 0)
console.log(`新增 ${uploads.filter((x) => x.state === "A").length} / 修改 ${uploads.filter((x) => x.state === "M").length} / 删除 ${deletions.length}，共 ${(upBytes / 1024).toFixed(1)} KB`)

if (uploads.length) {
  console.log("\n变更文件：")
  for (const u of uploads.slice(0, 40)) {
    console.log(`  ${u.state} ${u.rel}  ${(u.size / 1024).toFixed(1)}KB`)
  }
  if (uploads.length > 40) console.log(`  … 另有 ${uploads.length - 40} 个`)
}
if (deletions.length) {
  console.log("\n删除：")
  for (const d of deletions.slice(0, 20)) console.log(`  - ${d}`)
  if (deletions.length > 20) console.log(`  … 另有 ${deletions.length - 20} 个`)
}
if (collected.skipped.length) {
  console.log("\n跳过的大文件（>%dMB，不入库）：", MAX_MB)
  for (const s of collected.skipped.slice(0, 10)) console.log(`  ${(s.size / 1048576).toFixed(1)}MB ${s.rel}`)
}

if (!uploads.length && !deletions.length) {
  console.log("\n与远端一致，无需提交。")
  process.exit(0)
}
if (DRY) {
  console.log("\n--dry：仅预览，未提交。")
  process.exit(0)
}

// ---------- 4. 上传 blob（并发 6） ----------
console.log("\n上传 blob…")
const queue = [...uploads]
let done = 0
async function worker() {
  while (queue.length) {
    const u = queue.shift()
    if (!u) return
    const r = await api("POST", `/repos/${OWNER}/${REPO}/git/blobs`, {
      content: u.buf.toString("base64"),
      encoding: "base64",
    })
    u.newSha = r.sha
    done++
    process.stdout.write(`\r  ${done}/${uploads.length} 个`)
  }
}
await Promise.all(Array.from({ length: 6 }, worker))
process.stdout.write("\n")

// ---------- 5. 建 tree / commit / 更新 ref ----------
const entries = []
for (const u of uploads) entries.push({ path: u.rel, mode: "100644", type: "blob", sha: u.newSha })
for (const d of deletions) entries.push({ path: d, mode: "100644", type: "blob", sha: null })

const newTree = await api("POST", `/repos/${OWNER}/${REPO}/git/trees`, {
  base_tree: treeSha,
  tree: entries,
})
const newCommit = await api("POST", `/repos/${OWNER}/${REPO}/git/commits`, {
  message: MESSAGE,
  tree: newTree.sha,
  parents: [headSha],
})

let updated = false
for (let attempt = 0; attempt < 2 && !updated; attempt++) {
  try {
    await api("PATCH", `/repos/${OWNER}/${REPO}/git/refs/heads/${BRANCH}`, {
      sha: newCommit.sha,
      force: false,
    })
    updated = true
  } catch (e) {
    if (attempt === 0) {
      console.log("ref 已变动，重新取 HEAD 后重试一次…")
      const r2 = await api("GET", `/repos/${OWNER}/${REPO}/git/ref/heads/${BRANCH}`)
      const c2 = await api("GET", `/repos/${OWNER}/${REPO}/git/commits/${r2.object.sha}`)
      const nc = await api("POST", `/repos/${OWNER}/${REPO}/git/commits`, {
        message: MESSAGE,
        tree: newTree.sha,
        parents: [c2.sha],
      })
      newCommit.sha = nc.sha
    } else {
      throw e
    }
  }
}

console.log(`\n✓ 已提交 ${newCommit.sha.slice(0, 8)}：${MESSAGE}`)
console.log(`  https://github.com/${OWNER}/${REPO}/commit/${newCommit.sha}`)
}

main().catch((e) => {
  console.error("失败：" + (e && e.message ? e.message : e))
  process.exit(1)
})
