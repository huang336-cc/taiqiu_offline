const path = require("node:path")

module.exports = {
  entry: path.resolve(__dirname, "entry.js"),
  output: {
    path: path.resolve(__dirname, "../../dist"),
    filename: "__gltf-test.js",
    library: { name: "__GLTF", type: "window" },
    iife: true,
  },
  externalsType: "window",
  externals: { three: "THREE" },
  resolve: { extensions: [".js"] },
  performance: { hints: false },
  mode: "production",
  cache: false,
}
