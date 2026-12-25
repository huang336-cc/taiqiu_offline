/**
 * Jest 中 three/examples/jsm/* 为原生 ESM，@swc/jest 默认不转译 node_modules。
 * 纯函数单测不会真的加载 GLB / 几何插件，这里提供惰性桩以打通 import 链。
 */
module.exports = new Proxy(
  {},
  {
    get(_t, name) {
      if (name === "__esModule") return true
      return class JsmStub {
        setMeshoptDecoder() {}
        setDRACOLoader() {}
        setKTX2Loader() {}
        loadAsync() { return Promise.resolve({ scene: {}, animations: [] }) }
      }
    },
  }
)
