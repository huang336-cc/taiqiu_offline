const fs = require("node:fs")
const path = require("node:path")
const webpack = require("webpack")
const TerserPlugin = require("terser-webpack-plugin")
const { syncAssets } = require("./tools/publish/sync-assets")

/** v2.6.0：编译期生成构建版本号（YYMMDD.HH），不改写受控源码 */
function buildVersion() {
  const d = new Date()
  const p = (n) => String(n).padStart(2, "0")
  return `${String(d.getFullYear()).slice(-2)}${p(d.getMonth() + 1)}${p(d.getDate())}.${p(d.getHours())}`
}

/** v2.4.7：每次编译前把 dist/*.html 的本地 JS/CSS 缓存参数同步为当前版本。 */
class SyncAssetsPlugin {
  apply(compiler) {
    compiler.hooks.beforeCompile.tap("SyncAssetsPlugin", () => {
      const changed = syncAssets()
      if (changed.length) console.log("[sync-assets] 已同步缓存参数：", changed.join(", "))
    })
  }
}

/** v2.6.0：与 __BUILD_VERSION__ 同源写出 dist/version.json，供发布技能读取构建戳 */
const BUILD_VERSION = buildVersion()
class VersionJsonPlugin {
  apply(compiler) {
    compiler.hooks.afterEmit.tap("VersionJsonPlugin", () => {
      const out = path.resolve(__dirname, "dist", "version.json")
      fs.writeFileSync(out, JSON.stringify({ version: BUILD_VERSION }, null, 2) + "\n")
    })
  }
}
module.exports = {
  // 离线单机版只需要主游戏入口，其余诊断/图解页面已移除
  entry: {
    index: "./src/index.ts",
    // v2.6.0：菜单 3D 预览统一复用主包 three（不再加载 three.standalone.js）
    three_global: "./src/three-global.ts",
    // v2.6.0：共享前端模块纳入 webpack 多入口（源码在 src/legacy，产物输出到 dist/js）
    "js/i18n": "./src/legacy/i18n.js",
    "js/settings-shared": "./src/legacy/settings-shared.js",
    "js/a11y": "./src/legacy/a11y.js",
    // v2.6.2：历史手写页面脚本全部纳入 webpack 多入口，不再游离于构建体系之外
    "menu-cn": "./src/legacy/menu-cn.js",
    "help-cn": "./src/legacy/help-cn.js",
    "back-confirm-cn": "./src/legacy/back-confirm-cn.js",
    "ota-ui": "./src/legacy/ota-ui.js",
    "changelog-app": "./src/legacy/changelog-app.js",
    "cue-preview-3d": "./src/legacy/cue-preview-3d.js",
    "skin-preview-3d": "./src/legacy/skin-preview-3d.js",
    "js/home-v2": "./src/legacy/home-v2.js",
    "js/landscape-tip": "./src/legacy/landscape-tip.js",
  },
  module: {
    rules: [
      {
        use: {
          loader: "swc-loader",
          options: {
            jsc: {
              parser: {
                syntax: "typescript",
                tsx: false,
              },
            },
            env: {
              targets: {
                ios: "12",
              },
            },
          },
        },
        exclude: /node_modules\/(?!(three|jsoncrush))/,
      },
    ],
  },
  resolve: {
    extensions: [".ts", ".js"],
  },
  devServer: {
    static: {
      directory: path.join(__dirname, "dist"),
    },
    allowedHosts: [".gitpod.io"],
    host: "localhost",
    compress: true,
    port: 8080,
    client: {
      progress: true,
    },
  },
  performance: { hints: false },
  mode: "production",
  plugins: [
    new SyncAssetsPlugin(),
    new webpack.DefinePlugin({ __BUILD_VERSION__: JSON.stringify(BUILD_VERSION) }),
    new VersionJsonPlugin(),
  ],
  optimization: {
    minimize: true,
    minimizer: [
      new TerserPlugin({
        minify: TerserPlugin.swcMinify,
        extractComments: false,
        terserOptions: {
          compress: {
            unused: true,
            dead_code: true,
          },
          mangle: {
            keepClassNames: true,
            keepFnNames: true,
          },
          safari10: true,
        },
      }),
    ],
    usedExports: true,
    sideEffects: true,
    innerGraph: true,
    splitChunks: {
      cacheGroups: {
        three_core: {
          test: /[\\/]node_modules[\\/]three[\\/]build[\\/]three\.core\.js/,
          name: "three_core",
          chunks: (chunk) => chunk.name !== "worker",
          priority: 30,
        },
        three_module: {
          test: /[\\/]node_modules[\\/]three[\\/]build[\\/]three\.module\.js/,
          name: "three_module",
          chunks: (chunk) => chunk.name !== "worker",
          priority: 30,
        },
        three_examples: {
          test: /[\\/]node_modules[\\/]three[\\/]examples[\\/]jsm[\\/]/,
          name: "three_examples",
          chunks: (chunk) => chunk.name !== "worker",
          priority: 30,
        },
      },
    },
    moduleIds: "named",
  },
  stats: {
    errorDetails: true,
  },
  cache: {
    type: "filesystem",
  },
}
