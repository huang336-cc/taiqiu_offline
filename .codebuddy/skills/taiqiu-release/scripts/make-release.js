#!/usr/bin/env node
/**
 * 【已停用 · 2026-11-21】发布流程不再创建 GitHub Release。
 * 保留此文件仅为留档：用户明确要求时才手动执行，不要放进 publish.sh。
 *
 * 创建 GitHub Release 并上传安装包 / 发布包。
 *
 * 用法：
 *   node make-release.js --version=1.15.1
 *   node make-release.js --version=1.15.1 --notes=/workspace/RELEASE_NOTES.md
 *   node make-release.js --version=1.15.1 --update     # 同版本覆盖附件（重传）
 *
 * 附件默认取 dist/billiards-cn-v<ver>.apk 与 dist/release-v<ver>.zip。
 */
"use strict"

const fs = require("node:fs")
const path = require("node:path")
const { execSync } = require("node:child_process")

const OWNER = "huang336-cc"
const REPO = "taiqiu_offline"
const API = "https://api.github.com"
const REPO_ROOT = path.resolve(__dirname, "../../../..")
const DIST = (() => {
  for (const base of [path.join(REPO_ROOT, "billiards-cn"), path.join(REPO_ROOT, "dev/source/billiards-cn")]) {
    if (fs.existsSync(base)) return path.join(base, "dist")
  }
  return path.join(REPO_ROOT, "billiards-cn/dist")
})()

function arg(name, def) {
  const hit = process.argv.slice(2).find((a) => a === `--${name}` || a.startsWith(`--${name}=`))
  if (!hit) return def
  const i = hit.indexOf("=")
  return i < 0 ? true : hit.slice(i + 1)
}

const VERSION = String(arg("version", ""))
if (!/^\d+\.\d+\.\d+$/.test(VERSION)) {
  console.error("用法：node make-release.js --version=1.15.1 [--notes=...] [--update]")
  process.exit(1)
}
const UPDATE = !!arg("update", false)
const DRY = !!arg("dry", false)
const NOTES = String(arg("notes", path.join(REPO_ROOT, "RELEASE_NOTES.md")))
const TAG = `v${VERSION}`

