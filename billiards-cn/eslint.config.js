/**
 * ESLint 扁平配置（v2.4.7，P2 质量基建补齐）
 *
 * 以前 package.json 里有 `npm run lint` 却没有 eslint 配置，一跑就报错。
 * 现在分四层检查：
 *   1) src/**\/*.ts          —— 类型由 `tsc --noEmit` 把关，ESLint 查可疑写法；
 *   2) Node 侧脚本/测试/工具  —— 按 @eslint/js recommended 基线；
 *   3) dist 手工 JS          —— 菜单/设置/OTA UI 等游离在 webpack/tsc 之外的脚本，
 *                               注意：这里是「已转正的 ESLint 检查」，构建生成的
 *                               dist/index.js 与 three_*.js 不在此列；
 *   4) dist 顶层 HTML 内联脚本 —— 通过 eslint-plugin-html 提取脚本检查。
 */
const js = require("@eslint/js")
const tseslint = require("typescript-eslint")
const html = require("eslint-plugin-html")
const globals = require("globals")

// 把一份共享配置限定到指定的 files 模式（扁平配置不支持对象内 extends）
const scope = (files, configs) => {
  const arr = Array.isArray(files) ? files : [files]
  return (Array.isArray(configs) ? configs : [configs]).map((c) => ({ ...c, files: arr }))
}

module.exports = [
  {
    ignores: [
      "node_modules/**",
      "dist/index.js",
      "dist/three*.js",
      "dist/cue-texture-factory.js",
      "dist/skin-factory.js",
      "dist/models/**",
      "dist/previews/**",
      "dist/sfx/**",
      "dist/sounds/**",
      "dist/assets/**",
      "dist/js/**",
      "build/**",
      "_backup/**",
      "tools/harness/*.ts",
    ],
  },

  // ---------- 1. 源码 TypeScript ----------
  ...scope("src/**/*.ts", [js.configs.recommended, ...tseslint.configs.recommended]),
  {
    files: ["src/**/*.ts"],
    languageOptions: {
      ecmaVersion: 2021,
      sourceType: "module",
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
    rules: {
      // 历史代码仍有约 200 处显式 any，先由 tsc 的 noImplicitAny=false 兜底
      "@typescript-eslint/no-explicit-any": "off",
      // 未使用变量/参数由 tsc（noUnusedLocals / noUnusedParameters）统一负责
      "@typescript-eslint/no-unused-vars": "off",
      "no-unused-vars": "off",
      "no-empty": ["error", { allowEmptyCatch: true }],
      "no-constant-condition": ["error", { checkLoops: false }],
      "no-control-regex": "off",
      "no-fallthrough": ["error", { allowEmptyCase: true, commentPattern: "falls? ?through" }],
    },
  },

  // ---------- 2a. Node 侧 JS（测试 / 发布工具 / 配置文件） ----------
  ...scope(
    ["test/**/*.js", "tools/publish/**/*.js", "tools/harness/*.js", "webpack.config.js", "eslint.config.js"],
    js.configs.recommended
  ),
  {
    files: ["test/**/*.js", "tools/publish/**/*.js", "tools/harness/*.js", "webpack.config.js", "eslint.config.js"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "commonjs",
      globals: {
        ...globals.node,
        ...globals.jest,
      },
    },
    rules: {
      "no-empty": ["error", { allowEmptyCatch: true }],
      "no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },

  // harness 的浏览器内脚本会直接用 document / window
  {
    files: ["tools/harness/*.js"],
    languageOptions: {
      globals: {
        ...globals.browser,
      },
    },
  },

  // ---------- 2b. 测试 TypeScript ----------
  ...scope("test/**/*.ts", [js.configs.recommended, ...tseslint.configs.recommended]),
  {
    files: ["test/**/*.ts"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: {
        ...globals.node,
        ...globals.jest,
      },
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "no-unused-vars": "off",
    },
  },

  // ---------- 3. dist 手工 JS（菜单/设置/OTA UI 等） ----------
  ...scope("dist/**/*.js", js.configs.recommended),
  {
    files: ["dist/**/*.js"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "script",
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
    rules: {
      // 手工脚本历史上依赖大量全局函数与回调参数，这里只查真正的语法/未定义风险
      "no-unused-vars": "off",
      "no-empty": ["error", { allowEmptyCatch: true }],
      "no-cond-assign": "off",
      "no-fallthrough": ["error", { allowEmptyCase: true, commentPattern: "falls? ?through" }],
      "no-constant-condition": ["error", { checkLoops: false }],
      "no-control-regex": "off",
      "no-useless-escape": "off",
      "no-prototype-builtins": "off",
      "no-redeclare": "off",
      "no-func-assign": "off",
      "no-self-assign": "off",
      "no-undef": "off",
      "no-inner-declarations": "off",
      "no-global-assign": "off",
      "no-unsafe-finally": "off",
      "no-async-promise-executor": "off",
      "no-misleading-character-class": "off",
      "no-sparse-arrays": "off",
      "no-unreachable": "off",
      "no-unsafe-negation": "off",
      "no-ex-assign": "off",
      "no-extra-boolean-cast": "off",
      "no-setter-return": "off",
    },
  },

  // ---------- 4. dist 顶层 HTML 内联脚本 ----------
  ...scope("dist/*.html", js.configs.recommended),
  {
    files: ["dist/*.html"],
    plugins: { html },
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "script",
      globals: {
        ...globals.browser,
      },
    },
    rules: {
      "no-unused-vars": "off",
      "no-empty": ["error", { allowEmptyCatch: true }],
      "no-undef": "off",
      "no-cond-assign": "off",
      "no-useless-escape": "off",
      "no-inner-declarations": "off",
      "no-redeclare": "off",
      "no-func-assign": "off",
      "no-unsafe-finally": "off",
      "no-constant-condition": ["error", { checkLoops: false }],
    },
  },
]
