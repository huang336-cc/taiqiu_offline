/**
 * v2.6.0：构建版本号由 webpack DefinePlugin 在编译时注入 __BUILD_VERSION__，
 * 不再由 npm run version-gen 改写受版本控制的源码。
 * 非 webpack 环境（jest / 独立 TS 运行）下回退为 "dev"。
 */
declare const __BUILD_VERSION__: string | undefined

export const VERSION: string =
  typeof __BUILD_VERSION__ !== "undefined" && __BUILD_VERSION__
    ? __BUILD_VERSION__
    : "dev"
