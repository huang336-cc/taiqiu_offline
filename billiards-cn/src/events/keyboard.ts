/**
 * v2.6.0：兼容重导出。
 * 本模块原导出 Keyboard，实际负责画布拖拽瞄准 / 贴边自转 / 缩放手势，
 * 已按真实职责重命名为 PointerDragInput 并拆出 edgeSpin：
 *   - src/events/pointerdrag.ts（PointerDragInput）
 *   - src/events/edgespin.ts（EdgeSpinController）
 *   - src/events/gesture-config.ts（手势灵敏度统一配置）
 */
export { PointerDragInput as Keyboard, PointerDragInput } from "./pointerdrag"
