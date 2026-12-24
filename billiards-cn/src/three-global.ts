/**
 * v2.6.0：菜单 3D 预览的 three.js 统一入口。
 * 将 webpack 共享块中的 three 与 examples 模块挂到 window.THREE，
 * 使 cue-preview-3d.js / skin-preview-3d.js 复用游戏主包同一份 three，
 * 彻底移除重复的 three.standalone.js（740KB）。
 */
import * as THREE from "three"
import * as BufferGeometryUtils from "three/examples/jsm/utils/BufferGeometryUtils.js"
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js"

const g = globalThis as unknown as { THREE?: unknown }
g.THREE = Object.assign({}, THREE, { BufferGeometryUtils, GLTFLoader })
