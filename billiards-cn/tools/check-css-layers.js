#!/usr/bin/env node
/**
 * v2.6.0：样式分层门禁。
 * 明确「L1 基础/组件 → L2 tokens → L3 主题覆盖 → L4 无障碍基线」四层顺序，
 * 防止新增 <link> 插错位置造成「某主题没覆盖到」或焦点环/动效兜底失效。
 */
const fs = require("fs")
const path = require("path")

const root = path.resolve(__dirname, "..")
const LAYERS = {
  L1_base: [
    "fonts.css", "index.css", "aiminputs.css", "powerinput.css", "notification.css",
    "chat.css", "menu.css", "wood.css", "ingame-cn.css", "bottombar-v2.css",
    "training.css", "scoreboard-v2.css", "replay-seek.css", "replay-playlist.css",
    "ball-colors.css", "tray.css",
    "menu-cn-base.css", "menu-cn-cue-preview.css", "menu-cn-layout.css", "menu-cn-controls.css", "menu-cn-changelog-replay.css", "menu-cn-replay.css", "menu-cn-replay-lan.css", "menu-cn-settings.css",
    "home-redesign.css", "help-cn.css",
  ],
  L2_tokens: ["theme-tokens.css"],
  L3_theme: [
    "ui-theme-pages.css", "ui-theme-play.css", "ui-theme-help.css",
    "theme-shape.css", "theme-ornament.css", "theme-texture.css",
    "theme-deep.css", "theme-play-deep.css", "theme-scoreboard.css", "control-scheme.css",
    "home-v2-tokens.css", "home-v2-shell.css", "home-v2-art.css", "home-v2-cards.css", "home-v2-options.css", "home-v2-score.css", "home-v2-result.css", "home-v2-dock.css", "home-v2-sheet.css", "home-v2-overrides.css",
  ],
  L4_a11y: ["a11y.css"],
}
const layerOf = new Map()
for (const [layer, files] of Object.entries(LAYERS)) {
  for (const f of files) layerOf.set(f, layer)
}

const pages = ["dist/menu.html", "dist/play.html", "dist/help.html"]
const failures = []
for (const rel of pages) {
  const html = fs.readFileSync(path.join(root, rel), "utf8")
  const sheets = [...html.matchAll(/<link[^>]+rel=["']stylesheet["'][^>]+href=["']css\/([^?"']+)/g)].map((m) => m[1])
  const order = sheets.map((f) => layerOf.get(f) ?? "UNKNOWN")
  console.log(`  ${rel}: ${sheets.length} 个样式表，层级 ${[...new Set(order)].join(" → ")}`)
  if (!order.includes("L2_tokens")) failures.push(`${rel} 缺少 theme-tokens.css（L2）`)
  if (sheets[sheets.length - 1] !== "a11y.css") failures.push(`${rel} 的 a11y.css 必须是最后一个样式表`)
  const firstTokens = sheets.indexOf("theme-tokens.css")
  for (let i = firstTokens + 1; i < sheets.length; i++) {
    if (layerOf.get(sheets[i]) === "L1_base") {
      failures.push(`${rel} 的 L1 基础层 ${sheets[i]} 出现在 L2 tokens 之后`)
    }
  }
  for (let i = 0; i < firstTokens; i++) {
    if (layerOf.get(sheets[i]) === "L3_theme") {
      failures.push(`${rel} 的 L3 主题层 ${sheets[i]} 出现在 L2 tokens 之前`)
    }
  }
  for (let i = 0; i < sheets.length; i++) {
    if (!layerOf.has(sheets[i])) failures.push(`${rel} 的 ${sheets[i]} 未归入任何层级（请补入 LAYERS）`)
  }
}
if (failures.length) {
  for (const f of failures) console.error("  ✗ " + f)
  process.exit(1)
}
console.log("✓ 样式分层顺序校验通过（L1 基础/组件 → L2 tokens → L3 主题覆盖 → L4 无障碍基线）")
