#!/usr/bin/env node
/**
 * v2.6.0：只把构建版本号写入 dist/version.json（构建产物），
 * 不再改写受版本控制的 src/utils/version.ts。
 * 实际编译版本号由 webpack.config.js 的 DefinePlugin 注入。
 */
const fs = require("node:fs")
const path = require("node:path")

const d = new Date()
const p = (n) => String(n).padStart(2, "0")
const version = `${String(d.getFullYear()).slice(-2)}${p(d.getMonth() + 1)}${p(d.getDate())}.${p(d.getHours())}`
const dist = path.resolve(__dirname, "../../dist")
fs.writeFileSync(path.join(dist, "version.json"), JSON.stringify({ version }, null, 2) + "\n")
console.log("构建版本号已写入 dist/version.json:", version)
