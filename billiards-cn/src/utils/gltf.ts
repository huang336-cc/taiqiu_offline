import { GLTF, GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js"
import { R } from "../model/physics/constants"

const onError = console.error

/* istanbul ignore next */
export function importGltf(path: string, ready: { (m: any): void; (arg0: GLTF): void }) {
  const loader = new GLTFLoader()
  loader.load(
    path,
    (gltf) => {
      gltf.scene.scale.set(R / 0.5, R / 0.5, R / 0.5)
      gltf.scene.matrixAutoUpdate = false
      gltf.scene.updateMatrix()
      gltf.scene.updateMatrixWorld()
      gltf.scene.name = path
      ready(gltf)
    },
    (xhr) => console.log(path + " " + xhr.loaded + " bytes loaded"),
    onError
  )
}
