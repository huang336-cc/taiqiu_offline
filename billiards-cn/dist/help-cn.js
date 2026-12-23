/**
 * 游戏内菜单覆盖层逻辑（操作说明 / 设置 / 规则）
 * 与主菜单共用同一份 localStorage 设置。
 */
;(function () {
  "use strict"

  var STORAGE_KEY = "billiards_cn_settings_v1"

  // ===== v1.3.19 多语言（i18n）=====
  var I18N = {
    zh: {
      quality: [
        "极速（关闭抗锯齿，最省电）",
        "流畅（低配手机推荐）",
        "标准",
        "高清（推荐）",
        "超清（高分辨率 + 精细阴影）",
        "极致（高端手机）",
      ],
      qualityHint: [
        "关闭抗锯齿（重开对局生效），渲染分辨率与阴影精度最低，帧率最高、最省电。",
        "关闭抗锯齿（重开对局生效），并降低渲染分辨率与阴影精度，适合入门机型与老旧设备。",
        "开启抗锯齿，常规画质，多数中端手机可稳定运行。",
        "较高的渲染分辨率与球体精度，兼顾清晰度与流畅度。",
        "更高的渲染分辨率、球体细分与阴影精度，建议中高端机型使用。",
        "最高渲染精度，仅建议旗舰机型开启，耗电较高。",
      ],
      tline: ["关闭", "短", "中", "最长"],
    },
    en: {
      quality: [
        "Ultra Lite (antialiasing off, most power-saving)",
        "Smooth (for low-end phones)",
        "Standard",
        "HD (recommended)",
        "Sharp (higher resolution + finer shadows)",
        "Ultra (high-end phones)",
      ],
      qualityHint: [
        "Antialiasing off (applies after restarting a match) with the lowest render resolution and shadow detail; highest frame rate and lowest power use.",
        "Antialiasing off (applies after restarting a match) with reduced render resolution and shadow detail; good for entry-level and older devices.",
        "Antialiasing on; standard quality that runs stably on most mid-range phones.",
        "Higher render resolution and ball detail, balancing clarity and smoothness.",
        "Higher render resolution, ball tessellation and shadow detail; recommended for mid-to-high-end devices.",
        "Highest render quality; only recommended for flagship devices, higher power draw.",
      ],
      tline: ["Off", "Short", "Medium", "Longest"],
    },
  }

  // 中文 -> 英文 文本映射（覆盖 help.html 的文本节点与属性）
  var TX = {
    "操作说明": "How to Play",
    "触屏操作": "Touch controls",
    "左右拖动：旋转瞄准方向": "Drag left/right: rotate aim direction",
    "上下拖动：抬高 / 降低镜头": "Drag up/down: raise / lower the camera",
    "双指捏合：仅在「远台」视角下缩放画面":
      "Pinch: zoom (Far view only)",
    "击球按钮：底部操作栏最左侧的「击球」按钮，点击出杆（轮到你摆球时同一按钮显示为「摆球」）":
      "Shoot button: the leftmost “Shoot” button on the bottom bar; tap to strike (it reads “Place ball” when you are placing the cue ball)",
    "力度与杆法": "Power & Stroke",
    "力度条：拖动调整，百分比实时显示":
      "Power bar: drag to adjust; percentage shows live",
    "母球图示：先点底部「击球点」按钮展开面板，再在白球上点选或拖出落点——上=高杆，下=低杆，左右=加塞":
      "Cue-ball diagram: tap the “Contact point” button on the bottom bar to open the panel, then tap or drag on the cue ball — top = follow, bottom = draw, left/right = side spin",
    "抬杆高度：在「击球点」面板右侧拖动球杆，调整抬杆角度（用于跳球与弧线）":
      "Cue elevation: drag the cue on the right side of the panel to raise the butt angle (for jump and curve shots)",
    "复位按钮（击球点外框左上角 ⟲）：一键把击球点恢复到正中心":
      "Reset button (top-left of the contact-point frame ⟲): recentre the contact point in one tap",
    "细微瞄准条：底部悬浮滑动条，左右拖动极精细修正瞄准角；滑块居中=本杆初始方向，松手自动归中，可一直拖动持续微调瞄准":
      "Fine aim bar: floating slider at bottom; drag left/right for precise aim adjustment; centred = shot initial direction, auto-recentres on release",
    "点击 循环切换：瞄准 → 俯视 → 远台":
      "Tap to cycle: Aim → Top-down → Far",
    "俯视视角适合观察全局与规划走位":
      "Top-down helps read the whole table and plan position",
    "远台视角可单指旋转、双指捏合缩放，看清整张球台与房间":
      "In Far view, drag to orbit and pinch to zoom — see the whole table and room",
    "画面": "Graphics",
    "画质档位": "Quality",
    "画质调整后，返回主菜单重新开局即可完全生效。":
      "Quality changes take full effect after returning to the menu and starting a new game.",
    "声音": "Sound",
    "音效": "Sound",
    "音量": "Volume",
    "操作": "Controls",
    "球杆延长线": "Cue extension line",
    "进球预测线": "Pot prediction line",
    "瞄准时在台面上画两段线：实线 = 母球球心 → 目标球碰撞接触点，虚线 = 碰撞点 → 球袋中心。遇到其它球或台边自动截断，出杆瞬间立刻隐藏。":
      "Two lines are drawn on the table while aiming: a solid line = cue centre to object-ball contact point, and a dashed line = contact point to pocket centre. They auto-clip at other balls or rails and hide the instant you strike.",
    "辅助线长度": "Aim line length",
    "没有正对袋口时线条的延伸长度。拖到最左同样可关闭辅助线。":
      "How far the line extends when no pocket is directly aimed at. Drag fully left to also turn it off.",
    "保留三个视角": "Keep three views",
    "关闭后，": "When off, ",
    "只在「瞄准 / 俯视 / 远台」三档之间直接切换，不再自动拉远查看全台。":
      "the camera button cycles directly between Aim / Top-down / Far without auto zooming out to show the whole table.",
    "语言": "Language",
    "界面语言": "Interface language",
    "中文": "Chinese",
    "简体中文": "Chinese (Simplified)",
    // v1.21.3：开球权分组（此前缺英文，切英文后这几行仍显示中文）
    "开球权": "Break order",
    "下一局开球": "Next frame break",
    "胜方开球": "Winner breaks",
    "轮流开球": "Alternate breaks",
    "8 球 / 9 球生效：胜方开球 = 上一局赢的人下一局先开；轮流开球 = 双方交替。斯诺克固定为你先开球。":
      "Applies to 8-Ball / 9-Ball: Winner breaks = the previous winner breaks next; Alternate breaks = players take turns. Snooker always has you break first.",
      "游戏菜单": "Game Menu",
      "（击球点外框左上角 ⟲）：一键把击球点恢复到正中心": "(Top-left of the contact-point frame ⟲): one tap recentres the contact point.",
      "瞄准时在台面上画两段线：实线 = 母球球心 →\n          目标球碰撞接触点，虚线 = 碰撞点 →\n          球袋中心。遇到其它球或台边自动截断，出杆瞬间立刻隐藏。": "When aiming, two lines are drawn on the table: the solid line = cue-ball center → object-ball contact point, the dashed line = contact point → pocket center. They are auto-clipped at other balls or rails and hidden the instant you shoot.",
      "最长": "Longest",
      "左右拖动": "Drag left/right",
      "：旋转瞄准方向": ": rotate the aim direction",
      "上下拖动": "Drag up/down",
      "：调整视角俯仰": ": tilt the view pitch",
      "双指捏合": "Pinch",
      "：缩放画面": ": zoom (Far view only)",
      "击球按钮": "Shoot button",
      "：底部操作栏最左侧的「击球」按钮，点击出杆（轮到你摆球时同一按钮显示为「摆球」）": ": the leftmost “Shoot” button on the bottom bar; tap to strike (it reads “Place ball” when placing)",
      "：拖动调整，百分比实时显示": ": drag to adjust; the percentage shows in real time",
      "母球图示": "Cue-ball diagram",
      "：点选击球点，上=高杆，下=低杆，左右=加塞": ": tap the “Contact point” button first, then tap or drag on the cue ball — top = follow, bottom = draw, left/right = side spin",
      "：在「击球点」面板右侧拖动球杆，调整抬杆角度（用于跳球与弧线）": ": drag the cue on the right side of the panel to raise the butt angle (jump and curve shots)",
      "复位按钮": "Reset button",
      "：底部悬浮滑动条，左右拖动极精细修正瞄准角；滑块居中=本杆初始方向，松手自动归中，可一直拖动持续微调瞄准": ": a floating bar at the bottom; drag left/right for very fine aim correction. The slider centers on the current shot’s initial direction, auto-recenters on release, and you can keep dragging to fine-tune continuously.",
      "点击": "Tap",
      "循环切换：瞄准 → 俯视 → 远台": "to cycle: Aim → Top-down → Far",
      // v1.18.14：透明度设置面板（合为一项）
      "透明度": "Transparency",
      "面板透明度": "Panel opacity",
      "白球击球面板整体的透明度，调低后整块面板（含击球点圆点）淡化、不遮挡球台。": "Opacity of the whole shot-control panel; lower it to fade the entire panel (including the contact dot) so it does not cover the table.",
      // v1.18.20：性能分组（帧率上限）
      "性能": "Performance",
      "帧率上限": "Frame rate limit",
      "默认 60 帧。高刷屏（90/120Hz）满速渲染会让 GPU 过载、帧率反而掉到 30 以下，锁 60 更稳更省电。渲染分辨率会按实测帧时间自动调节，发烫掉帧时自动降清晰度保帧率。": "Defaults to 60 fps. On 90/120Hz panels, rendering at full rate overloads the GPU and the frame rate actually collapses below 30 — capping at 60 is smoother and cooler. Render resolution adapts to measured frame time, trading sharpness for frame rate when the device throttles.",
      // v2.0.8：操作说明全面重写，覆盖所有按钮
      "触屏手势": "Touch gestures",
      "在「远台 / 俯视」视角下缩放画面": "zoom in Far / Top-down view",
      "底部操作栏（从左到右 5 段）": "Bottom bar (5 sections, left to right)",
      "击球 / 摆球": "Shoot / Place ball",
      "最左侧圆球按钮，点击出杆；轮到你摆球时同一按钮显示为「摆球」，在台面点选或拖动母球到合法位置后再次点击开始瞄准": "Leftmost ball button; tap to shoot. When placing the cue ball it reads “Place ball” — tap or drag the cue ball to a legal spot, then tap again to aim",
      "击球点": "Contact point",
      "白球图标": "cue-ball icon",
      "点开击球点面板，在白球圆盘上点选或拖出落点——上=高杆（跟进）、下=低杆（缩杆）、左右=加塞": "Opens the contact-point panel; tap or drag on the cue-ball disc — top = follow, bottom = draw, left/right = side spin",
      "视角": "Camera",
      "相机图标": "camera icon",
      "点击循环切换 瞄准 → 俯视 → 远台；按钮上的小字显示当前视角": "Tap to cycle Aim → Top-down → Far; the small label shows the current view",
      "拖动设定击球力量，百分比实时显示；击球后保留设定值，下一杆可沿用": "Drag to set shot power; the percentage shows live and is kept for the next shot",
      "细微瞄准条": "Fine aim bar",
      "底部悬浮滑动条，左右拖动做极精细瞄准修正；滑块居中为本杆初始方向，松手自动归中": "Floating slider at the bottom; drag left/right for very fine aim correction. Centred = this shot's initial direction, auto-recentres on release",
      "右上角按钮": "Top-right buttons",
      "设置": "Settings",
      "齿轮": "gear",
      "打开设置与帮助（即本页），可切换主题、画质、帧率上限、开球权、辅助线等": "Opens Settings and this help page — theme, graphics, frame-rate cap, break order, aim lines and more",
      "全桌视角": "Full-table view",
      "方框图标": "frame icon",
      "短按一键进入 / 退出全桌视角，看整张球台与桌腿": "Tap to enter / exit the full-table view — see the whole table and its legs",
      "远台距离滑杆": "Far-distance slider",
      "长按「全桌视角」按钮约 0.4 秒弹出纵向滑杆——向上拉远、向下拉近；俯视下调俯视高度，其它视角调远台距离。滑杆开着时短按该按钮只收起滑杆、不切视角": "Long-press the Full-table button ~0.4s for a vertical slider — drag up to move out, down to move in. It adjusts top-view height in Top-down and far distance otherwise. While open, a tap on the button only closes the slider without switching view",
      "击球点面板": "Contact-point panel",
      "高杆 / 中杆 / 低杆": "Follow / Centre / Draw",
      "面板内三个预设按钮，一键把落点设到上方 / 正中 / 下方": "Three presets in the panel — set the contact point to top / centre / bottom in one tap",
      "抬杆高度": "Cue elevation",
      "在面板右侧拖动球杆调整抬杆角度，用于跳球与弧线": "Drag the cue on the panel's right side to raise its butt angle — for jump and curve shots",
      "复位": "Reset",
      "面板左上角 ⟲": "top-left ⟲ of the panel",
      "一键把击球点恢复到正中心": "recentre the contact point in one tap",
      "自由训练 · 顶部工具条": "Free Training · top toolbar",
      "摆球 / 击球": "Place / Shoot",
      "在自由摆球与开始击球之间切换；摆球态下可单指拖动任意球": "Toggles between free ball placement and shooting; in placement mode drag any ball with one finger",
      "加球 / 删球": "Add / Remove ball",
      "增加一颗球或删除选中的球": "adds a ball or removes the selected one",
      "清空": "Clear",
      "移除全部目标球（只留母球）": "removes all object balls (keeps only the cue ball)",
      "撤销 / 重做": "Undo / Redo",
      "撤回上一步摆球操作，或重做已撤回的操作": "undoes the last placement step, or redoes an undone one",
      "保存 / 恢复": "Save / Restore",
      "把当前球型存入多槽位存档，或从存档恢复": "saves the current rack to a multi-slot preset, or restores one",
      "预设": "Presets",
      "一键套用内置球型": "applies a built-in rack in one tap",
      "把球型恢复到进入自由训练时的初始状态": "restores the rack to its state on entering Free Training",
      "摆球辅助设置——网格线、库边吸附、网格吸附、网格间距（半球 / 1 球 / 2 球），设置自动保存": "Placement aids — grid lines, cushion snap, grid snap and spacing (half / 1 / 2 balls); saved automatically",
      "对局结束 · 回放控制": "Post-game · replay controls",
      "暂停 / 继续": "Pause / Resume",
      "暂停或继续播放回放": "pauses or resumes replay playback",
      "倍速": "Speed",
      "在 1x / 2x 等档位间切换播放速度": "cycles playback speed between 1x / 2x and more",
      "俯视": "Top view",
      "切换回放机位到俯视全局视角": "switches the replay camera to the top-down view",
      "退出回放": "Exit replay",
      "结束回放返回结算 / 菜单": "ends replay and returns to results / menu",
      // v2.1.0：操作说明全量重写（9 节），逐条补齐中英映射
      "一、触屏手势": "1. Touch gestures",
      "：在「远台 / 俯视」视角下缩放画面": ": zoom in Far / Top-down view",
      "回放画面拖动 / 捏合": "Drag / pinch on replay",
      "：自由旋转、缩放回放机位": ": freely orbit and zoom the replay camera",
      "二、底部操作栏（从左到右 5 段）": "2. Bottom bar (5 sections, left to right)",
      "（最左圆球按钮，带倒计时扫光）：点击出杆；轮到你摆球时同一按钮显示「摆球」，在台面点选或拖动母球到合法位置后再次点击开始瞄准": "(leftmost ball button with a countdown sweep): tap to shoot. When placing the cue ball it reads “Place ball” — tap or drag the cue ball to a legal spot, then tap again to aim",
      "（白球图标）：点开击球点面板，在白球圆盘上点选或拖出落点——上=高杆（跟进）、下=低杆（缩杆）、左右=加塞": "(cue-ball icon): opens the contact-point panel; tap or drag on the cue-ball disc — top = follow, bottom = draw, left/right = side spin",
      "（相机图标）：点击循环切换 瞄准 → 俯视 → 远台；按钮上的小字显示当前视角": "(camera icon): tap to cycle Aim → Top-down → Far; the small label shows the current view",
      "力度条": "Power bar",
      "（百分比 + 黑 8 球滑块）：拖动设定击球力量，百分比实时显示；击球后保留设定值，下一杆可沿用": "(percentage + black 8-ball slider): drag to set shot power; the percentage shows live and is kept for the next shot",
      "（底部悬浮滑动条）：左右拖动做极精细瞄准修正；滑块居中为本杆初始方向，松手自动归中，可一直拖动持续微调": "(floating slider at the bottom): drag left/right for very fine aim correction. Centred = this shot’s initial direction, auto-recentres on release; keep dragging to fine-tune continuously",
      "三、右上角按钮": "3. Top-right buttons",
      "（齿轮）：打开设置与帮助（即本页），可切换主题、画质、帧率上限、开球权、辅助线等": "(gear): opens Settings and this help page — theme, graphics, frame-rate cap, break order, aim lines and more",
      "（方框图标）：短按一键进入 / 退出全桌视角，看整张球台与桌腿": "(frame icon): tap to enter / exit the full-table view — see the whole table and its legs",
      "：长按「全桌视角」按钮约 0.4 秒弹出纵向滑杆——向上拉远、向下拉近；俯视下调俯视高度，其它视角调远台距离。按住不抬手继续滑动即可连续调节。": ": long-press the Full-table button ~0.4s for a vertical slider — drag up to move out, down to move in. It adjusts top-view height in Top-down and far distance otherwise. Keep holding and keep sliding to adjust continuously",
      "收起方式：滑杆开着时短按该按钮，或点击屏幕任意空白处，即可关闭滑杆": "To close: while the slider is open, tap the button again or tap anywhere blank on screen to close it",
      "四、击球点面板（白球弹窗）": "4. Contact-point panel (cue-ball popup)",
      "白球圆盘": "Cue-ball disc",
      "：点选或拖动盘上圆点设定落点——上=高杆（跟进）、下=低杆（缩杆）、左右=加塞；拖动时球桌上会实时显示母球路线": ": tap or drag the dot to set the contact point — top = follow, bottom = draw, left/right = side spin; the cue-ball route shows live on the table as you drag",
      "：面板内三个快捷档按钮，一键把落点设到上方 / 正中 / 下方，手机上微调不发飘": ": three shortcuts in the panel — set the contact point to top / centre / bottom in one tap, no fiddly fine-tuning on a phone",
      "加塞复位": "Reset side spin",
      "（⟲ 圆形箭头按钮）：一键把左右加塞归零，落点回到中线": "(circular-arrow ⟲ button): zeroes left/right side spin in one tap, returning the contact point to the centre line",
      "（面板右侧球杆）：拖动球杆调整抬杆角度，用于跳球与弧线": "(cue on the panel’s right side): drag the cue to raise its butt angle — for jump and curve shots",
      "五、对局信息栏": "5. Match info bar",
      "比分栏": "Scoreboard",
      "：屏幕上方左右两块卡片显示双方局分、剩余球与局数（系列赛），随时看到整轮累计比分": ": the two cards at the top show each player’s frame score, remaining balls and series progress, so you can see the running total any time",
      "计时": "Timer",
      "（比分栏时钟图标）：本局已用时间": "(clock icon on the scoreboard): time elapsed this frame",
      "聊天": "Chat",
      "（联机对局）：底部聊天区显示双方消息": "(online matches): the chat area at the bottom shows both players’ messages",
      "认输本局": "Concede frame",
      "：菜单中提供认输入口，确认后本局判负": ": available from the menu; confirm to lose the current frame",
      "六、对局结束 · 回放控制": "6. Post-game · replay controls",
      "回放进度条": "Replay timeline",
      "：拖动时间点到本杆任意时刻；进度条上的亮点是「进球前时间点」吸附点，滑到附近自动吸附，方便定位进球瞬间": ": drag to any moment of the shot; the bright dot on the bar marks the “just before pot” snap point — slide near it to snap and find the potting instant",
      "（进度条右侧按钮）：点一下定格当前帧，再点一下继续；暂停期间拖动进度条不会自动恢复播放": "(button to the right of the timeline): tap to freeze the current frame, tap again to resume; scrubbing while paused will not auto-resume",
      "（1x）：在 0.5x / 1x / 2x / 4x 档位间循环切换播放速度": "(1x): cycles playback speed between 0.5x / 1x / 2x / 4x",
      "：一键把回放机位切回俯视全局视角": ": one tap returns the replay camera to the top-down view",
      "七、自由训练 · 顶部工具条（11 键）": "7. Free Training · top toolbar (11 buttons)",
      "：增加一颗球，或删除选中的球": ": adds a ball or removes the selected one",
      "：移除全部目标球，只留母球": ": removes all object balls, keeping only the cue ball",
      "：把当前球型存入多槽位存档（可命名、可删除），或从存档恢复": ": saves the current rack to a multi-slot preset (nameable and deletable), or restores one",
      "：摆球辅助设置弹层——网格线、库边吸附、网格吸附、网格间距（半球 / 1 球 / 2 球），设置自动保存": ": placement aids panel — grid lines, cushion snap, grid snap and spacing (half / 1 / 2 balls); saved automatically",
      "八、设置面板": "8. Settings panel",
      "：瞄准时显示球杆方向的延长线": ": shows the cue’s extension line while aiming",
      "：实线 = 母球球心 → 目标球接触点，虚线 = 接触点 → 袋口；遇球或库边自动截断，出杆瞬间隐藏": ": solid = cue centre → object-ball contact point, dashed = contact point → pocket; auto-clips at balls or rails, hides the instant you strike",
      "：没有正对袋口时线条的延伸长度，拖到最左同样可关闭辅助线": ": how far the line extends when no pocket is directly aimed at; drag fully left to also turn it off",
      "：关闭后视角按钮只在 瞄准 / 俯视 / 远台 三档间直接切换，不再自动拉远看全台": ": when off, the camera button cycles directly between Aim / Top-down / Far without auto zooming out to show the whole table",
      "：白球击球面板整体透明度，调低后整块面板淡化、不遮挡球台": ": opacity of the whole shot-control panel; lower it to fade the panel so it does not cover the table",
      "：8 球 / 9 球的胜方开球 / 轮流开球；斯诺克固定你先开": ": Winner / Alternate breaks for 8-Ball and 9-Ball; Snooker always has you break first",
      "：默认 60 帧，高刷屏锁 60 更稳更省电；渲染分辨率按实测帧时间自动调节": ": capped at 60 fps by default — steadier and cooler on high-refresh screens; render resolution adapts to measured frame time",
      "九、菜单弹窗通用操作": "9. Menu popup — common actions",
      "关闭": "Close",
      "：关闭本设置与帮助弹窗，回到对局": ": closes this Settings & Help popup and returns to the match",
      "返回主菜单": "Back to main menu",
      "：结束当前对局，回到首页": ": ends the current match and returns home",
      "再来一局": "Play again",
      "：以相同玩法与设置重新开始一局": ": restarts a frame with the same rules and settings",
      // v2.1.0：补齐带全角冒号的重复描述文本（与无冒号旧键并存，localize 按 trim 精确匹配）
      "：抬高 / 降低镜头": ": raise / lower the camera",
      "：结束回放，返回结算 / 菜单": ": ends replay and returns to results / menu",
      "：在自由摆球与开始击球之间切换；摆球态下可单指拖动任意球": ": toggles between free ball placement and shooting; in placement mode drag any ball with one finger",
      "：撤回上一步摆球操作，或重做已撤回的操作": ": undoes the last placement step, or redoes an undone one",
      "：一键套用内置球型": ": applies a built-in rack in one tap",
      "：把球型恢复到进入自由训练时的初始状态": ": restores the rack to its state on entering Free Training",
  }

  function curLang() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY)
      if (raw) {
        var s = JSON.parse(raw)
        if (s && (s.language === "en" || s.language === "zh")) return s.language
      }
    } catch (e) {}
    return "zh"
  }

  function localePkg() {
    var l = curLang()
    return I18N[l] || I18N.zh
  }

  function QL(i) {
    var a = localePkg().quality
    return a[i] != null ? a[i] : I18N.zh.quality[i]
  }
  function QH(i) {
    var a = localePkg().qualityHint
    return a[i] != null ? a[i] : I18N.zh.qualityHint[i]
  }
  function TL(i) {
    var a = localePkg().tline
    return a[i] != null ? a[i] : I18N.zh.tline[i]
  }

  // v1.18.20：帧率上限档位（滑块下标 → fps，0 表示不限制）
  var FPS_STEPS = [30, 60, 90, 120, 0]
  function FL(v) {
    if (!v) return curLang() === "en" ? "Unlimited" : "不限制"
    return v + " fps"
  }

  function setLang(l) {
    if (l !== "en" && l !== "zh") l = "zh"
    var s = {}
    try {
      var raw = localStorage.getItem(STORAGE_KEY)
      if (raw) s = JSON.parse(raw) || {}
    } catch (e) {
      s = {}
    }
    s.language = l
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(s))
    } catch (e) {}
  }

  function localize(root, toLang) {
    root = root || document
    try {
      document.documentElement.lang = toLang === "en" ? "en" : "zh-CN"
    } catch (e) {}
    if (!root.querySelectorAll) return
    var walker
    try {
      walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null)
    } catch (e) {
      return
    }
    var texts = []
    var n
    while ((n = walker.nextNode())) texts.push(n)
    for (var i = 0; i < texts.length; i++) {
      var node = texts[i]
      if (node.nodeValue == null) continue
      if (toLang === "en") {
        var key = node.nodeValue.trim()
        if (TX[key] != null) {
          node.__zh = key
          node.nodeValue = TX[key]
        }
      } else if (node.__zh != null) {
        node.nodeValue = node.__zh
      }
    }
    var attrs = ["title", "aria-label", "placeholder", "alt"]
    var els = root.querySelectorAll("*")
    for (var j = 0; j < els.length; j++) {
      var el = els[j]
      for (var k = 0; k < attrs.length; k++) {
        var an = attrs[k]
        var v = el.getAttribute(an)
        if (v == null) continue
        if (toLang === "en") {
          if (TX[v] != null) {
            if (el["__zh_" + an] == null) el["__zh_" + an] = v
            el.setAttribute(an, TX[v])
          }
        } else if (el["__zh_" + an] != null) {
          el.setAttribute(an, el["__zh_" + an])
        }
      }
    }
  }

  // 兼容旧引用
  var LABELS = I18N.zh.quality
  var HINTS = I18N.zh.qualityHint
  var TLINE_LABELS = I18N.zh.tline

  var DEFAULTS = {
    lod: 3,
    sound: true,
    aimAssist: true,
    seenGuide: false,
    lastRule: "eightball",
    vsBot: false,
    targetLineLength: 2,
    aimLine: true,
    aimSlider: true,
    keepAllViews: true,
    // v1.18.14：透明度合为一项，整块白球弹窗（含圆点）一起淡化，0.2~1
    cuePopupOpacity: 1,
    // v1.18.20：帧率上限，默认 60（120Hz 平板满速渲染会掉到 30fps 以下）
    fpsCap: 60,
    // v1.20.0：开球权，默认胜方开球（与 settings.ts / menu-cn.js 对齐）
    breakRule: "winner",
  }

  function load() {
    var s = {}
    try {
      var raw = localStorage.getItem(STORAGE_KEY)
      if (raw) s = JSON.parse(raw) || {}
    } catch (e) {
      s = {}
    }
    var m = {}
    for (var k in DEFAULTS) m[k] = DEFAULTS[k]
    for (var k2 in s) m[k2] = s[k2]
    return m
  }

  function save(s) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(s))
    } catch (e) {
      /* 忽略 */
    }
    // 通知游戏主页面设置已变更
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ type: "billiards-settings", data: s }, "*")
      }
    } catch (e) {
      /* 跨域时忽略 */
    }
  }

  var st = load()

  function $(id) {
    return document.getElementById(id)
  }

  // 标签页切换
  var tabs = document.querySelectorAll(".tab")
  Array.prototype.forEach.call(tabs, function (t) {
    t.addEventListener("click", function () {
      Array.prototype.forEach.call(tabs, function (x) {
        x.classList.remove("active")
      })
      t.classList.add("active")
      var panes = document.querySelectorAll(".pane")
      Array.prototype.forEach.call(panes, function (p) {
        p.classList.remove("active")
      })
      var target = $("pane-" + t.getAttribute("data-tab"))
      if (target) target.classList.add("active")
    })
  })

  // v1.21.3：齿轮进入时带 ?tab=settings，直接落在设置页而不是操作说明
  try {
    var tabParam = new URLSearchParams(location.search).get("tab")
    if (tabParam) {
      var tabBtn = document.querySelector('.tab[data-tab="' + tabParam + '"]')
      if (tabBtn) tabBtn.click()
    }
  } catch (e) {}

  // v1.3.60：「画质档位」select 已从 settings pane DOM 中删除。
  // 这里的 renderQualityOptions / q / qh 全套跟着删除，避免保留死代码。
  // 玩家调画质仍可走电脑端首页「设置」面板（Home Settings）-> 画质档位。

  function sync() {
    // v1.22.10：局内「界面语言」select 已删除，不再回显 curLang()
    // v1.20.1：局内「音量」滑块删除（v1.18.2 首页已删，此处漏删），音量跟随系统
    $("aim").checked = !!st.aimAssist
    $("aimline").checked = st.aimLine !== false
    // v1.2.11 #F10：删除 aimslider 同步（设置项已移除，控件默认存在）
    $("tline").value = String(st.targetLineLength || 3)
    $("tlinev").textContent = TL(st.targetLineLength || 3)
    $("keepviews").checked = st.keepAllViews !== false
    // v1.18.14：单一透明度回显（0~1 → 20~100 百分比整数）
    var cpo = st.cuePopupOpacity
    // 旧存档迁移：原始存档里若只有 spinDotOpacity、没有 cuePopupOpacity，继承它，避免用户设置丢失
    // （st 已被 DEFAULTS 补上 cuePopupOpacity=1，故必须回读原始存档判断）
    try {
      var rawObj = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}") || {}
      if (typeof rawObj.spinDotOpacity === "number" && isFinite(rawObj.spinDotOpacity)
          && typeof rawObj.cuePopupOpacity !== "number") {
        cpo = rawObj.spinDotOpacity
      }
    } catch (e) {}
    cpo = typeof cpo === "number" && isFinite(cpo) ? Math.min(1, Math.max(0.2, cpo)) : 1
    if ($("cuePopupOpacity")) {
      $("cuePopupOpacity").value = String(Math.round(cpo * 100))
      if ($("cuePopupOpacityValue")) $("cuePopupOpacityValue").textContent = Math.round(cpo * 100) + "%"
    }
    // v1.18.20：帧率上限回显（滑块下标 0~4 对应 30/60/90/120/不限制）
    if ($("fpscap")) {
      var fv = typeof st.fpsCap === "number" ? st.fpsCap : 60
      var fi = FPS_STEPS.indexOf(fv)
      if (fi < 0) fi = 1
      $("fpscap").value = String(fi)
      if ($("fpscapv")) $("fpscapv").textContent = FL(FPS_STEPS[fi])
    }
    // v1.20.0：开球权回显（旧存档无该字段时按默认「胜方开球」显示）
    if ($("breakRule")) {
      $("breakRule").value = st.breakRule === "alternate" ? "alternate" : "winner"
    }
  }
  sync()

  // v1.22.10：局内界面语言切换已删除，不再绑定 langSelect change。
  // v1.20.1：删除「音量」滑块的事件监听（控件与回显已移除，音量跟随系统）
  $("aim").addEventListener("change", function (e) {
    st.aimAssist = e.target.checked
    save(st)
  })
  $("aimline").addEventListener("change", function (e) {
    st.aimLine = e.target.checked
    save(st)
  })
  // v1.2.11 #F10：删除 aimslider change 监听（设置项已移除）
  $("tline").addEventListener("input", function (e) {
    st.targetLineLength = parseInt(e.target.value, 10)
    $("tlinev").textContent = TL(st.targetLineLength) || "中"
    save(st)
  })
  $("keepviews").addEventListener("change", function (e) {
    st.keepAllViews = e.target.checked
    save(st)
  })
  // v1.18.14：单一透明度滑块。save(st) 会 postMessage 给游戏主页面实时生效。
  if ($("cuePopupOpacity")) {
    $("cuePopupOpacity").addEventListener("input", function (e) {
      var pct = parseInt(e.target.value, 10)
      st.cuePopupOpacity = Math.min(1, Math.max(0.2, pct / 100))
      if ($("cuePopupOpacityValue")) $("cuePopupOpacityValue").textContent = pct + "%"
      save(st)
    })
  }
  // v1.18.20：帧率上限。save(st) 经 postMessage 让主页面立刻套用新闸门。
  if ($("fpscap")) {
    $("fpscap").addEventListener("input", function (e) {
      var v = FPS_STEPS[parseInt(e.target.value, 10)]
      if (typeof v !== "number") v = 60
      st.fpsCap = v
      if ($("fpscapv")) $("fpscapv").textContent = FL(v)
      save(st)
    })
  }
  // v1.20.0：开球权（8 球 / 9 球）。下一局重开时由 breakorder 读取，无需实时刷新画面。
  if ($("breakRule")) {
    $("breakRule").addEventListener("change", function (e) {
      st.breakRule = e.target.value === "alternate" ? "alternate" : "winner"
      save(st)
    })
  }

  // v1.22.10：applyLang 随「界面语言」select 一并删除。局内不再提供语言切换，
  // setLang / localize 仍保留：进入设置页时按存档语言一次性套用文案
  // （旧存档 language=en 的老玩家不会被强制改回中文）。

  localize(document, curLang())
  // v1.3.60：游戏内设置覆盖层不再有语言分段按钮，不再绑定 langSeg click。
  // 电脑端首页的「设置」面板仍保留 [中文]/[English] 切换入口，那里同步
  // localStorage 后经由 storage 事件 + postMessage 把语言推到所有 iframe。
})()
