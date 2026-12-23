#!/usr/bin/env node
/**
 * [已废弃 · 转发器] 变更履历唯一入口已迁移到 changelog-builder。
 *
 * 历史上本脚本存在退化分支：body 里没有 <li> 时整段写成裸 <p>，导致
 * v1.18.10 等 12 条履历塌缩、发布页出现 <p><p>…</p></p> 无效嵌套，
 * 且本脚本不带 verify 门禁。用户已多次反馈「变更履历格式错误」。
 *
 * 现在无论谁调用本路径，都强制转发到 changelog-builder 的合规脚本：
 *   - 游戏内 / 发布页恒为 <ul><li>
 *   - 写完自动跑 verify-changelog.js，不合规即回滚并失败退出
 *
 * 参数（--version / --body / --dist / --date）原样透传，调用方无需改命令。
 */
"use strict"

const { spawnSync } = require("node:child_process")
const path = require("node:path")

const TARGET = path.resolve(__dirname, "../../changelog-builder/scripts/add-changelog.js")
const args = process.argv.slice(2)

console.warn("[taiqiu-release] add-changelog.js 已废弃，自动转发到 changelog-builder（强制 <ul><li> + verify 门禁）。")

const r = spawnSync(process.execPath, [TARGET, ...args], { stdio: "inherit" })
if (r.error) {
  console.error("转发失败：" + r.error.message)
  process.exit(2)
}
process.exit(r.status === null ? 1 : r.status)
