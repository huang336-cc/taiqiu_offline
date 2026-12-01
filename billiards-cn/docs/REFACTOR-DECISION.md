# 代码结构优化决策记录（方案 A · 2026-11-26）

## 目标与硬约束
- 用户目标：**避免功能更新后需重装 APK**。
- 技术真相（已确认）：是否重装**只取决于 `update.json` 的 `minShell` 是否上调**，与文件行数/结构无关。
  OTA 只替换 `dist/` 前端资源；Java 编译进 dex，老壳拿不到任何 Java 改动。
- 决策：Java 壳冻结，`minShell` 维持 1.18.4；新功能一律前端实现 → 永久免重装。

## 符号依赖分析结论（tools/analyze-symbols.py）
对 22 个 >500 行 TS 文件做了顶层符号依赖分析，结论是**多数不宜按行数硬拆**：
- `camera.ts`(959) / `replay.ts`(707) / `lanrelay.ts`(1428)：单巨大 class，无顶层边界。
- `cuetexturefactory.ts`(2769) / `tableskinfactory.ts`(1678)：程序化纹理，枢纽符号
  `W`/`H`/`vBand`/`srand`/`toTexture` 被几十个函数共享，强拆=制造交叉 import。
- `sceneenvironment.ts`(3148)：室内块与户外地形块**双向依赖**（共享
  `bakeVertices`/`envMaterial`/`mergeColored`/`smoothstep` + `bakeIndoor`/`buildIndoorScene`），
  不可干净切开。
- **唯一清晰边界**：`settings.ts`(889) = 纯静态数据表 + 运行时 Settings 类，二者无耦合。

## 已执行
- `settings.ts` 拆为：`skin-catalog.ts`(534，纯数据表) + `settings.ts`(368，运行时)。
  用 `export {...} from` 重新导出，外部 import 零改动。
- 三份 `PUBLISH_RULES.md` 追加「永久免重装护栏」章节。
- 新增守护脚本 `tools/check-ota-guardrail.py`（三场景自测通过）。

## 验证闭环（每次拆源码必做）
1. `npm run dev` 构建成功；
2. `node tools/RefactorSnapshot.js dist <out.json>` 的结构性信号与基线逐字段一致（DOM/全局对象/0 错误）；
3. Java 壳哈希不变、`minShell` 不上调（护栏脚本通过）。

## 备份
`/workspace/dev/source/_backup/src-pre-refactor-20261126-172632/`（含 src + java-baseline + dist-baseline）

---

## 追加：第二轮去重（2026-11-26 · 方案 A'）

用户要求"继续优化"，确认抽取重复的 Canvas 工具。

**发现**：`newCanvas` 在 5 个 texturefactory 里各写一份、`toTexture` 在 2 处重复，
实现完全一致（典型 D-05 复制粘贴变异）。其余 >500 行文件均为内聚单类/单职责，
无额外安全边界，不强拆。

**执行**：
- 新增 `src/view/texture-canvas.ts`：`makeCanvas(w,h)` + `toTexture(cv)` 单一实现；
- 3 个带参工厂（beach/interior/court）：删本地函数 + `import { makeCanvas as newCanvas }`；
- 2 个无参工厂（cue/table）：本地 `newCanvas()` 保留一行 `return makeCanvas(W,H)` 薄封装，
  删本地 `toTexture` 改为共用 import。

**等价性证明**：逐文件 diff 确认改动仅为「加 import + 删/替换重复函数体」，
无任何调用点/算法/参数改动；`toTexture` 静态等价通过。
**验证**：webpack 成功；行为快照与最初基线逐字段一致；Java 零改动、minShell=1.18.4、
护栏自检通过 → 免重装。备份：`_backup/pre-dedup-20261126-173510/`。

---

## 追加：进入卡顿诊断 + shader 预编译预热（2026-11-26 · v1.18.7 后）

**用户报告**：刚进入游戏 / 回放时有明显卡顿（附两段录屏）。实测录屏显示进入阶段有 1.4~1.5s 深蓝转圈。

**根因（CPU 6x 剖析，决定性证据）**：进入阶段 47% 耗在 WebGL 层，非 JS：
- `WebGLUniforms` 21.5%（每帧 draw call 的 uniform 上传，持续开销）
- `getMaxAnisotropy` 13.0%（13 处纹理设 anisotropy>1，每张首传触发 `texParameterf`）
- `texSubImage2D` 纹理上传；纯 JS 地形算法仅 ~4%。
- 与项目历史注释「时间不在 JS 里」一致；真机 GPU 同步编译/上传比 headless 软件渲染慢得多。
- **排除回归**：干净 A/B 对比 v1.18.6=8383ms vs v1.18.7=7679ms（CPU 4x），新版本反略快 → 长期固有开销，非本次拆分引入。

