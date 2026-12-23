#!/usr/bin/env node
/**
 * tools/harness 转正入口（v2.4.7，P2 质量基建）
 *
 * 过去 tools/harness/ 下有 45 个历史探针，散落且部分引用过期的
 * /root/.codebuddy 临时路径，无法作为稳定的回归门禁。
 * 这里挑出**纯 Node 侧、确定性可复跑**的核心探针编成回归套件：
 *   envcheck.ts      环境场景几何完整性
 *   lanhandshake.ts  局域网 WebSocket 握手端到端
 *   botcheck.ts      专业 AI 进球/犯规/摔袋统计（24 局）
 *   kickaudit.ts     专业 AI 解球首撞合法率与力度（6 局）
 *   foulaudit.ts     专业 AI 犯规归因统计（10 局）
 *   proendgame.ts    8 球专业 AI 终局不得防守空转（用户实录 3 局面）
 *   proposition.ts   8 球专业 AI 下一杆叫位 / K 球衔接（20 个聚堆局面）
 *
 * 用法：
 *   npm run harness            # 跑回归套件
 *   npm run harness:list       # 列出全部历史探针（含浏览器/一次性诊断）
 *   node tools/harness/run.js envcheck.ts lanhandshake.ts  # 指定子集
 *
 * 依赖 `npx --no-install tsx`（已在环境缓存中；首次新环境用 `npm i -D tsx`）。
 */
"use strict"

const fs = require("node:fs")
const path = require("node:path")
const { spawnSync } = require("node:child_process")

const HERE = __dirname
const SUITE = [
  { name: "envcheck.ts", args: [] },
  { name: "lanhandshake.ts", args: [] },
  { name: "botcheck.ts", args: ["24"] },
  { name: "kickaudit.ts", args: ["6"] },
  { name: "foulaudit.ts", args: ["10"] },
  { name: "proendgame.ts", args: [] },
  { name: "proposition.ts", args: [] },
]

const argv = process.argv.slice(2)
if (argv.includes("--list") || argv.includes("-l")) {
  const all = fs.readdirSync(HERE).filter((f) => /\.(ts|js)$/.test(f)).sort()
  console.log(`tools/harness 共 ${all.length} 个探针；回归套件包含 ${SUITE.length} 个：`)
  for (const s of SUITE) console.log(`  ✓ ${s.name}${s.args.length ? " " + s.args.join(" ") : ""}`)
  console.log("其余为一次性/浏览器/服务端诊断探针，按需手动运行：")
  for (const f of all) if (!SUITE.some((s) => s.name === f)) console.log(`  - ${f}`)
  process.exit(0)
}

let suite = SUITE
if (argv.length) {
  suite = argv.map((name) => ({ name: path.basename(name), args: [] }))
}

let failed = 0
for (const item of suite) {
  const file = path.join(HERE, item.name)
  if (!fs.existsSync(file)) {
    console.error(`✗ 找不到探针：${item.name}`)
    failed++
    continue
  }
  const cmd = "npx"
  const args = ["--no-install", "tsx", file, ...item.args]
  console.log(`\n▶ ${item.name}${item.args.length ? " " + item.args.join(" ") : ""}`)
  const r = spawnSync(cmd, args, { stdio: "inherit", cwd: path.resolve(HERE, "../..") })
  if (r.status !== 0) {
    console.error(`✗ ${item.name} 失败（退出码 ${r.status}）`)
    failed++
  } else {
    console.log(`✓ ${item.name} 通过`)
  }
}
console.log(`\n回归套件：${suite.length - failed}/${suite.length} 通过`)
process.exit(failed ? 1 : 0)
