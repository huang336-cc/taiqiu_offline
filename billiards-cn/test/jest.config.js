/** Jest 配置（P2 质量基建）：TypeScript 用 @swc/jest，DOM 用 jsdom。 */
/** @type {import('jest').Config} */
module.exports = {
  rootDir: "..",
  testEnvironment: "jsdom",
  testMatch: ["<rootDir>/test/**/*.test.[jt]s"],
  transform: {
    "^.+\\.tsx?$": [
      "@swc/jest",
      {
        jsc: {
          parser: { syntax: "typescript", tsx: false },
          target: "es2021",
        },
        module: { type: "commonjs" },
      },
    ],
  },
  moduleFileExtensions: ["ts", "tsx", "js", "json"],
  moduleNameMapper: {
    "^three/examples/jsm/.*$": "<rootDir>/test/three-jsm-stub.js",
  },
  clearMocks: true,
}