**改动**（仅 `src/view/view.ts`）：`initialiseScene()` 后调用 `renderer.compileAsync(scene, camera)`，
用 KHR_parallel_shader_compile 让驱动在转圈期间并行编译全部静态材质；try-catch 兜底、
无扩展时 three 立即 resolve（已查证 `isReady()` 实现），零黑屏风险、不改渲染循环决策。

**验证**：
- 构建成功、类型无新增错误；行为快照与基线逐字段一致（仅版本号差异）；
- 进入对局截图台呢 92%、零黑屏、零错误（预热前后一致）→ 无回归；
- A/B：预热前后总耗时 8220→7746ms（-5.8%），WebGLUniforms 占比 20.7%→20.5%（headless 无并行扩展，收益有限）。
- **不确定性（如实标注）**：headless swiftshader 不支持 KHR_parallel_shader_compile，
  故 compileAsync 在此环境退化为同步，**真机 GPU 并行编译的收益无法在 headless 量化**。
  机制上真机（Android GPU 普遍支持该扩展）应把 shader 编译从首帧阻塞移到转圈期并行，
  但需真机复测确认绝对收益。若真机无改善，可回落「按需编译」或转而审计 13 处 anisotropy。
- Java 零改动、minShell 1.18.4、护栏通过 → 免重装。备份：`_backup/pre-shader-prewarm-20261126-185927/`。

---

## 追加：进入卡顿真机反馈修复（2026-11-26 · v1.18.9）

**用户真机反馈**：v1.18.8 的 shader 预热「没效果，回放甚至更卡了」，并给出新的具体线索。
据此立即**回滚负优化**（view.ts 的 compileAsync 预热彻底删除，回到 v1.18.7 路径），
并按用户诉求逐项修复：

1. **回放延迟启动**：根因 = `replay.ts` 的 `delay`(1000~1500ms) 字段赋值后从未被消费，
   播放器构造即 `paused=false`，container 下一帧 tick → 第一次击球与进场动画同时发生。
   修复：onFirst() 末尾先 `paused=true` 定格首帧，`setTimeout(delay)` 后 resume；
   暂停/拖动/跳进球点均 `cancelDelay()` 把播放权交还用户；cleanup 清理定时器。
2. **进度条无法拖动**：根因 = `onScrubDown` 遇 `.replay-snap` 直接 return，
   而吸附点 `::after` 热区 40×40px 在多进球点时几乎铺满 40px 高轨道 → 按哪都命中吸附点、
   拖动永不启动。修复：吸附点不阻断拖动；`scrubMoved`(>8px) 判定拖动，
   吸附点 click 仅在纯点击(300ms 内无拖动)时跳转；热区 40→24px。
3. **远端视角独立按钮**：play.html 右上角齿轮下方新增 `#farViewBtn`（一键直达 farView，
   再点回瞄准）；camera.ts 新增 `toggleFarView()`（userPinned=true 钉住，不被 suggestMode
   拉回）；menu.ts 绑定点击 + active 态；含 i18n「全桌视角 / Full Table View」。
4. **击球点透明度设置页同步**：局内已有 `spinDotOpacity` 滑块（v1.8.12），
   本轮在 menu.html 设置面板新增同源滑块，menu-cn.js DEFAULTS 加 `spinDotOpacity:1`
   + input 写盘 + syncSettingsUI 回显。两端共用 `billiards_cn_settings_v1`，双向生效。

**验证（全绿）**：
- 行为快照 play 页逐字段一致、两页零错误（menu 仅版本号差异）；
- webpack 构建成功；tsc 错误集合与改动前备份完全一致（均预存，无新增）；
- 端到端：回放往返拖动一致/球位变化/HUD 同步 PASS；
- 聚焦探针：延迟启动（进入 paused=true → 延迟后播放）PASS；
  真实 pointer 拖动到 70%（frac=0.702、seekVal=702）PASS；
  全桌按钮点击 far↔aim 切换 + active 态 PASS；设置页透明度写盘/跨页传导 PASS。
- Java 零改动、minShell 1.18.4、护栏通过 → 免重装。备份：`_backup/pre-lag-fixes-20261126-195757/`。