function token() {
  const env = process.env.GITHUB_TOKEN || ""
  if (/^(ghp_|github_pat_)/.test(env)) return env
  try {
    const fresh = execSync(
      `bash -c 'source /root/.codebuddy/skills/github-connector/scripts/get_token.sh github >/dev/null 2>&1; printf "%s" "$GITHUB_TOKEN"'`,
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }
    ).trim()
    if (fresh) return fresh
  } catch {
    /* 端点不可用时退回环境变量 */
  }
  return env
}
const TOKEN = token()
if (!TOKEN) {
  console.error("拿不到 GITHUB_TOKEN")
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

// ---------- 从 RELEASE_NOTES.md 截取本版本段落 ----------
function section(file, ver) {
  if (!fs.existsSync(file)) return ""
  const text = fs.readFileSync(file, "utf8")
  const lines = text.split(/\r?\n/)
  const start = lines.findIndex((l) => new RegExp(`^#+\\s*v?${ver.replace(/\./g, "\\.")}\\b`).test(l))
  if (start < 0) return ""
  let end = lines.length
  for (let i = start + 1; i < lines.length; i++) {
    if (/^#{1,2}\s*v?\d+\.\d+\.\d+/.test(lines[i])) {
      end = i
      break
    }
  }
  return lines.slice(start, end).join("\n").trim()
}

async function main() {
let body = section(NOTES, VERSION)
if (!body) {
  body = `## v${VERSION}\n\n详见 [RELEASE_NOTES.md](https://github.com/${OWNER}/${REPO}/blob/main/RELEASE_NOTES.md)。\n`
}
// release 正文里的一级标题降为二级，避免和页面标题冲突
body = body.replace(/^#\s+/, "## ")

// ---------- 附件 ----------
const assets = [
  path.join(DIST, `billiards-cn-v${VERSION}.apk`),
  path.join(DIST, `release-v${VERSION}.zip`),
].filter((p) => {
  if (!fs.existsSync(p)) {
    console.warn(`· 附件缺失，跳过：${p}`)
    return false
  }
  return true
})
if (!assets.length) {
  console.error("没有任何附件可上传")
  process.exit(1)
}

if (DRY) {
  console.log(`[dry] tag=${TAG}  name=奥特曼的台球 ${TAG}`)
  console.log(`[dry] 正文 ${body.length} 字符：`)
  console.log(body.split("\n").slice(0, 12).map((l) => "  | " + l).join("\n"))
  console.log("[dry] 附件：")
  for (const a of assets) console.log(`  ${path.basename(a)}  ${(fs.statSync(a).size / 1048576).toFixed(2)}MB`)
  process.exit(0)
}

// ---------- 已有 release？ ----------
let release = null
try {
  release = await api("GET", `/repos/${OWNER}/${REPO}/releases/tags/${TAG}`)
} catch {
  release = null
}

if (release && !UPDATE) {
  console.error(`Release ${TAG} 已存在：${release.html_url}`)
  console.error("如需覆盖附件，加 --update；如需新版本，请先 bump 版本号。")
  process.exit(1)
}

if (!release) {
  release = await api("POST", `/repos/${OWNER}/${REPO}/releases`, {
    tag_name: TAG,
    target_commitish: "main",
    name: `奥特曼的台球 ${TAG}`,
    body,
    draft: false,
    prerelease: false,
  })
  console.log(`✓ 已创建 Release ${TAG}`)
} else {
  console.log(`· Release ${TAG} 已存在，更新正文`)
  release = await api("PATCH", `/repos/${OWNER}/${REPO}/releases/${release.id}`, { body })
}

// ---------- 上传附件 ----------
function upload(file) {
  const name = path.basename(file)
  const size = fs.statSync(file).size
  // 同名附件先删（--update 场景）
  const exist = (release.assets || []).find((a) => a.name === name)
  if (exist) {
    console.log(`· 删除旧附件 ${name}`)
    execSync(
      `curl -sS -X DELETE -H "Authorization: Bearer $GH_TOKEN" -H "Accept: application/vnd.github+json" ` +
        `"https://api.github.com/repos/${OWNER}/${REPO}/releases/assets/${exist.id}"`,
      { env: { ...process.env, GH_TOKEN: TOKEN }, stdio: ["ignore", "pipe", "ignore"] }
    )
  }
  console.log(`↑ 上传 ${name}（${(size / 1048576).toFixed(2)} MB）…`)
  const out = execSync(
    `curl -sS --max-time 1200 -X POST ` +
      `-H "Authorization: Bearer $GH_TOKEN" ` +
      `-H "Content-Type: application/octet-stream" ` +
      `-H "Accept: application/vnd.github+json" ` +
      `--data-binary @"${file}" ` +
      `"https://uploads.github.com/repos/${OWNER}/${REPO}/releases/${release.id}/assets?name=${encodeURIComponent(name)}"`,
    {
      env: { ...process.env, GH_TOKEN: TOKEN },
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
      stdio: ["ignore", "pipe", "inherit"],
    }
  )
  let res
  try {
    res = JSON.parse(out)
  } catch {
    throw new Error(`上传返回非 JSON：${out.slice(0, 300)}`)
  }
  if (!res.id) throw new Error(`上传失败：${JSON.stringify(res).slice(0, 300)}`)
  if (res.size !== size) throw new Error(`上传后大小不符：远端 ${res.size}，本地 ${size}`)
  console.log(`  ✓ ${name} ${(res.size / 1048576).toFixed(2)} MB`)
}

for (const f of assets) upload(f)

const final = await api("GET", `/repos/${OWNER}/${REPO}/releases/tags/${TAG}`)
console.log("\n----------------------------------------")
console.log(`Release：${final.html_url}`)
console.log(`附件 ${final.assets.length} 个：`)
for (const a of final.assets) console.log(`  ${a.name}  ${(a.size / 1048576).toFixed(2)}MB`)
}

main().catch((e) => {
  console.error("失败：" + (e && e.message ? e.message : e))
  process.exit(1)
})
