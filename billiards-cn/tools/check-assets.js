#!/usr/bin/env node
/**
 * v2.6.0：产物体积与资源门禁。
 * 1. 所有 models/pool/*.glb 必须已用 EXT_meshopt_compression 压缩；
 * 2. three 只允许保留一份（webpack 共享块），不得再出现 three.standalone.js；
 * 3. 发布/展示文件（index.html、changelog*、previews/）不进 OTA 基线；
 * 4. 打印模型体积与纹理尺寸分布，作为进一步压缩的评估依据。
 */
const fs = require("fs")
const path = require("path")

const root = path.resolve(__dirname, "..")
const dist = path.join(root, "dist")
const failures = []
let totalGlb = 0

function glbJson(file) {
  const fd = fs.openSync(file, "r")
  try {
    const hdr = Buffer.alloc(12)
    fs.readSync(fd, hdr, 0, 12, 0)
    if (hdr.toString("ascii", 0, 4) !== "glTF") throw new Error("bad glb magic")
    const chunk = Buffer.alloc(8)
    fs.readSync(fd, chunk, 0, 8, 12)
    const jlen = chunk.readUInt32LE(0)
    const buf = Buffer.alloc(jlen)
    fs.readSync(fd, buf, 0, jlen, 20)
    return JSON.parse(buf.toString("utf8"))
  } finally {
    fs.closeSync(fd)
  }
}

const poolDir = path.join(dist, "models/pool")
if (fs.existsSync(poolDir)) {
  const files = fs.readdirSync(poolDir).filter((f) => f.endsWith(".glb")).sort()
  for (const f of files) {
    const full = path.join(poolDir, f)
    const size = fs.statSync(full).size
    totalGlb += size
    const json = glbJson(full)
    const exts = json.extensionsUsed || []
    if (!exts.includes("EXT_meshopt_compression")) {
      failures.push(`${f} 未使用 meshopt 压缩（请运行 npm run models:compress）`)
    }
    console.log(`  ${f.padEnd(28)} ${(size / 1024).toFixed(0).padStart(5)}KB  imgs=${(json.images || []).length}`)
  }
  console.log(`  模型合计 ${(totalGlb / 1048576).toFixed(2)}MB（${files.length} 个 GLB）`)
}

if (fs.existsSync(path.join(dist, "three.standalone.js"))) {
  failures.push("dist/three.standalone.js 仍存在：three 应只保留 webpack 共享块一份")
}
for (const f of ["index.js", "three_core.js", "three_module.js", "three_examples.js", "three_global.js"]) {
  if (!fs.existsSync(path.join(dist, f))) failures.push(`缺少必需脚本 ${f}`)
}

const baseFile = path.join(dist, "ota-base.json")
if (fs.existsSync(baseFile)) {
  const base = JSON.parse(fs.readFileSync(baseFile, "utf8"))
  const keys = Object.keys(base.files || {})
  const forbidden = ["index.html", "changelog.html", "changelog-full.js", "previews-compare-v1.4.4.jpg", "share-qr.png"]
  for (const k of keys) {
    if (forbidden.includes(k) || k.startsWith("previews/")) {
      failures.push(`发布/展示文件 ${k} 不应进入 OTA 基线`)
    }
  }
  console.log(`  OTA 基线 ${keys.length} 个文件，${(base.totalBytes / 1048576).toFixed(2)}MB`)
}

if (failures.length) {
  for (const f of failures) console.error("  ✗ " + f)
  process.exit(1)
}
console.log("✓ 产物门禁通过：meshopt 模型 / 单份 three / 发布页与游戏产物分离")
