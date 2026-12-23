#!/usr/bin/env node
/**
 * v2.4.6：压缩 dist/three.standalone.js（菜单 3D 预览用的 three r185 单文件包）。
 * 原始 2.0MB → 约 0.71MB；导出键与 REVISION 不变。
 * 仅在更新 three.standalone.js 源文件后手动跑一次：node tools/publish/minify-three.js
 */
"use strict"
const fs = require("node:fs")
const path = require("node:path")
const { minify } = require("terser")

const FILE = path.join(__dirname, "../../dist/three.standalone.js")

;(async () => {
  const src = fs.readFileSync(FILE, "utf8")
  const result = await minify(src, {
    compress: { passes: 2 },
    mangle: true,
    format: { comments: /^!|@license|@preserve/ },
  })
  if (!result.code || result.code.length > src.length) {
    throw new Error("minify 失败或体积未减小")
  }
  fs.writeFileSync(FILE, result.code)
  console.log(`${(src.length / 1048576).toFixed(2)}MB → ${(result.code.length / 1048576).toFixed(2)}MB  ${FILE}`)
})().catch((e) => { console.error(e); process.exit(1) })
