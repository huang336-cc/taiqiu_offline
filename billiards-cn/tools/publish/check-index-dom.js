#!/usr/bin/env node
/**
 * 发布页结构门禁（v1.18.19）。
 *
 * 背景：2026-11-27 线上发布页整页黑屏。根因是 index.html 里有 3 处
 * `</ul></div></p></div>` 的坏闭合，多出来的 `</div>` 把 .wrap 提前关掉，
 * 后面 60 多张更新要点卡片全被浏览器提到 body 下，body 又是 flex row，
 * 于是内容横向铺开 6000px，.wrap 被挤到 x=-2817，屏幕上什么都不剩。
 *
 * 这个脚本只做一件事：解析 index.html 的标签栈，断言
 *   1) 所有 <div class="card"> 都在 .wrap 内（没有卡片跑到 wrap 外面）；
 *   2) 不存在 `</div></p>` 这种错位闭合；
 *   3) <div> 开闭数量相等。
 * 不通过就 exit 1，让发布中止。
 *
 * 用法：node check-index-dom.js [--file=dist/index.html]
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

const FILE = String(arg("file", "/workspace/dev/source/billiards-cn/dist/index.html"))
const html = fs.readFileSync(FILE, "utf8")

// 去掉注释、script、style，避免其中的 "<" 干扰标签解析
const clean = html
  .replace(/<!--[\s\S]*?-->/g, "")
  .replace(/<script\b[\s\S]*?<\/script>/gi, "")
  .replace(/<style\b[\s\S]*?<\/style>/gi, "")

const VOID = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input",
  "link", "meta", "param", "source", "track", "wbr",
])

const stack = []
const problems = []
let wrapSeen = 0
let wrapClosedAt = null
let cardsTotal = 0
let cardsOutside = 0
let divOpen = 0
let divClose = 0

const tagRe = /<(\/?)([a-zA-Z][\w-]*)([^>]*?)(\/?)>/g
let m
while ((m = tagRe.exec(clean))) {
  const closing = m[1] === "/"
  const tag = m[2].toLowerCase()
  const attrs = m[3] || ""
  const selfClose = m[4] === "/"
  if (VOID.has(tag) || selfClose) continue

  if (tag === "div") {
    if (closing) {
      divClose++
      if (!stack.length) {
        problems.push("多余的 </div>（栈已空）")
        continue
      }
      const top = stack.pop()
      if (top.cls === "wrap" && wrapClosedAt === null) wrapClosedAt = divClose
    } else {
      divOpen++
      const cm = attrs.match(/class\s*=\s*"([^"]*)"/i) || attrs.match(/class\s*=\s*'([^']*)'/i)
      const cls = cm ? cm[1].trim() : ""
      if (cls.split(/\s+/).includes("wrap")) wrapSeen++
      if (cls.split(/\s+/).includes("card")) {
        cardsTotal++
        const inWrap = stack.some((s) => s.cls && s.cls.split(/\s+/).includes("wrap"))
        if (!inWrap) cardsOutside++
      }
      stack.push({ tag, cls })
    }
  } else {
    if (closing) {
      // 只维护非 div 的栈，用于还原嵌套；找不到就忽略（宽松处理历史脏标签）
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].tag === tag) {
          stack.splice(i, 1)
          break
        }
      }
    } else {
      stack.push({ tag, cls: "" })
    }
  }
}

if (/<\/div>\s*<\/p>/.test(clean)) problems.push("存在 `</div></p>` 错位闭合")
if (/<p>\s*<\/p>/.test(clean) && cardsOutside) problems.push("存在空 <p> 且卡片外溢，疑似结构被改坏")
if (wrapSeen === 0) problems.push("找不到 .wrap 容器")
if (wrapSeen > 1) problems.push(`.wrap 出现 ${wrapSeen} 次（应为 1）`)
if (cardsOutside > 0) problems.push(`${cardsOutside}/${cardsTotal} 张卡片跑到了 .wrap 外面`)
if (divOpen !== divClose) problems.push(`<div> 开合不等：开 ${divOpen} 关 ${divClose}`)
if (stack.length) problems.push(`仍有 ${stack.length} 个标签未闭合`)

if (problems.length) {
  console.error("✗ 发布页结构检查未通过（会导致黑屏）：")
  for (const p of problems) console.error("  · " + p)
  process.exit(1)
}

console.log(
  `✓ 发布页结构正常：.wrap 唯一，${cardsTotal} 张卡片全部在容体内，` +
    `<div> ${divOpen}/${divClose} 开合一致`
)
