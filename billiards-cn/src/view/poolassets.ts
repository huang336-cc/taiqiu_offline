/**
 * v1.7.0：外部「台球房资源包」接入层。
 *
 * ## 来源
 *
 * 用户用 Blender 4.2 生成的资源包（pool_assets v1.0），按本工程源码参数
 * 建模：玩区 2.8165×1.3755（= R×43 × R×21）、球半径 0.03275、台面 z=0、
 * 地面 z=−0.80、Z-up、6 袋口按游戏物理半径（角 88mm / 中 58mm）。
 *
 * ## 关键约定（与旧 GLTF 完全不同，踩了就错）
 *
 * 1. **米制真尺寸 → 缩放必须是 1**。工程原有的 `importGltf()` 会把模型乘
 *    `R/0.5 = 0.0655`（旧 p8.min.gltf 是「0.5 单位 = 球半径」的老坐标）。
 *    新资源若走那条路会缩成 6.5%，所以这里用**独立的 GLTFLoader**，
 *    `scale.setScalar(1)`。
 * 2. **材质名固定**：cloth / cushion / wood / diamond / pocket / leg / brass /
 *    black_rubber。换肤就是给前四个写 `material.color`（贴图是中性明度图，
 *    颜色由运行时乘入）。
 * 3. 球贴图是 1024×512 等距圆柱投影，`textures/ball_00..15.png`；
 *    00 是母球（带红点训练球）—— 本工程母球**保持纯白**（v1.3.85 玩家反馈
 *    「母球长红斑」，不能用带点贴图）。
 *
 * ## 为什么要按材质合并
 *
 * pool_table.glb 是 74 个 primitive、pool_room.glb 是 224 个 —— 直接挂进
 * 场景就是 74/224 个 draw call（旧 p8 桌只有 7 个）。这里按材质合并几何，
 * 桌面降到材质数（8），房间降到材质数（143，仍偏高，见 loadPoolRoom 注释）。
 *
 * 按职责拆分为 ./pool/*，本文件保留对外入口，导出面与拆分前完全一致。
 */

export { loadPoolCue, loadPoolTable, applyPoolTableSkin } from "./pool/table"
export { getBallTexture, createPoolBallMaterial } from "./pool/ball"
export { loadPoolRoom } from "./pool/room"
export { mergeByMaterial } from "./pool/gltf-kit"
export { applyRealTableSkin, loadRealCn8Table } from "./pool/cn8-table"
export { loadSnookerTable } from "./pool/snooker-table"
export { loadPoolEnvironment } from "./pool/environment"
