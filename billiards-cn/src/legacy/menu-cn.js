/**
 * 主菜单逻辑（纯离线，无任何网络请求）
 *
 * 设置数据与游戏内共用同一份 localStorage，键名保持一致。
 *
 * v1.17.7：改变 SHA-1，强制 OTA 把本文件重新下发到「清单显示新版本、
 * 实际 JS 仍停留在 v1.17.3（双高亮 / 规则空白）」的坏状态设备。
 * 纯注释，逻辑零改动。
 */
;(function () {
  "use strict"

  // v2.6.0：设置读取/保存与跨页同步统一走 js/settings-shared.js
  var BS = window.BilliardsSettings
  var STORAGE_KEY = BS.STORAGE_KEY

  // v2.6.0：统一 i18n（菜单 / 帮助 / 对局页共用 dist/js/i18n.js）
  var I18N = window.BilliardsI18n.I18N
  var TX = window.BilliardsI18n.dict("menu")
  var curLang = window.BilliardsI18n.curLang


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
  // v2.19.0：辅助线档位（五档固定组合）的名称与高亮同步
  var AIM_LINE_MODES = ["off", "aim", "pot", "walk", "full"]
  function TL(mode) {
    var idx = AIM_LINE_MODES.indexOf(mode)
    if (idx < 0) idx = 2
    var a = localePkg().tline
    return a[idx] != null ? a[idx] : I18N.zh.tline[idx]
  }
  function syncAimLineModeButtons() {
    var cur = settings.aimLineMode || "pot"
    if (AIM_LINE_MODES.indexOf(cur) < 0) cur = "pot"
    var btns = document.querySelectorAll("[data-aim-mode-value]")
    for (var i = 0; i < btns.length; i++) {
      var on = btns[i].getAttribute("data-aim-mode-value") === cur
      if (on) {
        btns[i].classList.add("active")
        btns[i].setAttribute("aria-selected", "true")
      } else {
        btns[i].classList.remove("active")
        btns[i].setAttribute("aria-selected", "false")
      }
    }
  }

  // v1.18.22：帧率上限档位（滑块下标 → fps，0 表示不限制）。与 help-cn.js 完全一致。
  var FPS_STEPS = BS.FPS_STEPS
  // v2.6.0：瞄准灵敏度三档（与 src/events/gesture-config.ts 一致）
  var AIM_SENS_STEPS = [0.6, 1, 1.4]
  function AS(i) {
    var labels = curLang() === "en" ? ["Low", "Standard", "High"] : ["低", "标准", "高"]
    return labels[i] || labels[1]
  }
  function FL(v) {
    if (!v) return curLang() === "en" ? "Unlimited" : "不限制"
    return v + " fps"
  }

  var setLang = window.BilliardsI18n.setLang


  // v2.6.0：本地化遍历统一由共享 i18n 模块提供
  var localize = function (root, toLang) { window.BilliardsI18n.localize(root, toLang, TX) }


  // 兼容旧引用（仅中文默认），实际取值走 QL/QH/TL
  var QUALITY_LABELS = I18N.zh.quality
  var QUALITY_HINTS = I18N.zh.qualityHint
  var TLINE_LABELS = I18N.zh.tline

  /* 受支持的环境场景（仅保留以下 6 套） */
  var SCENE_IDS = ["room", "tea", "cell", "seed", "min"]

  var DEFAULTS = BS.DEFAULTS

  var UI_THEMES = BS.UI_THEMES
  var SC_LAYOUTS = BS.SC_LAYOUTS
  // v2.14.0：操作方式（classic / immersive）
  var CONTROL_SCHEMES = BS.CONTROL_SCHEMES || { classic: 1, immersive: 1 }


  /* ---------------- 设置存取 ---------------- */

  function loadSettings() {
    var merged = BS.load(detectLod)
    // v1.1.10 / v1.5.1：seenGuide 三通道兜底（主 key 配额失败时仍读到已看过引导）
    if (!merged.seenGuide && globalThis.__billiardsSeenGuide === true) merged.seenGuide = true
    if (!merged.seenGuide) {
      try {
        if (localStorage.getItem("billiards_cn_seenGuide_v1") === "1") merged.seenGuide = true
      } catch (e) { /* 忽略 */ }
    }
    return merged
  }


  function saveSettings(s) {
    return BS.write(s, {
      onError: function (e) {
        console.warn("[menu] localStorage 写入失败", e)
        try {
          if (s && s.seenGuide) localStorage.setItem("billiards_cn_seenGuide_v1", "1")
        } catch (e2) { /* 彻底不可用时无能为力 */ }
      }
    })
  }


  /** v1.23.13：换肤序号，快速连点时只有最后一次的恢复回调生效 */
  var __themeSwitchSeq = 0
  /** v1.23.24：比分栏版式按钮只绑定一次 */
  var __scLayoutBtnsBound = false

  /**
   * v1.23.14：换肤转场光效（上轮未做的方向）。
   * 用独立全屏遮罩 #themeWipe 播一次性动画（每套主题专属），只动 transform/opacity，
   * 不碰内容元素的 transition，与 v1.23.13 的换肤性能优化共存。
   * 减少动态效果偏好下跳过；同主题重复点击也跳过，避免无意义重播。
   */
  function playThemeWipe(t) {
    try {
      if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
      var wipe = document.getElementById("themeWipe")
      if (!wipe) return
      wipe.setAttribute("data-wipe", t)
      // 先摘 class 并强制回流，保证连点时动画从头重放
      wipe.classList.remove("play")
      void wipe.offsetWidth
      wipe.classList.add("play")
      // 动画结束后清理 class，避免残留状态
      var done = function () { wipe.classList.remove("play") }
      if (wipe.__wipeTimer) clearTimeout(wipe.__wipeTimer)
      wipe.__wipeTimer = setTimeout(done, 700)
    } catch (e) {}
  }

  /**
   * v1.8.7：把界面主题应用到 <html>，首页与游戏内弹窗共用。
   * 同时写 data-ui-theme（共用 token）与 data-home-theme（首页专属 token）。
   * 注意：URL ?theme= 选稿参数优先级最高，若存在则不覆盖（选稿期间切设置不应被锁死，
   * 但刷新后 URL 参数仍会赢——这是选稿模式的设计意图）。
   */
  function applyUiTheme(t) {
    if (t === "paper") t = "ivory"
    else if (t === "arcade") t = "midnight"
    if (!UI_THEMES[t]) t = "ivory"
    var root = document.documentElement
    var seq = ++__themeSwitchSeq
    // v1.23.13：切换瞬间临时禁用过渡。
    // 原状：换肤时数十个带 transition 的元素（背景色/边框/阴影/文字色）同时补间，
    // 实测 20 次切换触发 67 次样式重算 / 0.42s，中低端机上就是「点一下顿一下」。
    // 处理：先把 html 标为 theme-switching（配合 CSS 的 transition:none !important），
    // 再落位属性，让新主题样式一次性硬切到位；等两帧样式提交后移除标记恢复过渡，
    // 这样后续 hover / 点击的过渡动效依旧保留，只有换肤本身是瞬时的。
    root.classList.add("theme-switching")
    root.setAttribute("data-ui-theme", t)
    root.setAttribute("data-home-theme", t)
    // 双 rAF：确保带新主题的样式已提交一帧，移除标记时才不会反向触发过渡
    // （用 requestAnimationFrame 兜底到 setTimeout，兼容后台标签页无帧回调）
    var restore = function () {
      if (seq === __themeSwitchSeq) root.classList.remove("theme-switching")
    }
    if (window.requestAnimationFrame) {
      window.requestAnimationFrame(function () {
        window.requestAnimationFrame(restore)
      })
    } else {
      setTimeout(restore, 0)
    }
    // v1.18.0：把当前主题上报给原生壳，让系统 AlertDialog（更新询问/更新完成/
    // 壳升级/致命错误）与游戏主题一致。浏览器环境无 __upd，安全跳过。
    try {
      if (window.__upd && typeof window.__upd.setTheme === "function") {
        window.__upd.setTheme(t)
      }
    } catch (e) {}
  }

  /**
   * 主题按钮高亮。切换入口已收敛到「设置」页（唯一入口），
   * 这里仍按 data-theme-value 统一扫描，便于日后扩展其他入口。
   */
  function syncThemeButtons() {
    var btns = document.querySelectorAll("[data-theme-value]")
    // 高亮以「当前实际生效的主题」为准（head 脚本可能用 URL ?theme= 选稿，
    // 这时存档还是旧值，按钮必须跟着画面走，否则出现"画面是赛博霓虹、按钮亮象牙纸"）
    var cur = ""
    try {
      cur = document.documentElement.getAttribute("data-ui-theme") || ""
    } catch (e) {}
    if (!UI_THEMES[cur]) cur = settings.uiTheme
    for (var i = 0; i < btns.length; i++) {
      var on = btns[i].getAttribute("data-theme-value") === cur
      if (on) {
        btns[i].classList.add("active")
        btns[i].setAttribute("aria-selected", "true")
      } else {
        btns[i].classList.remove("active")
        btns[i].setAttribute("aria-selected", "false")
      }
    }
  }

  /** 主题按钮绑定 —— 写存档 + 立即换肤 + 同步按钮高亮 */
  function initThemeButtons() {
    if (__themeBtnsBound) return
    __themeBtnsBound = true
    Array.prototype.forEach.call(
      document.querySelectorAll("[data-theme-value]"),
      function (btn) {
        btn.addEventListener("click", function () {
          var v = btn.getAttribute("data-theme-value")
          if (!UI_THEMES[v]) return
          var prev = document.documentElement.getAttribute("data-ui-theme") || ""
          settings.uiTheme = v
          saveSettings(settings)
          applyUiTheme(v)
          // v1.23.14：真正换了主题才播转场光效（同主题重复点击不重播）
          if (prev !== v) playThemeWipe(v)
          syncThemeButtons()
          buzz(12)
        })
      }
    )
    syncThemeButtons()
  }

  /* ---------------- v1.23.24：比分栏版式（classic / bar / rail） ---------------- */

  /** 把版式写到 <html data-sc-layout>，play.html 与 CSS 都依赖它 */
  function applyScoreLayout(l) {
    if (!SC_LAYOUTS[l]) l = "classic"
    try {
      document.documentElement.setAttribute("data-sc-layout", l)
    } catch (e) {}
  }

  /** 版式按钮高亮，以实际生效值为准（存档可能是旧的） */
  function syncScoreLayoutButtons() {
    var cur = ""
    try {
      cur = document.documentElement.getAttribute("data-sc-layout") || ""
    } catch (e) {}
    if (!SC_LAYOUTS[cur]) cur = settings.scoreboardLayout || "classic"
    var btns = document.querySelectorAll("[data-sc-layout-value]")
    for (var i = 0; i < btns.length; i++) {
      var on = btns[i].getAttribute("data-sc-layout-value") === cur
      if (on) {
        btns[i].classList.add("active")
        btns[i].setAttribute("aria-selected", "true")
      } else {
        btns[i].classList.remove("active")
        btns[i].setAttribute("aria-selected", "false")
      }
    }
    // v2.3.10：仅选中「转播条」时显示滑窗小字备注（颜色随主题强调色）
    var layoutHint = $("scLayoutHint")
    if (layoutHint) layoutHint.hidden = cur !== "bar"
  }

  /** 版式按钮绑定 —— 写存档 + 立即生效 + 同步高亮 */
  function initScoreLayoutButtons() {
    if (__scLayoutBtnsBound) return
    __scLayoutBtnsBound = true
    // 进入首页即把存档里的版式落到 <html>，让设置页高亮与局内状态一致
    applyScoreLayout(settings.scoreboardLayout)
    Array.prototype.forEach.call(
      document.querySelectorAll("[data-sc-layout-value]"),
      function (btn) {
        btn.addEventListener("click", function () {
          var v = btn.getAttribute("data-sc-layout-value")
          if (!SC_LAYOUTS[v]) return
          settings.scoreboardLayout = v
          saveSettings(settings)
          applyScoreLayout(v)
          syncScoreLayoutButtons()
          buzz(12)
        })
      }
    )
    syncScoreLayoutButtons()
  }

  /* ---------------- v2.14.0：操作方式（classic / immersive） ---------------- */

  var __schemeBtnsBound = false

  /** 把操作方式写到 <html data-control-scheme>；仅首页读它，正式生效在进入对局时读存档 */
  function applyControlScheme(v) {
    if (!CONTROL_SCHEMES[v]) v = "classic"
    try {
      document.documentElement.setAttribute("data-control-scheme", v)
    } catch (e) {}
  }

  function syncControlSchemeButtons() {
    var cur = ""
    try {
      cur = document.documentElement.getAttribute("data-control-scheme") || ""
    } catch (e) {}
    if (!CONTROL_SCHEMES[cur]) cur = CONTROL_SCHEMES[settings.controlScheme] ? settings.controlScheme : "classic"
    // v2.16.0：说明文字只在选中「沉浸」后显示（选经典时收起，不占版面）
    var hint = document.getElementById("controlSchemeHint")
    if (hint) hint.hidden = cur !== "immersive"
    var btns = document.querySelectorAll("[data-scheme-value]")
    for (var i = 0; i < btns.length; i++) {
      var on = btns[i].getAttribute("data-scheme-value") === cur
      if (on) {
        btns[i].classList.add("active")
        btns[i].setAttribute("aria-selected", "true")
      } else {
        btns[i].classList.remove("active")
        btns[i].setAttribute("aria-selected", "false")
      }
    }
  }

  function initControlSchemeButtons() {
    if (__schemeBtnsBound) return
    __schemeBtnsBound = true
    applyControlScheme(settings.controlScheme || "classic")
    Array.prototype.forEach.call(
      document.querySelectorAll("[data-scheme-value]"),
      function (btn) {
        btn.addEventListener("click", function () {
          var v = btn.getAttribute("data-scheme-value")
          if (!CONTROL_SCHEMES[v]) return
          settings.controlScheme = v
          saveSettings(settings)
          applyControlScheme(v)
          syncControlSchemeButtons()
          buzz(12)
        })
      }
    )
    syncControlSchemeButtons()
  }

  /** 依据设备内存/核心数/GPU 推荐画质 */
  function detectLod() {
    try {
      var mem = navigator.deviceMemory || 4
      var cores = navigator.hardwareConcurrency || 4
      var dpr = window.devicePixelRatio || 1
      var score = 0
      if (mem >= 8) score += 3
      else if (mem >= 6) score += 2
      else if (mem >= 4) score += 1
      if (cores >= 8) score += 3
      else if (cores >= 6) score += 2
      else if (cores >= 4) score += 1
      if (dpr >= 2) score += 1

      var gpu = detectGpu().toLowerCase()
      var lowEnd = ["mali-4", "mali-t", "adreno 3", "adreno 4", "powervr sgx"]
      for (var i = 0; i < lowEnd.length; i++) {
        if (gpu.indexOf(lowEnd[i]) >= 0) {
          score -= 3
          break
        }
      }
      if (score >= 6) return 4
      if (score >= 4) return 3
      if (score >= 2) return 2
      return 1
    } catch (e) {
      return 2
    }
  }

  function detectGpu() {
    // 关键修复：菜单启动阶段【不再】创建 WebGL 上下文。
    // 原实现用裸 canvas.getContext("webgl") 读取 GPU 型号，但部分机型 GPU 驱动
    // 在创建这个上下文时会直接令渲染进程崩溃（表现即"点图标即闪退，进不了首页"）。
    // 画质自动分级改为仅依据 deviceMemory / 核数 / DPR，已知低端 GPU 的额外扣分在此跳过；
    // 用户仍可在设置中手动调低画质。游戏页（index.html）真正的 WebGL 由 three.js 负责，
    // 那里有 onRenderProcessGone 兜底，与菜单解耦。
    return ""
  }

  var settings = loadSettings()
  /** 主题按钮只绑定一次（设置页唯一入口） */
  var __themeBtnsBound = false

  /* ---------------- 界面状态 ---------------- */

  /**
   * v1.22.0：真实 12 尺斯诺克球桌（snooker_table_12ft.glb）已导入并完成
   * 物理/视觉校准，斯诺克入口恢复开放。此前 v1.20.8 因球台重做临时屏蔽，
   * 现将 LOCKED_RULES 清空 —— isRuleLocked() 恒为 false，
   * 选中/存档/开局/规则等下游逻辑无需改动即可全部恢复。
   */
  var LOCKED_RULES = {}

  function isRuleLocked(rule) {
    return !!LOCKED_RULES[rule]
  }

  function lockedTag() {
    return curLang && curLang() === "en" ? "COMING SOON" : "维护中"
  }

  function lockedHint() {
    return curLang && curLang() === "en"
      ? "Snooker table is being rebuilt. Stay tuned."
      : "斯诺克球台升级中，暂未开放，敬请期待"
  }

  var selectedRule = settings.lastRule || "eightball"
  // v2.0.0：独牙改为自由训练 —— 老存档里的 duya / threecushion 一律迁到 freetraining
  if (selectedRule === "threecushion" || selectedRule === "duya") {
    selectedRule = "freetraining"
    settings.lastRule = selectedRule
    saveSettings(settings)
  }
  // 存档里若还是被关闭的玩法（老版本选过斯诺克），启动时退回 8 球并落盘，
  // 避免首页出现「没有任何卡片高亮」或开局参数带着 snooker。
  if (isRuleLocked(selectedRule)) {
    selectedRule = "eightball"
    settings.lastRule = selectedRule
    saveSettings(settings)
  }
  var selectedOpponent = settings.lastOpponent || "solo"
  // v1.8.8：打开局域网模态前选的是哪种对手，关闭时原样退回
  var lanPrevOpponent = selectedOpponent === "lan" ? "solo" : selectedOpponent

  function $(id) {
    return document.getElementById(id)
  }

  /* ---------------- 玩法选择 ---------------- */

  // 每个玩法的色板：与 CSS .mode-card 的 data-tint 对应，
  // 同时驱动「模式预览」画布的背景主题，让卡片整体色彩协调。
  var MODE_META = {
    nineball:     { tint: "#ffb648", icon: "assets/nineball.png",     name: "九球" },
    eightball:    { tint: "#3aa3ff", icon: "assets/eightball.png",    name: "八球" },
    snooker:      { tint: "#e85a5a", icon: "assets/snooker.png",      name: "斯诺克" },
    freetraining: { tint: "#e0a92e", icon: "assets/nineball.png",     name: "自由训练" },
  }

  function getModeMeta(rule) {
    return MODE_META[rule] || MODE_META.eightball
  }

  /**
   * v1.20.7：统一选中某个玩法。
   *
   * 旧实现把这段逻辑直接写在每张卡的 click 里，而「规则」按钮的处理函数会
   * stopPropagation —— 点卡片右上角「规则」时只弹规则、不选中。手机小屏上
   * 卡片本来就窄，很容易点在角标上，表现就是「斯诺克怎么点都选不中」。
   * 现在点「规则」也会顺带把该玩法设为选中；卡片主体点击逻辑不变。
   */
  function selectMode(rule) {
    // v1.20.8：被关闭的玩法不可选中，点一下给个提示即可。
    if (isRuleLocked(rule)) {
      showToast(lockedHint())
      return
    }
    var cards = document.querySelectorAll(".mode-card")
    var picked = null
    Array.prototype.forEach.call(cards, function (c) {
      var on = c.getAttribute("data-rule") === rule
      c.classList.toggle("selected", on)
      // v1.23.17：先清掉所有卡片的扫描光 class，下面对选中卡重新触发。
      c.classList.remove("sheen-fire")
      if (on) picked = c
    })
    // v1.23.17：点击即时触发一次性高亮扫描光。
    // remove → 强制重排 → add，保证连点同一张已选中卡也能重新播放，不再等 5.4s 循环。
    if (picked) {
      void picked.offsetWidth
      picked.classList.add("sheen-fire")
    }
    selectedRule = rule
    settings.lastRule = rule
    saveSettings(settings)
    updateOpponentAvailability()
  }

  function initModes() {
    var cards = document.querySelectorAll(".mode-card")
    Array.prototype.forEach.call(cards, function (card) {
      var rule = card.getAttribute("data-rule")
      var meta = getModeMeta(rule)
      // 把 data-tint 转成 CSS 变量，让色彩主题在卡片各处生效
      card.style.setProperty("--tint", meta.tint)
      // v1.20.8：被关闭的玩法 —— 灰显、标记 aria-disabled、键盘跳过，
      // 卡片仍保留占位（4 格布局不塌），点它只会弹一句提示。
      if (isRuleLocked(rule)) {
        card.classList.add("is-locked")
        card.setAttribute("aria-disabled", "true")
        card.removeAttribute("tabindex")
        card.tabIndex = -1
        var tagEl = card.querySelector(".mode-copy em")
        if (tagEl) tagEl.textContent = lockedTag()
      }
      // 修复：menu.html 里九球卡片写死了 selected 类，若存档是其它玩法，
      // 旧代码只 add 不 remove → 两个玩法同时高亮。改为按当前玩法精确切换，
      // 保证任何时刻只有一张卡处于选中态。
      card.classList.toggle("selected", rule === selectedRule && !isRuleLocked(rule))
      // v1.2.11 #F4：外层改为 div，补 keydown 触发模式选择（可访问性）
      var handledByTouch = 0
      card.addEventListener("click", function (e) {
        // 若点击来自规则按钮，不触发模式选择（按钮自己有处理函数）
        if (e.target && e.target.classList && e.target.classList.contains("mode-rule")) return
        // touchend 已经选过就跳过，避免同一次点击重复落盘
        if (Date.now() - handledByTouch < 600) return
        selectMode(rule)
        buzz(10)
      })
      // v2.6.0：键盘激活统一由 js/a11y.js 的 role="button" 组件处理


      /**
       * v1.20.7：触摸兜底。
       *
       * 部分安卓 WebView 在手指按下后有 2~3px 抖动时，会把这次触摸判成滚动
       * 并**丢掉 click** —— 卡片看起来完全点不动（斯诺克卡在第二行，最容易
       * 碰上下方的滚动区）。这里在 touchend 自己做一次「位移 < 12px 且
       * < 600ms」的判定直接选中；真正的滑动（>12px）仍然只滚动页面。
       * 与 click 同时触发时 selectMode 幂等，不会抖。
       */
      var tsX = 0, tsY = 0, tsAt = 0
      card.addEventListener("touchstart", function (e) {
        var t = e.touches && e.touches[0]
        if (!t) return
        tsX = t.clientX; tsY = t.clientY; tsAt = Date.now()
      }, { passive: true })
      card.addEventListener("touchend", function (e) {
        if (e.target && e.target.classList && e.target.classList.contains("mode-rule")) return
        var t = e.changedTouches && e.changedTouches[0]
        if (!t) return
        if (Math.abs(t.clientX - tsX) > 12 || Math.abs(t.clientY - tsY) > 12) return
        if (Date.now() - tsAt > 600) return
        handledByTouch = Date.now()
        selectMode(rule)
        buzz(10)
      }, { passive: true })
    })

    // v1.2.11 #F4：绑定「规则」按钮点击 → 弹出对应玩法规则
    var ruleBtns = document.querySelectorAll(".mode-rule")
    Array.prototype.forEach.call(ruleBtns, function (btn) {
      btn.addEventListener("click", function (e) {
        e.stopPropagation()
        e.preventDefault()
        var rule = btn.getAttribute("data-rule")
        // v1.20.7：先选中该玩法，再展示规则
        // v1.20.8：被锁的玩法不参与选中（规则仍可查看，方便玩家了解打法）
        if (!isRuleLocked(rule)) selectMode(rule)
        showModeRules(rule)
        buzz(10)
      })
    })
  }

  /** v1.2.11 #F4：各玩法规则文本（含犯规规则），填充到 #screen-rules。
   *  v1.3.19：规则文本改由 I18N[lang].modeRules 提供（见文件顶部），按语言切换。 */
  var currentRuleForLang = null
  // v1.18.2：点某张玩法卡的「规则」按钮时，钉住要显示的玩法；
  // 这样紧随其后的 showScreen("rules") 不会用 selectedRule 覆盖掉它。
  var rulesPinnedRule = null

  function showModeRules(rule) {
    var info = (I18N[curLang()].modeRules || I18N.zh.modeRules)[rule]
    if (!info) return
    currentRuleForLang = rule
    rulesPinnedRule = rule
    var titleEl = $("rulesTitle")
    var bodyEl = $("rulesBody")
    if (titleEl) titleEl.textContent = info.title
    if (bodyEl) { bodyEl.innerHTML = info.body; bodyEl.scrollTop = 0 }
    showScreen("rules")
    rulesPinnedRule = null
  }

  /** 进入规则屏时按当前选中玩法填充正文。
   *  v1.18.2 修复：旧实现优先用 currentRuleForLang（上次点某张卡「规则」留下的值），
   *  且正文非空就跳过 —— 导致切换玩法后从首页「玩法规则」进入仍显示旧玩法规则。
   *  现在：默认按 selectedRule（当前选中玩法）刷新；只有 showModeRules 显式指定
   *  某个玩法时传 forceRule 覆盖（点某张卡的「规则」按钮场景）。 */
  function ensureRulesBody(forceRule) {
    var bodyEl = $("rulesBody")
    if (!bodyEl) return
    var rule = forceRule || selectedRule || "eightball"
    var dict = I18N[curLang()].modeRules || I18N.zh.modeRules
    var info = dict[rule] || dict.nineball
    if (!info) return
    // 已显示同样玩法的规则则不重复写入（避免丢失滚动位置）
    if (!forceRule && currentRuleForLang === rule && (bodyEl.innerHTML || "").trim()) return
    currentRuleForLang = rule
    var titleEl = $("rulesTitle")
    if (titleEl) titleEl.textContent = info.title
    bodyEl.innerHTML = info.body
    bodyEl.scrollTop = 0
  }

  /**
   * v2.0.3：自由训练是纯单人摆球练球 —— 保留四档电脑与局域网入口的显示，
   * 但置灰不可选（disabled），只让「练习」可用并强制选中 solo；
   * 其它玩法照常显示全部对手、全部可选。
   */
  function updateOpponentAvailability() {
    var soloOnly = selectedRule === "freetraining"
    var btns = document.querySelectorAll("#opponentSeg .seg-btn")
    Array.prototype.forEach.call(btns, function (b) {
      var op = b.getAttribute("data-opponent")
      b.disabled = !!(soloOnly && op !== "solo")
      b.setAttribute("aria-disabled", b.disabled ? "true" : "false")
    })
    var lanBtn = $("btnLanEntry")
    if (lanBtn) {
      lanBtn.disabled = !!soloOnly
      lanBtn.setAttribute("aria-disabled", soloOnly ? "true" : "false")
    }
    var meta = $("opponentMeta")
    if (meta) meta.style.display = ""
    var desc = $("oppoDesc")
    if (desc) {
      desc.textContent = soloOnly
        ? "自由训练固定单人，难度与联机暂不可用。"
        : "自由练球，不设胜负，随时重摆。"
    }
    if (soloOnly && selectedOpponent !== "solo") {
      selectedOpponent = "solo"
      settings.vsBot = false
      settings.lastOpponent = "solo"
      saveSettings(settings)
      var all = document.querySelectorAll("#opponentSeg .seg-btn")
      Array.prototype.forEach.call(all, function (b) {
        b.classList.toggle("active", b.getAttribute("data-opponent") === "solo")
      })
      updateLanPanel()
      if (window.__menuSyncHeroForOpponent) window.__menuSyncHeroForOpponent()
    }
  }

  function selectOpponent(op) {
    // v2.0.2：自由训练强制单人，忽略任何对手选择（含程序化调用）
    if (selectedRule === "freetraining" && op !== "solo") op = "solo"
    if (op === "lan" && selectedOpponent !== "lan") lanPrevOpponent = selectedOpponent
    selectedOpponent = op
    var btns = document.querySelectorAll("#opponentSeg .seg-btn")
    Array.prototype.forEach.call(btns, function (b) {
      b.classList.toggle("active", b.getAttribute("data-opponent") === op)
    })
    settings.vsBot = op !== "solo"
    settings.lastOpponent = op
    saveSettings(settings)
    updateLanPanel()
    // v2.5.2：左侧首页球台动画与对手同步（重播入场动画，不重建 SVG）
    if (window.__menuSyncHeroForOpponent) window.__menuSyncHeroForOpponent()
  }
  // v1.16.0：暴露给首页新 UI 的独立「局域网对战」入口
  window.__menuSelectOpponent = selectOpponent

  /* ---------------- v1.3.65：局域网对战面板 ----------------
     选「局域网对战」时展开：建房（本机做服务端、自己先开球）或
     输入对方 IP 加入。两台手机需连在同一个 Wi-Fi。 */

  function updateLanPanel() {
    var p = $("lanPanel")
    if (!p) return
    var wasHidden = p.hidden
    p.hidden = selectedOpponent !== "lan"
    // v1.8.8：面板是 fixed 居中模态，而 .sec-opponent 的入场动画
    // （hrRise + fill-mode:both）会留下 transform，从而把 fixed 的包含块
    // 变成这个 section 本身 —— 必须同时清掉它，否则面板只按 section
    // 的高度（约 50px）定位，被压成一条窄边。
    var sec = p.closest ? p.closest(".sec-opponent") : null
    if (sec) sec.classList.toggle("lan-open", !p.hidden)
    if (!p.hidden) {
      // v1.23.39：面板每次打开时清空输入框，让 placeholder 注释「对方地址，如 192.168.1.8」可见。
      // 不再回填历史地址（历史值会盖住注释，且局域网地址每次都不同，记住意义不大）。
      // 只在刚打开（wasHidden）时清，避免用户输入过程中被其它调用误清。
      if (wasHidden) {
        var inp = $("lanPeerInput")
        if (inp) inp.value = ""
      }
    }
  }

  // v1.3.73：局域网地址格式校验，支持 "192.168.1.5" 与 "192.168.1.5:24816"。
  // 只做格式校验（连不连得上是进游戏之后的事，由 LanRelay 的状态机负责反馈）。
  function isLanAddress(s) {
    var host = s
    var port = ""
    var i = s.lastIndexOf(":")
    if (i >= 0) {
      host = s.substring(0, i)
      port = s.substring(i + 1)
    }
    if (port !== "") {
      if (!/^\d{1,5}$/.test(port)) return false
      var p = parseInt(port, 10)
      if (p < 1 || p > 65535) return false
    }
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return false
    var parts = host.split(".")
    for (var k = 0; k < parts.length; k++) {
      if (parseInt(parts[k], 10) > 255) return false
    }
    return true
  }

  function startLan(role) {
    // v1.20.8：联机建房同样不允许带被关闭的玩法
    if (isRuleLocked(selectedRule)) selectedRule = "eightball"
    // v2.0.0：自由训练是单人摆球练球，不支持联机
    if (selectedRule === "freetraining") {
      showToast("自由训练是单人模式，不支持联机")
      return
    }
    var params = ["ruletype=" + encodeURIComponent(selectedRule)]
    if (role === "join") {
      var raw = ($("lanPeerInput") && $("lanPeerInput").value) || ""
      var ip = raw.trim()
      if (!ip) {
        showToast("请输入对方的地址")
        focusLanInput()
        return
      }
      // v1.3.73：进游戏前先做格式校验。此前只要非空就放行，随手填的
      // "123"、"abc" 也会跳进对局页，到里面连不上又没有任何反馈（v1.3.73
      // 之前连失败提示都会被常驻弹窗吞掉），表现就是"进入游戏后无反应"。
      // 在这里拦下最省事，用户当场就能改。
      if (!isLanAddress(ip)) {
        showToast("地址格式不正确，应形如 192.168.1.8")
        markLanInputInvalid(true)
        focusLanInput()
        return
      }
      settings.lastLanHost = ip
      saveSettings(settings)
      params.push("lan=join")
      params.push("peer=" + encodeURIComponent(ip))
    } else {
      params.push("lan=host")
    }
    // 联机不弹分步实操新手引导（会挡住双方的等待提示）
    location.replace("play.html?" + params.join("&"))
  }

  /* v1.23.32：局域网输入框的即时校验。注释文案已删除，只保留边框颜色提示；
     校验规则与 startLan 里的 isLanAddress 一致，不拦截输入。 */
  function markLanInputInvalid(bad) {
    var inp = $("lanPeerInput")
    if (inp) inp.classList.toggle("is-invalid", !!bad)
  }

  function focusLanInput() {
    try {
      var inp = $("lanPeerInput")
      if (inp) inp.focus()
    } catch (e) {}
  }

  function updateLanPeerHint() {
    var inp = $("lanPeerInput")
    if (!inp) return
    var v = (inp.value || "").trim()
    // v1.23.32：输入框下方的注释文案已删除，这里只保留红色边框的格式提示
    markLanInputInvalid(!!v && !isLanAddress(v))
  }

  /* v1.3.93：按钮防连点。点一下即置灰，直到页面跳转。
     「创建房间 / 加入」都会立刻 location.href 跳走，但跳转前有几十毫秒的
     空档，连点会重复触发 startLan（重复拼 URL、重复调 buzz）。
     这里在点击瞬间锁住按钮，配合 CSS 的 [data-busy] 视觉反馈。 */
  function lockLanButton(btn) {
    if (!btn || btn.dataset.busy === "1") return false
    btn.dataset.busy = "1"
    btn.setAttribute("disabled", "disabled")
    return true
  }

  /* ---------------- v1.23.32：首页建房等待 ----------------
     旧流程点「创建房间」立刻 location.replace 到 play.html，主机被迫先进
     对局页才能看到 IP；用户希望留在首页等对方。这里改为：
       首页直接 startServer → 弹窗显示 IP → 收到 clients>=1（对手连入，
       此时首页没有自己的连接，所以 1 就是对手）→ 带实际端口进对局。
     服务端在 Java 层，JSBridge 对所有页面注入，无需改壳。 */
  var LAN_PORT = 24816
  var lanWaitActive = false
  var lanWaitEventInstalled = false
  var lanWaitPort = LAN_PORT
  var lanWaitAddress = ""

  function lanBridge() {
    try { return globalThis.__lan || null } catch (e) { return null }
  }

  function lanReadIp() {
    var b = lanBridge()
    if (!b) return ""
    try {
      var raw = typeof b.lanInfo === "function" ? b.lanInfo() : ""
      if (!raw) return ""
      try {
        var info = JSON.parse(raw)
        return info.ip || ""
      } catch (e) { return "" }
    } catch (e) { return "" }
  }

  function lanSetWaitText(text) {
    var el = $("lanWaitIp")
    if (el) el.textContent = text
  }

  function lanShowAddress(ip) {
    if (!ip) return
    var port = lanWaitPort > 0 && lanWaitPort <= 65535 ? lanWaitPort : LAN_PORT
    lanWaitAddress = ip + ":" + port
    lanSetWaitText(lanWaitAddress)
  }

  function lanShowError(msg) {
    lanSetWaitText(msg)
    var st = $("lanWaitStatus")
    if (st) st.textContent = "可点「取消」返回首页重试"
  }

  function lanInstallEvent() {
    if (lanWaitEventInstalled) return
    lanWaitEventInstalled = true
    var prev = globalThis.__lanEvent
    globalThis.__lanEvent = function (s) {
      try {
        if (lanWaitActive && s) {
          if (s.k === "started") {
            if (s.port > 0 && s.port <= 65535) lanWaitPort = s.port
            lanShowAddress(s.ip || lanReadIp())
          } else if (s.k === "startfail") {
            lanShowError("创建房间失败：" + (s.reason || "端口被占用"))
          } else if (s.k === "clients" && s.n >= 1) {
            lanEnterGame()
          }
        }
      } catch (e) {}
      try { if (typeof prev === "function") prev(s) } catch (e) {}
    }
  }

  function lanEnterGame() {
    if (!lanWaitActive) return
    lanWaitActive = false
    var m = $("lanWait")
    if (m) m.hidden = true
    var params = ["ruletype=" + encodeURIComponent(selectedRule), "lan=host"]
    if (lanWaitPort > 0 && lanWaitPort <= 65535) params.push("lanPort=" + lanWaitPort)
    location.replace("play.html?" + params.join("&"))
  }

  function lanCancelWait() {
    lanWaitActive = false
    var m = $("lanWait")
    if (m) m.hidden = true
    var b = lanBridge()
    try { if (b && typeof b.stopServer === "function") b.stopServer() } catch (e) {}
    var hb = $("lanHostBtn")
    if (hb) { hb.dataset.busy = ""; hb.removeAttribute("disabled") }
    updateLanPanel()
  }

  function startLanHostOnHome() {
    if (isRuleLocked(selectedRule)) selectedRule = "eightball"
    var m = $("lanWait")
    if (!m) { startLan("host"); return }
    var b = lanBridge()
    lanWaitActive = true
    lanWaitPort = LAN_PORT
    lanWaitAddress = ""
    lanInstallEvent()
    // 收起建房面板，避免两个浮层叠加
    var p = $("lanPanel")
    if (p) {
      p.hidden = true
      var sec = p.closest ? p.closest(".sec-opponent") : null
      if (sec) sec.classList.remove("lan-open")
    }
    m.hidden = false
    lanSetWaitText("正在获取本机 IP…")
    var st = $("lanWaitStatus")
    if (st) st.textContent = "对方进入「加入对方的房间」填入此地址后，自动开始对局"
    if (!b || typeof b.startServer !== "function") {
      lanShowError("本功能需在安卓 App 内使用")
      return
    }
    try {
      b.startServer(LAN_PORT)
    } catch (e) {
      lanShowError("创建房间失败：" + (e && e.message ? e.message : e))
      return
    }
    // 同步先取一次，弹窗第一帧就有 IP（桥接晚注入时再由下面的轮询补上）
    lanShowAddress(lanReadIp())
    // 与对局页一致：IP 桥接偶发注入晚，300/900/2000ms 补拉三次
    ;[300, 900, 2000].forEach(function (ms) {
      globalThis.setTimeout(function () {
        if (!lanWaitActive) return
        var cur = $("lanWaitIp")
        if (cur && cur.textContent === "正在获取本机 IP…") lanShowAddress(lanReadIp())
      }, ms)
    })
  }

  function initLanPanel() {
    var hb = $("lanHostBtn")
    if (hb) {
      hb.addEventListener("click", function () {
        if (!lockLanButton(hb)) return
        buzz(10)
        startLanHostOnHome()
      })
    }
    var jb = $("lanJoinBtn")
    if (jb) {
      jb.addEventListener("click", function () {
        if (!lockLanButton(jb)) return
        buzz(10)
        startLan("join")
        // startLan 校验失败会原地返回（不跳转），此时必须解锁，
        // 否则按钮永久置灰，用户改完地址也点不动。
        jb.dataset.busy = ""
        jb.removeAttribute("disabled")
      })
    }
    var inp = $("lanPeerInput")
    if (inp) {
      inp.addEventListener("input", updateLanPeerHint)
      inp.addEventListener("change", updateLanPeerHint)
      // 回车 = 点「加入」，省一次点击
      inp.addEventListener("keydown", function (e) {
        if (e && e.key === "Enter") {
          e.preventDefault()
          if (jb) jb.click()
        }
      })
    }
    // v1.8.8：面板改为居中模态后必须有显式关闭入口 —— 否则遮罩盖住
    // 「自己练习 / 电脑对战」等选项，用户想取消都没地方点。
    // 关闭 = 退回上一次真正选中的对手（默认自己练习）。
    var cb = $("lanClose")
    if (cb) {
      cb.addEventListener("click", function () {
        selectOpponent(lanPrevOpponent || "solo")
        buzz(6)
      })
    }
    // v1.23.32：等待弹窗的取消 / 复制地址
    var wc = $("lanWaitCancel")
    if (wc) {
      wc.addEventListener("click", function () {
        lanCancelWait()
        buzz(6)
      })
    }
    var wcopy = $("lanWaitCopy")
    if (wcopy) {
      wcopy.addEventListener("click", function () {
        var el = $("lanWaitIp")
        var text = lanWaitAddress || (el ? el.textContent : "")
        if (!text || text.indexOf("正在获取") >= 0 || text.indexOf("失败") >= 0) {
          showToast("地址还没准备好")
          return
        }
        var ok = function () { showToast("地址已复制") }
        var fail = function () { showToast("复制失败，请手动长按地址") }
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(ok, fail)
          } else {
            var ta = document.createElement("textarea")
            ta.value = text
            ta.style.position = "fixed"
            ta.style.opacity = "0"
            document.body.appendChild(ta)
            ta.select()
            var copied = !!(document.execCommand && document.execCommand("copy"))
            document.body.removeChild(ta)
            copied ? ok() : fail()
          }
        } catch (e) { fail() }
      })
    }
    updateLanPeerHint()
    updateLanPanel()
  }

  function initOpponents() {
    var btns = document.querySelectorAll("#opponentSeg .seg-btn")
    Array.prototype.forEach.call(btns, function (b) {
      b.addEventListener("click", function () {
        selectOpponent(b.getAttribute("data-opponent"))
        buzz(10)
      })
    })
    selectOpponent(selectedOpponent)
    updateOpponentAvailability()
  }

  /* ---------------- 屏幕切换 ---------------- */

  // v2.4.9：游戏内仅展示当前版本变更内容（约 1KB），点开就地展开；
  // 完整历史放在线链接 changelog.html。首次展开时懒加载 changelog-data.js。
  function injectChangelog(done) {
    var box = $("changelogBody")
    if (!box) { done(); return }
    if (box.getAttribute("data-filled") === "1") { done(); return }
    var inject = function () {
      try {
        box.innerHTML = window.__CHANGELOG_HTML || '<p class="about-text dim">暂无当前版本变更内容。</p>'
        box.setAttribute("data-filled", "1")
      } catch (e) {}
      done()
    }
    if (window.__CHANGELOG_HTML) { inject(); return }
    var sc = document.createElement("script")
    sc.src = "changelog-data.js"
    sc.onload = inject
    sc.onerror = function () {
      try {
        box.innerHTML = '<p class="about-text dim">变更履历加载失败，请退出应用后重试。</p>'
        box.setAttribute("data-filled", "1")
      } catch (e) {}
      done()
    }
    document.body.appendChild(sc)
  }

  /**
   * v1.5.1：菜单子屏历史栈 —— 让 Android 系统返回键在菜单内逐层回退。
   *
   * 背景（本版修复的真实缺陷）：菜单是单页应用，showScreen 只切 CSS class，
   * 所有子屏（设置 / 变更履历 / 关于 / 规则…）**都不往 history 里压条目**。
   * 于是 WebView 侧的 `canGoBack() ? goBack() : finish()` 完全取决于「上一个
   * 文档是谁」：冷启动时为 false（返回键直接退出应用）；而从对局页导航回来
   * 时历史栈里还留着 play.html，返回键会一路退回 play.html —— 用户看到的就是
   * 「在变更履历里按返回，却直接开始游戏」。
   *
   * 修法：每进一个子屏压一条 history；返回按钮与系统返回键都走 history.back()，
   * 由 popstate 统一把 UI 退回父屏。退回主屏后历史指针回到 menu.html 那一条，
   * 再按返回 canGoBack() 为 false，行为回到「主菜单按返回 = 退出应用」。
   */
  var screenStack = []
  var currentScreen = ""
  /**
   * v1.5.1：抑制**下一次** popstate 的子屏回退。
   * 球杆全屏预览关闭时会自己 history.back() 一次来清掉它压的那条历史；
   * 那次 back 同样会走到下面的 popstate 处理里，若不拦住就会连带多退一级
   * 子屏（表现为「关掉预览后设置页也跟着退回主页」）。
   */
  var screenSuppressPop = false
  /**
   * v1.8.8：抑制**下一次** popstate —— 这是「返回」按钮自己为了对齐历史而
   * 触发的 history.back()，UI 早已切好，绝不能让它再退一级。
   */
  var popQuiet = false
  var popQuietTimer = null

  // 初始屏由 HTML 里的 class="screen active" 决定（脚本不负责首屏渲染），
  // 这里必须同步进来：否则首次 showScreen 会把空串压进栈，返回时 pop 出空串
  // 会切到一个不存在的屏 —— 表现为整屏空白。
  ;(function () {
    try {
      var init = document.querySelector(".screen.active")
      currentScreen = init ? String(init.id || "").replace(/^screen-/, "") : "home"
    } catch (e) {
      currentScreen = "home"
    }
  })()

  /** 只切 UI，不动 history */
  var settingsIndexApi = null
  function applyScreen(name, noFade) {
    var screens = document.querySelectorAll(".screen")
    Array.prototype.forEach.call(screens, function (s) {
      s.classList.remove("active")
      s.classList.remove("no-fade")
    })
    var target = $("screen-" + name)
    if (target) {
      // v1.23.22：返回子屏时跳过 fade 动画，避免退出变更履历等重内容页时
      // 「旧屏瞬隐 + 新屏从透明淡入」造成的闪烁。
      // 注意：no-fade 必须一直保留到该屏下次被「进入」——若在动画期移除，
      // animation 从 none 变回 fade 会重新播放，反而闪得更明显。进入路径在
      // 上面已对所有屏 remove("no-fade")，所以这里只加不删。
      if (noFade) target.classList.add("no-fade")
      target.classList.add("active")
      if (name === "settings" && settingsIndexApi) {
        setTimeout(function () {
          try { settingsIndexApi.sync() } catch (e) {}
        }, 0)
      }
    }
    currentScreen = name
    // v1.21.3：英文模式下切屏后再补一次翻译。首页 v2 的许多文案（当前玩法名、
    // 玩法描述、场景名等）是在切屏时才动态渲染的，之前那次 localize 覆盖不到，
    // 表现为「切成英文后一进外观页又变回中文」。只翻译新增的中文节点，已译节点跳过。
    if (curLang() === "en") {
      var reloc = function () {
        try {
          localize(document, "en")
        } catch (e) {}
      }
      if (typeof requestAnimationFrame === "function") {
        requestAnimationFrame(function () {
          requestAnimationFrame(reloc)
        })
      }
      setTimeout(reloc, 150)
    }
  }

  function showScreen(name) {
    // 首页「玩法规则」入口直接切屏：进入 rules 前按当前选中玩法刷新正文。
    // v1.18.2：点某张卡「规则」按钮时用 rulesPinnedRule 钉住指定玩法，不被覆盖。
    if (name === "rules") ensureRulesBody(rulesPinnedRule || undefined)

    if (!name || name === currentScreen) {
      applyScreen(name || "home")
      return
    }
    try {
      history.pushState({ menuScreen: name }, "", location.href)
    } catch (e) {
      // 极端 WebView 不支持 pushState：只是没有系统返回键兜底，UI 照常
    }
    // v1.8.8：UI 栈无条件记录 —— 旧实现把 push 放在 pushState 的同一 try 里，
    // pushState 一抛异常（file:// 或受限 WebView）栈就是空的，直接导致
    // 「返回按钮落回 fallback 也退不出去」。
    screenStack.push(currentScreen)
    applyScreen(name)
  }
  // v1.16.0：暴露给首页新 UI 的按钮（玩法规则/全部设置/操作介绍/外观）
  window.__menuShowScreen = showScreen

  /**
   * 返回按钮 / 系统返回键共用的回退入口。
   *
   * v1.8.8 重写：**先同步切 UI，再尽力对齐 history**。
   * 旧实现是「有栈就 history.back() 然后 return」—— 把返回这件事完全押在
   * 浏览器历史与 popstate 上。真机 WebView 里 pushState 可能被拒、popstate 可能
   * 被别的 SPA 逻辑消费，任何一环不成立，用户看到的就是「点了返回没反应」。
   * 现在 UI 切换是同步且无条件的，返回 100% 有效；历史只用于让系统返回键与
   * 按钮保持同一层级。
   */
  function goBackScreen(fallback) {
    var target = screenStack.length > 0 ? screenStack.pop() : (fallback || "home")
    if (!target || target === currentScreen) target = fallback || "home"
    if (!target || target === currentScreen) return false
    applyScreen(target, true) // v1.23.22：返回时跳过 fade，消除退出重内容页的闪烁
    alignHistoryBack()
    return true
  }

  /** 点返回后把浏览器历史指针也退一格（仅在当前条目确实是本页压的子屏条目时） */
  function alignHistoryBack() {
    var pushed = false
    try {
      pushed = !!(history.state && history.state.menuScreen)
    } catch (e) {}
    if (!pushed) return
    popQuiet = true
    if (popQuietTimer) clearTimeout(popQuietTimer)
    // 700ms 后强制复位：某些 WebView 的历史栈为空时不会派发 popstate，
    // 标记若一直留着，下一次系统返回键会被错误地忽略一次。
    popQuietTimer = setTimeout(function () {
      popQuiet = false
      popQuietTimer = null
    }, 700)
    try {
      history.back()
    } catch (e) {
      popQuiet = false
    }
  }

  window.addEventListener("popstate", function () {
    // 预览关闭时自行触发的那次 back：只消费掉，不做子屏回退
    if (screenSuppressPop) {
      screenSuppressPop = false
      return
    }
    // 点「返回」按钮时 alignHistoryBack() 自己触发的那次 back：UI 已经切好了，
    // 这里只把标记吃掉，绝不能再退一级。
    if (popQuiet) {
      popQuiet = false
      if (popQuietTimer) {
        clearTimeout(popQuietTimer)
        popQuietTimer = null
      }
      return
    }
    // 球杆全屏预览自己也压过一条历史，且它比子屏更"上层"，优先交给它处理，
    // 否则一次返回会同时关掉预览并多退一级屏。
    try {
      if (typeof cueOverlay !== "undefined" && cueOverlay &&
          cueOverlay.classList.contains("active")) {
        return
      }
    } catch (e) { /* cueOverlay 尚未初始化 */ }
    var prev = screenStack.pop()
    // 双重保险：栈里理论上不会存空串 / 未知屏，但真机上 WebView 的 popstate
    // 时机偶发异常（如快速连按返回），兜底回 home 也不能白屏。
    if (prev == null || prev === "") prev = "home"
    if (prev !== currentScreen) applyScreen(prev, true) // v1.23.22：系统返回键同样跳过 fade
  })

  /**
   * v1.8.8：供 Android 端 onBackPressed() 调用的菜单返回入口。
   *
   * 返回 true 表示「页面自己处理了这次返回」（预览已关 / 子屏已回退），
   * Java 侧必须据此**只在这时**吞掉返回键；返回 false 才允许走
   * canGoBack()/退出应用。旧实现 Java 无条件吞键，一旦 JS 没接住，
   * 系统返回键在整个应用里就彻底失灵。
   */
  window.__onMenuBack = function () {
    try {
      if (typeof cueOverlay !== "undefined" && cueOverlay &&
          cueOverlay.classList.contains("active")) {
        closeCuePreviewOverlay()
        return true
      }
    } catch (e) { /* 预览未初始化 */ }
    if (screenStack.length > 0) return goBackScreen("home")
    return false
  }

  /* ---------------- 设置面板 ---------------- */

  function renderQualityOptions() {
    var sel = $("setQuality")
    if (!sel) return
    sel.innerHTML = ""
    for (var i = 0; i < 6; i++) {
      var opt = document.createElement("option")
      opt.value = String(i)
      opt.textContent = QL(i)
      sel.appendChild(opt)
    }
  }

  // v2.0.36：设置页右侧快速滑动条。长按/拖动经过每个 setting-group 时，
  // 滚动到对应分组并在手指旁弹出标签显示该分组标题。
  function initSettingsIndex() {
    var screen = $("screen-settings")
    var rail = $("settingsIndex")
    var track = $("settingsIndexTrack")
    var thumb = $("settingsIndexThumb")
    var tag = $("settingsIndexTag")
    if (!screen || !rail || !track || !thumb || !tag) return
    var scroll = null
    Array.prototype.forEach.call(screen.children, function (el) {
      if (el && el.classList && el.classList.contains("scroll")) scroll = el
    })
    if (!scroll) return
    var groups = []
    Array.prototype.forEach.call(scroll.children, function (el) {
      if (el && el.classList && el.classList.contains("setting-group")) groups.push(el)
    })
    if (!groups.length) return

    var ticks = []
    groups.forEach(function (g, i) {
      var tick = document.createElement("span")
      tick.className = "settings-index-tick"
      var frac = groups.length <= 1 ? 0.5 : i / (groups.length - 1)
      tick.style.top = frac * 100 + "%"
      track.appendChild(tick)
      ticks.push(tick)
    })

    var dragging = false
    var activeIdx = -1
    var hideTimer = null

    function clamp(v, a, b) {
      return Math.max(a, Math.min(b, v))
    }
    function groupTitle(i) {
      var h = groups[i] && groups[i].querySelector("h3")
      return h ? String(h.textContent || "").trim() : ""
    }
    function railFracFromClientY(clientY) {
      var r = rail.getBoundingClientRect()
      if (r.height <= 0) return { frac: 0, top: 0, r: r }
      return {
        frac: clamp((clientY - r.top) / r.height, 0, 1),
        top: clamp(clientY - r.top, 0, r.height),
        r: r,
      }
    }
    function placeThumb(frac) {
      var h = rail.clientHeight || 1
      thumb.style.top = Math.round(4 + frac * Math.max(0, h - 8)) + "px"
    }
    function highlight(idx) {
      activeIdx = idx
      ticks.forEach(function (t, k) {
        t.classList.toggle("is-active", k === idx)
      })
    }
    function scrollToGroup(idx) {
      var g = groups[idx]
      if (!g) return
      var sr = scroll.getBoundingClientRect()
      var gr = g.getBoundingClientRect()
      var top = scroll.scrollTop + (gr.top - sr.top) - 2
      scroll.scrollTop = Math.max(0, top)
    }
    function onDrag(clientY) {
      var m = railFracFromClientY(clientY)
      var idx = groups.length <= 1 ? 0 : Math.round(m.frac * (groups.length - 1))
      scrollToGroup(idx)
      placeThumb(m.frac)
      highlight(idx)
      var title = groupTitle(idx)
      if (title) {
        tag.textContent = title
        tag.hidden = false
        tag.style.top = Math.round(m.top) + "px"
      }
    }
    function endDrag() {
      if (!dragging) return
      dragging = false
      rail.classList.remove("is-dragging")
      if (hideTimer) clearTimeout(hideTimer)
      hideTimer = setTimeout(function () {
        hideTimer = null
        if (!dragging) tag.hidden = true
      }, 650)
    }
    function onDown(e) {
      dragging = true
      rail.classList.add("is-dragging")
      if (hideTimer) {
        clearTimeout(hideTimer)
        hideTimer = null
      }
      try {
        if (rail.setPointerCapture) rail.setPointerCapture(e.pointerId)
      } catch (err) {}
      onDrag(e.clientY)
      if (e.preventDefault) e.preventDefault()
      if (e.stopPropagation) e.stopPropagation()
    }
    function onMove(e) {
      if (!dragging) return
      onDrag(e.clientY)
      if (e.preventDefault) e.preventDefault()
    }
    function onUp() {
      endDrag()
    }
    function syncFromScroll() {
      if (dragging) return
      var sr = scroll.getBoundingClientRect()
      var best = 0
      var bestDist = Infinity
      for (var i = 0; i < groups.length; i++) {
        var gr = groups[i].getBoundingClientRect()
        var d = Math.abs(gr.top - sr.top - 8)
        if (d < bestDist) {
          bestDist = d
          best = i
        }
      }
      if (best !== activeIdx) highlight(best)
      var maxScroll = scroll.scrollHeight - scroll.clientHeight
      var frac = maxScroll > 0 ? clamp(scroll.scrollTop / maxScroll, 0, 1) : 0
      placeThumb(frac)
    }

    rail.addEventListener("pointerdown", onDown)
    rail.addEventListener("pointermove", onMove)
    rail.addEventListener("pointerup", onUp)
    rail.addEventListener("pointercancel", onUp)
    rail.addEventListener("lostpointercapture", onUp)
    scroll.addEventListener("scroll", syncFromScroll, { passive: true })
    settingsIndexApi = {
      sync: function () {
        if (hideTimer) {
          clearTimeout(hideTimer)
          hideTimer = null
        }
        if (!dragging) tag.hidden = true
        syncFromScroll()
      },
    }
    syncFromScroll()
  }

  function initSettingsPanel() {
    renderQualityOptions()

    // v1.8.7：主题由 head 内联脚本在页面加载时写入 <html>（URL ?theme= 优先），
    // 此处只同步按钮高亮，绝不调用 applyUiTheme —— 否则会用存档值覆盖选稿参数。
    syncSettingsUI()

    // v1.3.60：画质档位 / 语言两组设置已从设置面板移除（见 menu.html），
    // 对应的 DOM 也不复存在。这里必须判空后再绑定，否则 null.addEventListener
    // 会抛 TypeError，把 initSettingsPanel 整段打断 —— 后面的音效 / 音量 /
    // 瞄准线等控件全都绑不上，设置面板等于废掉。
    var qSel = $("setQuality")
    if (qSel) {
      qSel.addEventListener("change", function () {
        settings.lod = parseInt(this.value, 10)
        saveSettings(settings)
        if ($("qualityHint")) $("qualityHint").textContent = QH(settings.lod)
      })
    }

    var autoQ = $("btnAutoQuality")
    if (autoQ) {
      autoQ.addEventListener("click", function () {
        settings.lod = detectLod()
        saveSettings(settings)
        syncSettingsUI()
        buzz(15)
      })
    }

    // v1.21.3：音效开关已删除，音效固定开启（音量跟随系统），不再写入 settings.sound

    // v1.21.3：界面语言（与局内「设置 → 界面语言」同源）
    if ($("setLanguage")) {
      $("setLanguage").addEventListener("change", function (e) {
        applyLang(e.target.value === "en" ? "en" : "zh")
      })
    }

    $("setAim").addEventListener("change", function (e) {
      settings.aimAssist = e.target.checked
      saveSettings(settings)
    })

    $("setAimLine").addEventListener("change", function (e) {
      settings.aimLine = e.target.checked
      saveSettings(settings)
    })

    // v2.19.0：辅助线档位（五档分段按钮，与首页/局内设置共用同一存档字段）
    Array.prototype.forEach.call(
      document.querySelectorAll("[data-aim-mode-value]"),
      function (btn) {
        btn.addEventListener("click", function () {
          var v = btn.getAttribute("data-aim-mode-value")
          if (AIM_LINE_MODES.indexOf(v) < 0) return
          settings.aimLineMode = v
          saveSettings(settings)
          syncAimLineModeButtons()
          buzz(12)
        })
      }
    )
    syncAimLineModeButtons()

    // v2.6.0：瞄准灵敏度（实时生效于画布手势）
    var $aimSens = $("setAimSensitivity")
    if ($aimSens) {
      $aimSens.addEventListener("input", function (e) {
        var idx = parseInt(e.target.value, 10)
        if (idx < 0 || idx > 2) idx = 1
        settings.aimSensitivity = AIM_SENS_STEPS[idx]
        if ($("setAimSensitivityVal")) $("setAimSensitivityVal").textContent = AS(idx)
        saveSettings(settings)
      })
    }

    $("setKeepViews").addEventListener("change", function (e) {
      settings.keepAllViews = e.target.checked
      saveSettings(settings)
    })

    // v1.18.22：帧率上限（与局内「设置 → 性能」共用 settings.fpsCap）
    var $fpsCap = $("setFpsCap")
    if ($fpsCap) {
      $fpsCap.addEventListener("input", function (e) {
        var v = FPS_STEPS[parseInt(e.target.value, 10)]
        if (typeof v !== "number") v = 60
        settings.fpsCap = v
        if ($("setFpsCapVal")) $("setFpsCapVal").textContent = FL(v)
        saveSettings(settings)
      })
    }

    // v1.18.14：透明度合为一项（setCuePopupOpacity 与局内/游戏主页面共用同源设置）
    var $popupOpacity = $("setCuePopupOpacity")
    if ($popupOpacity) {
      $popupOpacity.addEventListener("input", function (e) {
        var pct = parseInt(e.target.value, 10)
        settings.cuePopupOpacity = Math.min(1, Math.max(0.2, pct / 100))
        if ($("setCuePopupOpacityVal")) $("setCuePopupOpacityVal").textContent = pct + "%"
        saveSettings(settings)
      })
    }

// v1.3.59：移除 setCueTheme / setScene 的监听 —— 「外观与场景」整组已从游戏设置
// 移除（台球桌外观 v1.3.58 已删），三项外观设置统一在首页「外观定制」里改。
// 若保留此段，$("setCueTheme") 为 null 会在初始化时直接抛错导致菜单白屏。

    $("setTurnTimer").addEventListener("change", function (e) {
      settings.turnTimer = parseInt(e.target.value, 10) || 0
      saveSettings(settings)
    })

    // v1.20.0：开球权（8 球 / 9 球）。写进同一份 settings，局内设置页读取同源字段。
    if ($("setBreakRule")) {
      $("setBreakRule").addEventListener("change", function (e) {
        settings.breakRule = e.target.value === "alternate" ? "alternate" : "winner"
        saveSettings(settings)
      })
    }
    // v1.21.3：首局开球方。只在首页设置，局内不提供；由 utils/breakorder.ts
    // 在没有上一局记录时读取，决定新系列赛第一局谁先开球。
    if ($("setOpeningBreak")) {
      $("setOpeningBreak").addEventListener("change", function (e) {
        settings.openingBreak = e.target.value === "bot" ? "bot" : "player"
        saveSettings(settings)
      })
    }

    // 主题按钮绑定（见 initThemeButtons）

    $("btnReset").addEventListener("click", function () {
      var d = {}
      for (var k in DEFAULTS) d[k] = DEFAULTS[k]
      d.lod = detectLod()
      settings = d
      saveSettings(settings)
      // v1.21.3：重置也会把语言恢复成中文，页面文案要立即跟着变
      applyLang(settings.language)
      // v1.16.0：重置也要把主题应用回默认 ivory
      applyUiTheme(settings.uiTheme)
      syncSettingsUI()
      buzz(20)
    })
  }

  function syncSettingsUI() {
    // v1.23.24：比分栏版式高亮（重置/打开设置时同步）
    try {
      applyScoreLayout(settings.scoreboardLayout)
      syncScoreLayoutButtons()
    } catch (e) {}
    try {
      applyControlScheme(settings.controlScheme || "classic")
      syncControlSchemeButtons()
    } catch (e) {}
    // v1.3.60：画质档位控件已随「画面」整组移除，判空后再写（同 initSettingsPanel）
    var qSel = $("setQuality")
    if (qSel) qSel.value = String(settings.lod)
    if ($("qualityHint")) $("qualityHint").textContent = QH(settings.lod)
    // v1.21.3：界面语言回显
    if ($("setLanguage")) $("setLanguage").value = settings.language === "en" ? "en" : "zh"
    // 音效开关已删除（v1.21.3）：音效固定开启，音量跟随系统
    $("setAim").checked = !!settings.aimAssist
    $("setAimLine").checked = settings.aimLine !== false
    // v2.19.0：辅助线档位回显（分段按钮高亮）
    syncAimLineModeButtons()
    var $aimSensUI = $("setAimSensitivity")
    if ($aimSensUI) {
      var sensIdx = AIM_SENS_STEPS.indexOf(settings.aimSensitivity)
      if (sensIdx < 0) sensIdx = 1
      $aimSensUI.value = String(sensIdx)
      if ($("setAimSensitivityVal")) $("setAimSensitivityVal").textContent = AS(sensIdx)
    }
$("setKeepViews").checked = settings.keepAllViews !== false
    // v1.18.22：帧率上限回显（下标 0~4 → 30/60/90/120/不限制；旧存档缺字段按 60）
    var $fpsCapUI = $("setFpsCap")
    if ($fpsCapUI) {
      var fv = typeof settings.fpsCap === "number" ? settings.fpsCap : 60
      var fi = FPS_STEPS.indexOf(fv)
      if (fi < 0) fi = 1
      $fpsCapUI.value = String(fi)
      if ($("setFpsCapVal")) $("setFpsCapVal").textContent = FL(FPS_STEPS[fi])
    }
    // v1.18.14：回显单一透明度（兼容旧存档：缺字段默认 1；只有 spinDotOpacity 时继承其原始值）
    var $popupOpacityUI = $("setCuePopupOpacity")
    if ($popupOpacityUI) {
      var cpo = (typeof settings.cuePopupOpacity === "number" && isFinite(settings.cuePopupOpacity))
        ? settings.cuePopupOpacity : 1
      var cpoPct = Math.round(Math.min(1, Math.max(0.2, cpo)) * 100)
      $popupOpacityUI.value = String(cpoPct)
      if ($("setCuePopupOpacityVal")) $("setCuePopupOpacityVal").textContent = cpoPct + "%"
    }
// v1.3.59：$("setCueTheme") / $("setScene") 已随「外观与场景」整组从游戏设置移除，
// 此处同步删除赋值。这两行原本没有 null 保护，只删 HTML 不删 JS 会启动即抛错白屏。
    $("setTurnTimer").value = String(settings.turnTimer || 0)
    // v1.20.0：开球权回显（旧存档无该字段时按默认「胜方开球」显示）
    if ($("setBreakRule")) {
      $("setBreakRule").value = settings.breakRule === "alternate" ? "alternate" : "winner"
    }
    // v1.21.3：首局开球方回显（旧存档无该字段时默认玩家开球）
    if ($("setOpeningBreak")) {
      $("setOpeningBreak").value = settings.openingBreak === "bot" ? "bot" : "player"
    }
    // v1.8.8：同步全部主题入口的选中态（设置 / 局域网 / 游戏内）
    syncThemeButtons()
  }

  function buzz(ms) {
    try {
      if (navigator.vibrate) navigator.vibrate(ms)
    } catch (e) {
      /* 部分设备不支持震动 */
    }
  }

  /* ---------------- 选项框特写预览（item 5） ----------------
   * 用 Canvas 程序化生成「主题细节特写」，替代原来的纯色色块：
   *  - 场景：房间内景（墙面渐变 + 地面透视 + 各场景图案）
   *  - 球杆：斜放球杆特写（杆身渐变 + 铜箍皮头 + 主题纹样）
   *  - 台球桌颜色：台呢 + 木框 + 一颗球 的特写
   * 全部离线生成，结果以 dataURL 写入 .skin-swatch 的 background-image。
   */

  function shadeColor(hex, amt) {
    var c = String(hex).replace("#", "")
    if (c.length === 3)
      c = c[0] + c[0] + c[1] + c[1] + c[2] + c[2]
    var r = parseInt(c.substr(0, 2), 16)
    var g = parseInt(c.substr(2, 2), 16)
    var b = parseInt(c.substr(4, 2), 16)
    var f = function (v) {
      return Math.max(0, Math.min(255, Math.round(v + 255 * amt)))
    }
    return "rgb(" + f(r) + "," + f(g) + "," + f(b) + ")"
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath()
    ctx.moveTo(x + r, y)
    ctx.arcTo(x + w, y, x + w, y + h, r)
    ctx.arcTo(x + w, y + h, x, y + h, r)
    ctx.arcTo(x, y + h, x, y, r)
    ctx.arcTo(x, y, x + w, y, r)
    ctx.closePath()
  }

  function makeCanvas(w, h) {
    var cv = document.createElement("canvas")
    cv.width = w
    cv.height = h
    return cv
  }

  function drawScenePreview(cv, kind, c1, c2) {
    var ctx = cv.getContext("2d")
    var W = cv.width,
      H = cv.height
    var g = ctx.createLinearGradient(0, 0, 0, H)
    g.addColorStop(0, c1)
    g.addColorStop(1, c2)
    ctx.fillStyle = g
    ctx.fillRect(0, 0, W, H)
    var fh = H * 0.36
    ctx.fillStyle = shadeColor(c2, -0.16)
    ctx.fillRect(0, H - fh, W, fh)
    var vpx = W / 2,
      vpy = H - fh
    ctx.strokeStyle = "rgba(255,255,255,0.16)"
    ctx.lineWidth = 1
    for (var i = 0; i <= 6; i++) {
      var x = (i / 6) * W
      ctx.beginPath()
      ctx.moveTo(x, H)
      ctx.lineTo(vpx + (x - vpx) * 0.28, vpy)
      ctx.stroke()
    }
    for (var j = 1; j < 3; j++) {
      var y = vpy + (H - vpy) * (j / 3)
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(W, y)
      ctx.stroke()
    }
    drawScenePattern(ctx, W, H, kind, c1, c2, vpy)
  }

  /**
   * 实景照片 cover 绘制（Request D）：把照片按 object-fit:cover 裁切填满画布，
   * 并叠加轻微暗角提升文字可读性。用于带实拍照片的场景缩略图。
   */
  function drawPhotoCover(cv, img) {
    var ctx = cv.getContext("2d")
    var W = cv.width,
      H = cv.height
    var iw = img.width || 1,
      ih = img.height || 1
    var ir = iw / ih,
      cr = W / H
    var sx, sy, sw, sh
    if (ir > cr) {
      sh = ih
      sw = sh * cr
      sx = (iw - sw) / 2
      sy = 0
    } else {
      sw = iw
      sh = sw / cr
      sx = 0
      sy = (ih - sh) / 2
    }
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, W, H)
    var vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.2, W / 2, H / 2, W * 0.72)
    vg.addColorStop(0, "rgba(0,0,0,0)")
    vg.addColorStop(1, "rgba(0,0,0,0.2)")
    ctx.fillStyle = vg
    ctx.fillRect(0, 0, W, H)
  }

  function drawScenePattern(ctx, W, H, kind, c1, c2, horizonY) {
    switch (kind) {
      case "football":
        ctx.fillStyle = "rgba(0,0,0,0.10)"
        for (var y4 = 0; y4 < horizonY; y4 += 26) ctx.fillRect(0, y4, W, 13)
        ctx.globalAlpha = 0.92
        ctx.strokeStyle = "#fff"
        ctx.lineWidth = 5
        ctx.strokeRect(16, 16, W - 32, horizonY - 32)
        ctx.beginPath()
        ctx.moveTo(16, horizonY / 2)
        ctx.lineTo(W - 16, horizonY / 2)
        ctx.stroke()
        ctx.beginPath()
        ctx.arc(W / 2, horizonY / 2, 52, 0, 6.283)
        ctx.stroke()
        ctx.fillStyle = "#fff"
        ctx.beginPath()
        ctx.arc(W / 2, horizonY / 2, 6, 0, 6.283)
        ctx.fill()
        ctx.globalAlpha = 1
        break
      case "basketball":
        ctx.globalAlpha = 0.06
        ctx.strokeStyle = "#3a230c"
        ctx.lineWidth = 2
        for (var x4 = 18; x4 < W; x4 += 34) {
          ctx.beginPath()
          ctx.moveTo(x4, 0)
          ctx.lineTo(x4, horizonY)
          ctx.stroke()
        }
        ctx.globalAlpha = 0.95
        ctx.strokeStyle = "#fff4e0"
        ctx.lineWidth = 5
        ctx.strokeRect(16, 16, W - 32, horizonY - 32)
        ctx.strokeRect(W / 2 - 46, 16, 92, 96)
        ctx.fillStyle = "#fff4e0"
        ctx.beginPath()
        ctx.arc(W / 2, 112, 6, 0, 6.283)
        ctx.fill()
        ctx.beginPath()
        ctx.arc(W / 2, 112, 98, 0.2 * Math.PI, 0.8 * Math.PI)
        ctx.stroke()
        ctx.globalAlpha = 1
        break
      case "ufc":
        // v1.3.65：UFC 八角笼缩略图 —— 暗场馆里一个八角形笼 + 笼网竖线
        ctx.globalAlpha = 0.1
        ctx.strokeStyle = "#585e68"
        ctx.lineWidth = 2
        for (var x5 = 10; x5 < W; x5 += 24) {
          ctx.beginPath()
          ctx.moveTo(x5, 0)
          ctx.lineTo(x5, horizonY)
          ctx.stroke()
        }
        ctx.globalAlpha = 0.85
        ctx.strokeStyle = "#6a7280"
        ctx.lineWidth = 5
        ctx.beginPath()
        for (var k = 0; k <= 8; k++) {
          var a = k * (Math.PI / 4) + Math.PI / 8
          var rx = W / 2 + Math.cos(a) * Math.min(W, horizonY) * 0.34
          var ry = horizonY / 2 + Math.sin(a) * Math.min(W, horizonY) * 0.34
          if (k === 0) ctx.moveTo(rx, ry)
          else ctx.lineTo(rx, ry)
        }
        ctx.stroke()
        ctx.globalAlpha = 1
        break
      case "room":
      default:
        ctx.globalAlpha = 0.06
        ctx.fillStyle = "#000"
        for (var y5 = 0; y5 < horizonY; y5 += 54) ctx.fillRect(0, y5, W, 2)
        ctx.globalAlpha = 1
        break
    }
  }

  function drawCueMotif(ctx, kind, halfLen, halfTh) {
    var x0 = -halfLen * 0.5,
      x1 = halfLen * 0.5
    ctx.save()
    if (kind === "natural") {
      ctx.globalAlpha = 0.25
      ctx.strokeStyle = "rgba(255,255,255,0.5)"
      ctx.lineWidth = 1.5
      for (var i = -halfTh + 3; i < halfTh; i += 4) {
        ctx.beginPath()
        ctx.moveTo(x0, i + 1)
        ctx.lineTo(x1, i + 1 + (i % 8 ? 1 : -1))
        ctx.stroke()
      }
      ctx.globalAlpha = 1
    } else if (kind === "dragon") {
      ctx.strokeStyle = "#ffd76a"
      ctx.lineWidth = 2
      ctx.globalAlpha = 0.9
      for (var d = 0; d < 5; d++) {
        var cx = x0 + 10 + d * ((x1 - x0) / 5)
        ctx.beginPath()
        ctx.arc(cx, 0, halfTh * 0.9, Math.PI * 0.15, Math.PI * 0.85)
        ctx.stroke()
      }
      ctx.globalAlpha = 1
    } else if (kind === "azure") {
      ctx.strokeStyle = "#9af0ff"
      ctx.lineWidth = 2
      ctx.globalAlpha = 0.85
      for (var w = 0; w < 4; w++) {
        var yy = -halfTh + w * (halfTh * 0.6)
        ctx.beginPath()
        ctx.moveTo(x0, yy)
        ctx.quadraticCurveTo((x0 + x1) / 2, yy - 6, x1, yy)
        ctx.stroke()
      }
      ctx.globalAlpha = 1
    } else if (kind === "minions") {
      ctx.fillStyle = "#1f6fb2"
      roundRect(ctx, x0, -halfTh * 0.7, x1 - x0, halfTh * 1.4, halfTh * 0.7)
      ctx.fill()
      ctx.fillStyle = "#0d3b5a"
      ctx.beginPath()
      ctx.arc((x0 + x1) / 2, 0, halfTh * 0.5, 0, 6.283)
      ctx.fill()
      ctx.fillStyle = "#9af0ff"
      ctx.beginPath()
      ctx.arc((x0 + x1) / 2 - 2, -2, halfTh * 0.22, 0, 6.283)
      ctx.fill()
    } else if (kind === "peppa") {
      ctx.fillStyle = "#ff5e9a"
      ctx.beginPath()
      ctx.arc((x0 + x1) / 2, 0, halfTh * 0.7, 0, 6.283)
      ctx.fill()
      ctx.fillStyle = "#ffd0e2"
      ctx.beginPath()
      ctx.arc((x0 + x1) / 2 - 6, -3, halfTh * 0.22, 0, 6.283)
      ctx.fill()
      ctx.beginPath()
      ctx.arc((x0 + x1) / 2 + 6, -3, halfTh * 0.22, 0, 6.283)
      ctx.fill()
    } else if (kind === "moyunlongque") {
      ctx.strokeStyle = "#e6c878"
      ctx.globalAlpha = 0.6
      ctx.lineWidth = 2
      for (var ml = -halfTh + 2; ml < halfTh; ml += 5) {
        ctx.beginPath()
        ctx.moveTo(x0, ml)
        ctx.lineTo(x1, ml + (ml % 10 ? 2 : -2))
        ctx.stroke()
      }
      ctx.globalAlpha = 1
    } else if (kind === "qingzhutingfeng") {
      ctx.strokeStyle = "rgba(225,245,220,0.7)"
      ctx.lineWidth = 1.5
      for (var qz = 0; qz < 4; qz++) {
        var qy = -halfTh + qz * (halfTh * 0.7)
        ctx.beginPath()
        ctx.moveTo(x0, qy)
        ctx.lineTo(x1, qy)
        ctx.stroke()
      }
    } else if (kind === "fengyuliujin") {
      ctx.strokeStyle = "#caa24a"
      ctx.lineWidth = 2
      for (var fy = 0; fy < 4; fy++) {
        ctx.beginPath()
        ctx.ellipse((x0 + x1) / 2, -halfTh + fy * (halfTh * 0.7), halfTh * 0.45, halfTh * 0.7, 0.3, 0, 6.283)
        ctx.stroke()
      }
    } else if (kind === "qianliyanshan") {
      ctx.strokeStyle = "rgba(30,40,45,0.7)"
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.moveTo(x0, halfTh * 0.2)
      ctx.lineTo((x0 + x1) / 2, -halfTh * 0.3)
      ctx.lineTo(x1, halfTh * 0.1)
      ctx.stroke()
    } else if (kind === "xinghedanmang") {
      ctx.fillStyle = "rgba(180,210,255,0.9)"
      for (var xh = 0; xh < 30; xh++) {
        ctx.fillRect(x0 + Math.random() * (x1 - x0), -halfTh + Math.random() * halfTh * 2, 1.5, 1.5)
      }
    } else if (kind === "nihongsuguang") {
      ctx.strokeStyle = "rgba(255,123,224,0.9)"
      ctx.lineWidth = 3
      ctx.beginPath()
      for (var nt = 0; nt <= 1; nt += 0.1) {
        var nx = (x0 + x1) / 2 + Math.sin(nt * 6) * (halfTh * 0.8)
        var ny = -halfTh + nt * halfTh * 2
        nt === 0 ? ctx.moveTo(nx, ny) : ctx.lineTo(nx, ny)
      }
      ctx.stroke()
    } else if (kind === "xukonglilie") {
      ctx.strokeStyle = "rgba(155,92,255,0.9)"
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(x0, 0)
      for (var xk = 0; xk < 8; xk++) {
        ctx.lineTo(x0 + (x1 - x0) * (xk + 1) / 8, (xk % 2 ? 1 : -1) * halfTh * 0.7)
      }
      ctx.stroke()
    } else if (kind === "youciyeying") {
      ctx.fillStyle = "rgba(184,160,216,0.7)"
      for (var yc = -halfTh + 4; yc < halfTh; yc += 12) {
        ctx.beginPath()
        ctx.moveTo(x0 + 10, yc + 6)
        ctx.lineTo(x0 + 18, yc)
        ctx.lineTo(x0 + 26, yc + 6)
        ctx.closePath()
        ctx.fill()
      }
    } else if (kind === "jinhuofengfeng") {
      ctx.fillStyle = "rgba(255,122,31,0.9)"
      for (var jh = 0; jh < 14; jh++) {
        ctx.beginPath()
        ctx.arc(x0 + Math.random() * (x1 - x0), -halfTh + Math.random() * halfTh * 2, 2, 0, 6.283)
        ctx.fill()
      }
    } else if (kind === "yuntianghuanmeng") {
      ctx.fillStyle = "rgba(255,255,255,0.7)"
      for (var yt = 0; yt < 4; yt++) {
        var yty = -halfTh + yt * (halfTh * 0.7)
        ctx.beginPath()
        ctx.arc((x0 + x1) / 2 - 10, yty, 10, 0, 6.283)
        ctx.arc((x0 + x1) / 2 + 10, yty, 10, 0, 6.283)
        ctx.fill()
      }
    } else if (kind === "bingjingxuepo") {
      ctx.strokeStyle = "rgba(120,180,220,0.8)"
      ctx.lineWidth = 1.5
      for (var bj = 0; bj < 4; bj++) {
        var bjy = -halfTh + bj * (halfTh * 0.7)
        ctx.beginPath()
        ctx.moveTo((x0 + x1) / 2, bjy - 8)
        ctx.lineTo((x0 + x1) / 2, bjy + 8)
        ctx.moveTo((x0 + x1) / 2 - 8, bjy)
        ctx.lineTo((x0 + x1) / 2 + 8, bjy)
        ctx.stroke()
      }
    } else if (kind === "wanxiangquanzhang") {
      ctx.strokeStyle = "rgba(232,200,120,0.85)"
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(x0, -halfTh * 0.5)
      ctx.bezierCurveTo((x0 + x1) / 2, -halfTh, x1, -halfTh * 0.5, x1, 0)
      ctx.stroke()
    } else if (kind === "qilin") {
      ctx.strokeStyle = "#ffb347"
      ctx.lineWidth = 2.5
      ctx.globalAlpha = 0.95
      for (var f = 0; f < 5; f++) {
        var fx = x0 + 8 + f * ((x1 - x0) / 5)
        ctx.beginPath()
        ctx.moveTo(fx, halfTh)
        ctx.quadraticCurveTo(fx + 6, 0, fx, -halfTh)
        ctx.stroke()
      }
      ctx.globalAlpha = 1
    }
    ctx.restore()
  }

  function drawCuePreview(cv, kind, c1, c2, phase) {
    var ctx = cv.getContext("2d")
    var W = cv.width,
      H = cv.height
    var bg = ctx.createLinearGradient(0, 0, 0, H)
    bg.addColorStop(0, shadeColor(c2, -0.05))
    bg.addColorStop(1, shadeColor(c2, -0.18))
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, W, H)
    ctx.save()
    ctx.translate(W / 2, H / 2)
    ctx.rotate(-Math.PI / 4)
    // 杆长按画布较短边收敛，保证 45° 旋转后不出框
    var halfLen = Math.min(W * 0.5, H * 0.7),
      halfTh = H * 0.15
    if (typeof phase === "number") {
      // 模拟球杆绕长轴自转：相位决定厚度方向压缩量（边缘视角最薄），呈现 3D 转动感
      var sy = 0.34 + 0.66 * Math.abs(Math.cos(phase))
      ctx.scale(1, sy)
      ctx.translate(Math.sin(phase) * halfLen * 0.06, 0)
    }
    var g = ctx.createLinearGradient(-halfLen, 0, halfLen, 0)
    g.addColorStop(0, c2)
    g.addColorStop(0.55, c1)
    g.addColorStop(0.85, "#efe0bf")
    g.addColorStop(1, "#f4ead0")
    ctx.fillStyle = g
    roundRect(ctx, -halfLen * 0.92, -halfTh, halfLen * 1.84, halfTh * 2, halfTh)
    ctx.fill()
    ctx.fillStyle = "#caa15a"
    roundRect(ctx, halfLen * 0.62, -halfTh, halfLen * 0.16, halfTh * 2, 3)
    ctx.fill()
    ctx.fillStyle = "#3a6ea5"
    roundRect(ctx, halfLen * 0.78, -halfTh * 0.62, halfLen * 0.12, halfTh * 1.24, 3)
    ctx.fill()
    drawCueMotif(ctx, kind, halfLen, halfTh)
    ctx.restore()
  }

  /**
   * v1.3.103：给卡片挂两类预览。
   *
   * 1）**2D 占位图**（立即、同步、零成本）—— 由 drawScenePreview /
   *    drawCuePreview 手绘。它是"先顶上"的兜底，
   *    保证首屏立刻有图、且 WebGL 不可用时菜单依然可用。
   * 2）**3D 真图**（懒加载、逐张替换）—— 由 skin-preview-3d.js 用游戏内
   *    真实贴图离屏渲染。只有当卡片滚动进视口时才排队渲染，渲染成功就
   *    覆盖掉 2D 占位；失败/不支持则静默保留 2D 图。
   *
   * 为什么不一上来就全部渲染 3D：19 款球杆 + 13 款球桌 + 6 个场景共 38 张，
   * 每张都要建场景、编译着色器、读回像素 —— 一次性做完会明显卡顿。
   * 懒加载 + requestIdleCallback 分片后，用户滑到哪儿才渲染哪儿。
   */
  function applyCardPreviews() {
    // ---- 1) 2D 占位（同步立即出图）----
    Array.prototype.forEach.call(
      document.querySelectorAll("#sceneCards .skin-card"),
      function (card) {
        var sw = card.querySelector(".skin-swatch")
        if (sw && !sw.dataset.pv) {
          var photo = card.getAttribute("data-photo")
          if (photo) {
            // Request D：照片场景用实景照片作缩略图
            var pimg = new Image()
            pimg.onload = function () {
              var cv = makeCanvas(150, 150)
              drawPhotoCover(cv, pimg)
              sw.style.backgroundImage = "url(" + cv.toDataURL() + ")"
            }
            pimg.src = photo
          } else {
            var cv = makeCanvas(150, 150)
            drawScenePreview(cv, card.dataset.pattern, card.dataset.c1, card.dataset.c2)
            sw.style.backgroundImage = "url(" + cv.toDataURL() + ")"
          }
          sw.dataset.pv = "1"
        }
      }
    )
    Array.prototype.forEach.call(
      document.querySelectorAll("#cueThemeCards .skin-card"),
      function (card) {
        var sw = card.querySelector(".skin-swatch")
        if (sw && !sw.dataset.pv) {
          var cv = makeCanvas(150, 150)
          drawCuePreview(cv, card.dataset.pattern, card.dataset.c1, card.dataset.c2)
          sw.style.backgroundImage = "url(" + cv.toDataURL() + ")"
          sw.dataset.pv = "1"
        }
      }
    )

    // ---- 2) 3D 真图（懒加载 + 逐张替换）----
    scheduleCardPreview3D()
  }

  /** v2.6.0：按序加载 webpack 的 three 共享块，完成后 window.THREE 就绪 */
  function injectThreeShared(base, next, fail) {
    var chunks = ["three_core.js", "three_module.js", "three_examples.js", "three_global.js"]
    var i = 0
    function step() {
      if (i >= chunks.length) { next(); return }
      var src = base + chunks[i++]
      var s = document.createElement("script")
      s.src = src
      s.onload = step
      s.onerror = function () { fail(new Error("加载失败: " + src)) }
      document.head.appendChild(s)
    }
    step()
  }

  // ---------- v1.3.103：卡片缩略图的真 3D 渲染 ----------
  //
  // 加载链：three_global.js（复用主包 three 共享块，挂 window.THREE）
  //        → skin-factory.js（挂 window.CueGameSkin：游戏内真实贴图工厂 +
  //           TableGeometry / R 等几何参数；必须在 three 之后注入，原因同
  //           loadCuePreview3DLib 的注释）
  //        → cue-texture-factory.js（挂 window.CueGameCue：球杆贴图与长度）
  //        → skin-preview-3d.js（挂 window.SkinPreview3D，渲染本体）
  //
  // 只在**真的有卡片进入视口**时才加载，菜单首屏不受拖累。
  var skin3DScriptPromise = null
  function loadSkinPreview3DLib() {
    if (skin3DScriptPromise) return skin3DScriptPromise
    skin3DScriptPromise = new Promise(function (resolve, reject) {
      if (window.SkinPreview3D) { resolve(); return }
      var base = window.__APP_ROOT__ || ""
      function inject(src, ok, fail) {
        var s = document.createElement("script")
        s.src = base + src
        s.onload = ok
        s.onerror = function () { fail(new Error("加载失败: " + src)) }
        document.head.appendChild(s)
      }
      // v2.6.0：three 由 webpack 共享块提供，需按 core→module→examples→global 顺序加载
      injectThreeShared(base, function () {
        inject("skin-factory.js", function () {
          inject("cue-texture-factory.js", function () {
            inject("skin-preview-3d.js", function () {
              if (window.SkinPreview3D) resolve()
              else reject(new Error("SkinPreview3D 未定义"))
            }, reject)
          }, reject)
        }, reject)
      }, reject)
    })
    return skin3DScriptPromise
  }

  // 渲染队列：存 {sw, kind, id}，用 IntersectionObserver 投递
  var preview3DQueue = []
  var preview3DRunning = false
  var preview3DObserver = null

  /** 把队列里的任务分批在空闲时段渲染，逐张替换色块背景 */
  function drainPreview3DQueue() {
    if (preview3DRunning || !preview3DQueue.length) return
    preview3DRunning = true
    var P = window.SkinPreview3D
    // v1.4.0：批量 3→8 —— 静态图直出后每张只是一次图片解码（<10ms），
    // 一批 8 张仍远轻于旧版单张 3D 渲染；减少 idle 调度轮数，
    // 面板打开后所有卡片更快收敛。
    var BATCH = 8

    function step() {
      var n = 0
      while (n < BATCH && preview3DQueue.length) {
        var job = preview3DQueue.shift()
        n++
        var sw = job.sw
        // 已经被渲染过（或卡片已从 DOM 移除）就跳过
        if (!sw || !sw.isConnected || sw.dataset.pv3d === "1") continue
        // v1.3.104：预热缓存命中 → 免渲染直接出图（点开面板秒出，不卡顿）
        var cached = getCachedThumb(job.kind, job.id)
        if (cached) {
          sw.style.backgroundImage = "url(" + cached + ")"
          sw.dataset.pv3d = "1"
          continue
        }
        if (cached === null) {
          // 预热时已确认失败：保留 2D 占位，不再重试
          sw.dataset.pv3d = "fail"
          continue
        }
        // v1.4.0：缓存 miss 先试构建期静态图（零渲染开销），
        // 静态缺失才回退运行时渲染 —— 全部异步化，不阻塞空闲分片。
        ;(function (sw, kind, id) {
          ensureThumb(kind, id, function (url) {
            if (!sw.isConnected) return
            if (url) {
              sw.style.backgroundImage = "url(" + url + ")"
              sw.dataset.pv3d = "1"
            } else {
              // 标记"已尝试但失败"，避免反复重试
              sw.dataset.pv3d = "fail"
            }
          })
        })(sw, job.kind, job.id)
      }
      if (preview3DQueue.length) schedule()
      else preview3DRunning = false
    }
    function schedule() {
      if (window.requestIdleCallback) {
        window.requestIdleCallback(step, { timeout: 400 })
      } else {
        window.setTimeout(step, 24)
      }
    }
    schedule()
  }

  /**
   * 建立 IntersectionObserver：卡片进入视口才把它的渲染任务入队。
   * 不支持 IntersectionObserver 的老 WebView 直接退化为「全部入队」，
   * 行为仍正确，只是首屏可能稍慢。
   */
  function scheduleCardPreview3D() {
    if (!preview3DObserver) {
      if (!window.IntersectionObserver) {
        // 老环境：一次性全部入队
        collectPreview3DJobs(function (job) { preview3DQueue.push(job) })
        loadSkinPreview3DLib().then(drainPreview3DQueue, function () {})
        return
      }
      preview3DObserver = new IntersectionObserver(
        function (entries) {
          var added = 0
          entries.forEach(function (en) {
            if (!en.isIntersecting) return
            var job = jobForCard(en.target)
            if (job) {
              preview3DQueue.push(job)
              added++
            }
            preview3DObserver.unobserve(en.target)
          })
          if (added) {
            // 有卡片可见了，才去加载那套 3D 库；加载成功再开始消化队列
            loadSkinPreview3DLib().then(drainPreview3DQueue, function () {})
          }
        },
        { root: null, rootMargin: "120px 0px" }
      )
    }
    collectPreview3DJobs(function (job) {
      preview3DObserver.observe(job.card)
    })
  }

  /** 遍历三类卡片，产出 {card, sw, kind, id} */
  function collectPreview3DJobs(cb) {
    function each(sel, attr, kind) {
      Array.prototype.forEach.call(document.querySelectorAll(sel), function (card) {
        var sw = card.querySelector(".skin-swatch")
        if (!sw) return
        // 已经有 3D 图 / 已尝试过就跳过
        if (sw.dataset.pv3d) return
        var id = card.getAttribute(attr)
        // 有实拍照片的场景不走 3D（照片优先）
        if (kind === "scene" && card.getAttribute("data-photo")) return
        if (!id) return
        cb({ card: card, sw: sw, kind: kind, id: id })
      })
    }
    each("#sceneCards .skin-card", "data-scene", "scene")
    each("#cueThemeCards .skin-card", "data-cuetheme", "cue")
  }

  /** 按卡片元素反查它的渲染任务 */
  function jobForCard(card) {
    var sw = card.querySelector(".skin-swatch")
    if (!sw || sw.dataset.pv3d) return null
    var kind = null
    var id = null
    if (card.hasAttribute("data-scene")) {
      if (card.getAttribute("data-photo")) return null  // 照片场景不渲染 3D
      kind = "scene"; id = card.getAttribute("data-scene")
    } else if (card.hasAttribute("data-cuetheme")) {
      kind = "cue"; id = card.getAttribute("data-cuetheme")
    }
    if (!kind || !id) return null
    return { card: card, sw: sw, kind: kind, id: id }
  }

  var NAME_OF = {
    scene: function (id) {
      var c = document.querySelector('#sceneCards .skin-card[data-scene="' + id + '"]')
      return c ? c.querySelector(".skin-name").textContent : "极简"
    },
    cuetheme: function (id) {
      var c = document.querySelector('#cueThemeCards .skin-card[data-cuetheme="' + id + '"]')
      return c ? c.querySelector(".skin-name").textContent : "经典原木"
    },
  }

  /* ============================================================================
   * v1.3.104：首页三行缩略图改「实物」+ 球杆主题提前预渲染
   *
   * 【问题 1｜首页缩略图非实物】
   *   refreshCustomRows() 原本用 drawScenePreview / drawCuePreview /
   *   drawScenePreview / drawCuePreview 两个 canvas 2D 手绘函数画示意图 —— 与游戏内
   *   真实贴图毫无关系，和二级面板里的 3D 实物缩略图也对不上。
   *
   * 【问题 2｜点开「球杆主题」面板会卡顿一下】
   *   19 张球杆卡片的 3D 图是「滑到可见才渲染」，用户一点开面板，
   *   19 张集中排队 → 肉眼可见的停顿。
   *
   * 【解法】
   *   共用同一套 window.SkinPreview3D。首页空闲时（startup + 2.5s）
   *   先把**球杆主题 20 款**与**首页当前三项**预渲染并缓存到
   *   preview3DCache，之后：
   *     · 首页当前项直接取缓存出图；
   *     · 二级面板卡片命中缓存则**同步秒出**，不再需要排队。
   * ========================================================================== */

  /** kind:id → dataURL 缓存；记录「已试过但失败」（null）避免反复重试 */
  var preview3DCache = {}
  function cacheKey(kind, id) {
    return kind + ":" + id
  }
  /** 取缓存；miss 返回 undefined，hit-but-failed 返回 null */
  function getCachedThumb(kind, id) {
    var k = cacheKey(kind, id)
    return Object.prototype.hasOwnProperty.call(preview3DCache, k) ? preview3DCache[k] : undefined
  }
  /** 渲染并写缓存（失败存 null）。返回 url 或 null。 */
  function renderAndCache(kind, id) {
    var P = window.SkinPreview3D
    if (!P) return null
    var url
    try {
      url = P.renderThumb(kind, id)
    } catch (e) {
      url = null
    }
    preview3DCache[cacheKey(kind, id)] = url
    return url
  }

  /* ============================================================================
   * v1.4.0：缩略图「构建期静态图优先」—— 打开软件不再渲染 3D
   *
   * 用户反馈：「后台渲染一次缩略图，然后各自截图用于缩略图展示，不要每次
   * 打开软件渲染了，太慢了」。构建脚本 tools/render/render-previews.js 在
   * 打包前用 headless chrome 走**同一条** SkinPreview3D 管线把全部 35 张
   * 缩略图渲染成 dist/previews/<kind>-<id>.jpg（260×120 JPEG，与运行时
   * 输出同参数），菜单改为静态图直出：
   *   1. preview3DCache 命中 → 直接用（不变）；
   *   2. 静态文件 previews/<kind>-<id>.jpg 加载成功 → 写缓存直接用，
   *      **零渲染开销**（每张 ~2KB，本地/APK 内加载 <10ms）；
   *   3. 静态缺失（未来新增皮肤未预渲染）→ 回退运行时渲染（原管线保留）。
   */
  /** 静态图加载结果缓存：url（成功）/ null（失败，不重复请求） */
  var staticThumbTried = {}
  function staticThumbPath(kind, id) {
    return "previews/" + kind + "-" + id + ".jpg"
  }
  function loadStaticThumb(kind, id, cb) {
    var k = cacheKey(kind, id)
    if (staticThumbTried[k] !== undefined) {
      cb(staticThumbTried[k])
      return
    }
    var rel = staticThumbPath(kind, id)
    var img = new Image()
    img.onload = function () {
      staticThumbTried[k] = rel
      cb(rel)
    }
    img.onerror = function () {
      staticThumbTried[k] = null
      cb(null)
    }
    img.src = (window.__APP_ROOT__ || "") + rel
  }
  /**
   * 统一异步获取链：缓存 → 静态图 → 运行时渲染兜底。
   * done(url)：成功给 url；彻底失败给 null（调用方保留 2D 占位）。
   */
  function ensureThumb(kind, id, done) {
    var cached = getCachedThumb(kind, id)
    if (cached !== undefined) {
      done(cached)
      return
    }
    loadStaticThumb(kind, id, function (url) {
      if (url) {
        preview3DCache[cacheKey(kind, id)] = url
        done(url)
        return
      }
      loadSkinPreview3DLib().then(function () {
        var u
        try {
          u = renderAndCache(kind, id)
        } catch (e) {
          u = null
        }
        done(u || null)
      }, function () {
        done(null)
      })
    })
  }

  /** 首页当前三项：缓存/静态命中直接出图；否则异步取（先回 2D 占位） */
  function applyHomeThumb(el, kind, id) {
    if (!el || !id) return false
    var url = getCachedThumb(kind, id)
    if (url !== undefined) {
      if (url) {
        el.style.backgroundImage = "url(" + url + ")"
        return true
      }
      return false
    }
    // v1.4.0：不再同步渲染（这正是「打开软件太慢」的来源）——
    // 本帧先回 false 让 2D 占位上屏，静态图/渲染完成后异步替换。
    ensureThumb(kind, id, function (u) {
      if (u && el.isConnected) {
        el.style.backgroundImage = "url(" + u + ")"
      }
    })
    return false
  }

  /** 首页空闲预热：球杆 20 款 + 首页当前三项（分片在 idle 里跑） */
  var preview3DWarmed = false
  function warmUpPreviews() {
    if (preview3DWarmed) return
    preview3DWarmed = true
    loadSkinPreview3DLib().then(function () {
      var P = window.SkinPreview3D
      if (!P || !P.warmUp) return
      try {
        P.warmUp()
      } catch (e) {}
      // 预热清单：先把球杆主题全部渲染好，再补首页当前的两项非球杆皮肤
      var jobs = []
      Array.prototype.forEach.call(
        document.querySelectorAll("#cueThemeCards .skin-card[data-cuetheme]"),
        function (c) {
          jobs.push({ kind: "cue", id: c.getAttribute("data-cuetheme") })
        }
      )
      var curScene = settings.scene || "min"
      var sceneCard = document.querySelector('#sceneCards .skin-card[data-scene="' + curScene + '"]')
      // 有实拍照片的场景首页缩略图也用照片，不必预热 3D
      if (!(sceneCard && sceneCard.getAttribute("data-photo"))) {
        jobs.push({ kind: "scene", id: curScene })
      }

      // v1.4.0：预热 = 静态图预载（每张 ~2KB，纯图片解码，无 3D 渲染）。
      // 仅当静态缺失时才经 ensureThumb 的兜底分支触发运行时渲染。
      var WARM_BATCH = 10
      function step() {
        var n = 0
        while (n < WARM_BATCH && jobs.length) {
          var j = jobs.shift()
          n++
          if (getCachedThumb(j.kind, j.id) !== undefined) continue
          ensureThumb(j.kind, j.id, function () {})
        }
        if (jobs.length) {
          if (window.requestIdleCallback) window.requestIdleCallback(step, { timeout: 500 })
          else window.setTimeout(step, 32)
        } else {
          // 预热完成后，把首页三行换成实物缩略图
          refreshHomeThumbs()
        }
      }
      if (window.requestIdleCallback) window.requestIdleCallback(step, { timeout: 500 })
      else window.setTimeout(step, 32)
    }, function () {})
  }

  /** 只刷新首页三行的缩略图（不碰文案），优先用缓存 */
  function refreshHomeThumbs() {
    var ts = $("thumbScene")
    if (ts) {
      var sc = document.querySelector('#sceneCards .skin-card[data-scene="' + (settings.scene || "min") + '"]')
      if (sc) {
        var photo = sc.getAttribute("data-photo")
        if (photo) {
          // 照片场景：仍用实景照片（3D 场景是示意，照片才是实物）
          var pimg = new Image()
          pimg.onload = function () {
            var cv = makeCanvas(92, 92)
            drawPhotoCover(cv, pimg)
            ts.style.backgroundImage = "url(" + cv.toDataURL() + ")"
          }
          pimg.src = photo
        } else if (!applyHomeThumb(ts, "scene", sc.getAttribute("data-scene"))) {
          var cv0 = makeCanvas(92, 92)
          drawScenePreview(cv0, sc.dataset.pattern, sc.dataset.c1, sc.dataset.c2)
          ts.style.backgroundImage = "url(" + cv0.toDataURL() + ")"
        }
      }
    }
    var tc = $("thumbCue")
    if (tc) {
      var cid = settings.cueTheme || "natural"
      if (!applyHomeThumb(tc, "cue", cid)) {
        var cc = document.querySelector('#cueThemeCards .skin-card[data-cuetheme="' + cid + '"]')
        if (cc) {
          var cv2 = makeCanvas(92, 92)
          drawCuePreview(cv2, cc.dataset.pattern, cc.dataset.c1, cc.dataset.c2)
          tc.style.backgroundImage = "url(" + cv2.toDataURL() + ")"
        }
      }
    }
  }

  /** 刷新首页「外观定制」三行的缩略图与当前值（item 4） */
  function refreshCustomRows() {
    // 文案先更新（同步、无副作用）
    if ($("valScene")) $("valScene").textContent = NAME_OF.scene(settings.scene)
    if ($("valCue")) $("valCue").textContent = NAME_OF.cuetheme(settings.cueTheme)
    // 缩略图：优先取预热缓存出「实物」图，未命中则回退 2D 占位
    refreshHomeThumbs()
  }

  /* ---------------- 启动游戏 ---------------- */

  /**
   * v1.5.1：与游戏内 Settings.hasSeenGuide() 对齐的三通道判定。
   * 顺序：globalThis 内存标记 → 菜单内存 settings → localStorage 独立 key。
   * 任一为真即视为已看过引导（引导一旦看过就永不自动再弹）。
   */
  function hasSeenGuideLocal() {
    if (globalThis.__billiardsSeenGuide === true) return true
    if (settings && settings.seenGuide) return true
    try {
      if (localStorage.getItem("billiards_cn_seenGuide_v1") === "1") {
        settings.seenGuide = true
        return true
      }
    } catch (e) { /* localStorage 不可用时忽略 */ }
    return false
  }

  function startGame() {
    // v1.23.10：从首页进入永远是一轮新的系列赛，先清掉上一轮残留的开球权记录。
    // 旧版只靠局内「返回主菜单」清理，而退出确认弹窗只清了系列赛比分，
    // 导致 breakorder 记录跨轮残留：
    //   · 记录还在且玩法相同 → 首局直接按「上一局胜者」算，「首局开球」选项失效；
    //   · 记录玩法不匹配     → 退回玩家开球，「轮流开球」看起来失效。
    // 结算面板的「继续对战 / 再来一局」不经过首页，记录不受影响，跨局开球照旧。
    try {
      localStorage.removeItem("billiards_cn_breakorder_v1")
      localStorage.removeItem("billiards_cn_series_v1")
    } catch (e) {}
    // v1.20.8：兜底 —— 任何路径下都不把被关闭的玩法带进对局页
    if (isRuleLocked(selectedRule)) selectedRule = "eightball"
    var params = []
    params.push("ruletype=" + encodeURIComponent(selectedRule))
    // v2.0.0：自由训练是纯单人摆球练球 —— 不带对手、不联机，强制走练习模式
    var isTraining = selectedRule === "freetraining"
    if (isTraining) {
      params.push("practice=true")
    } else if (selectedOpponent === "lan") {
      // v1.23.32：联机时主「开始游戏」按钮也走首页建房等待，不再直接跳对局页
      startLanHostOnHome()
      return
    } else if (selectedOpponent !== "solo") {
      params.push("bot=" + encodeURIComponent(selectedOpponent))
      if (settings.turnTimer && settings.turnTimer > 0) {
        params.push("timer=" + settings.turnTimer)
      }
    } else {
      // 落袋类玩法在无对手时进入自由练习
      params.push("practice=true")
    }

    // 分步实操新手引导：仅首次安装或手动「重新打开新手引导」后自动显示一次。
    // 由游戏内引导完成时写入 seenGuide，之后进入任何对局都不再自动弹出。
    //
    // v1.5.1：这里改用与 Settings.hasSeenGuide() 完全一致的三通道判定。
    // 此前只看内存 settings.seenGuide，而游戏内 Tutorial.finish() 是
    // 「内存标记 + 主 key + 独立 key」三路写入 —— 只要主 key 落盘失败而
    // 菜单页恰好在独立 key 同步前读取，就会误判为「没看过」→ 又拼 tutorial=1。
    // 另：tutorial=1 只在真正首局拼上，重开对局不再重复携带（见 notification.ts
    // 的 RESTART_DROP_PARAMS）。
    if (!hasSeenGuideLocal()) {
      params.push("tutorial=1")
    }
    location.replace("play.html?" + params.join("&"))
  }

  /** 轻量 toast 提示（不依赖外部库）；duration 可选，长路径提示给更久 */
  function showToast(msg, duration) {
    try {
      var el = document.createElement("div")
      // v1.20.9：样式交给 CSS（.menu-toast），跟随 --notification-* 主题 token。
      // 旧实现把深蓝底 + 金边写死在行内，象牙纸主题下与页面完全脱节。
      el.className = "menu-toast"
      el.textContent = msg
      document.body.appendChild(el)
      setTimeout(function () {
        el.style.opacity = "0"
        setTimeout(function () {
          if (el.parentNode) el.parentNode.removeChild(el)
        }, 280)
      }, duration || 1800)
    } catch (e) {}
  }

  /** 从设置页「重新打开新手引导」：v1.2.9 #F4 / v1.2.11 #F6
   *  不再直接进入游戏——只把「已看过新手引导」复位，
   *  下次用户自行进入对局（任意玩法）时即会显示引导；由用户自行操作，不自动开局。
   *  v1.2.11 #F6：原实现只改 localStorage + globalThis，未更新内存 settings.seenGuide，
   *  导致 startGame() 里 !settings.seenGuide 判定仍为 false（不传 tutorial=1）→ 引导永不显示。
   *  现在同步复位内存 settings.seenGuide，确保下次进对局 forceTutorial=true。 */
  function replayTutorial() {
    settings.seenGuide = false
    saveSettings(settings)
    try {
      localStorage.removeItem("billiards_cn_seenGuide_v1")
    } catch (e) {}
    try {
      globalThis.__billiardsSeenGuide = false
    } catch (e) {}
    showToast("已开启新手引导，进入对局即可看到")
  }

  /* ---------------- 初始化 ---------------- */

  // v1.3.19：应用界面语言并刷新依赖语言的动态内容
  function applyLang(l) {
    setLang(l)
    // v1.21.3：同步内存里的 settings，否则之后任意一次 saveSettings(settings)
    // 都会把旧语言写回存档，刚切的语言被悄悄还原。
    settings.language = l === "en" ? "en" : "zh"
    localize(document, l)
    renderQualityOptions()
    if ($("qualityHint")) $("qualityHint").textContent = QH(settings.lod)
    syncAimLineModeButtons()
    if ($("setAimSensitivityVal")) {
      var siLang = AIM_SENS_STEPS.indexOf(settings.aimSensitivity)
      $("setAimSensitivityVal").textContent = AS(siLang < 0 ? 1 : siLang)
    }
    // v1.18.22：切换语言后「不限制 / Unlimited」需按新语言重刷
    if ($("setFpsCap")) {
      var fvLang = typeof settings.fpsCap === "number" ? settings.fpsCap : 60
      var fiLang = FPS_STEPS.indexOf(fvLang)
      if (fiLang < 0) fiLang = 1
      if ($("setFpsCapVal")) $("setFpsCapVal").textContent = FL(FPS_STEPS[fiLang])
    }
    refreshCustomRows()
    // v1.3.60：语言分段控件已随「语言」整组从设置面板移除，此处不再回写选中态
    if (currentRuleForLang) showModeRules(currentRuleForLang)
    // 通知父页面（游戏内覆盖层）语言已变更
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ type: "billiards-language", language: l }, "*")
      }
    } catch (e) {}
  }

  // v1.4.5 修复「偶发首页点击开始游戏无反应」：
  // 原 init() 把 btnStart/btnGuide/btnSettings 的绑定放在**最后一步**，
  // 前面 localize/initModes/initLanPanel/initSettingsPanel 等十几个子步骤
  // 任何一步在特定设置状态/特定 WebView 上抛异常，按钮就永远不会被绑定 ——
  // 表现即「点开始游戏没反应」。现改为：init() 一进来先绑核心三键（防重复
  // 绑定），再依次做其余初始化；每个子步骤独立 try-catch，一步失败不拖垮
  // 全部（其余入口按钮也尽量保住）。
  var __coreBound = false
  function bindCoreButtons() {
    if (__coreBound) return
    __coreBound = true
    try {
      $("btnStart").addEventListener("click", function () {
        buzz(15)
        startGame()
      })
      $("btnGuide").addEventListener("click", function () {
        showScreen("guide")
      })
      $("btnSettings").addEventListener("click", function () {
        syncSettingsUI()
        showScreen("settings")
      })
    } catch (e) {
      try {
        console.error("[menu] 核心按钮绑定失败", e)
      } catch (e2) {}
    }
  }

  /** 单个子初始化的隔离执行：失败只记日志，不中断后续步骤 */
  function safeInit(name, fn) {
    try {
      fn()
    } catch (e) {
      try {
        console.error("[menu] init 步骤失败: " + name, e)
      } catch (e2) {}
    }
  }

  /**
   * v1.5.0：把回调推到「首帧绘制完成之后」再执行。
   * 双 rAF 保证浏览器已经完成一次真实绘制，再套一层 setTimeout(0) 让排在前面的
   * 微任务/渲染收尾先跑完。用于把非首屏的初始化挪出首屏关键路径。
   */
  function deferAfterFirstPaint(fn) {
    if (typeof window.requestAnimationFrame !== "function") {
      window.setTimeout(fn, 0)
      return
    }
    window.requestAnimationFrame(function () {
      window.requestAnimationFrame(function () {
        window.setTimeout(function () {
          try { fn() } catch (e) {}
        }, 0)
      })
    })
  }

  function init() {
    // v1.4.5：核心按钮最先绑定 —— 之后任何初始化失败都不影响「开始游戏」
    bindCoreButtons()
    // 主题按钮（设置页）尽早绑定，不等二级屏延后初始化
    safeInit("initThemeButtons", initThemeButtons)
    // v1.3.12：外观定制双端均默认展开。
    // HTML 里 <details id="customDetails" open> 已默认展开；不再对 APP 端（html.in-app）
    // 强制收回，用户要求"app 端外观定制不要折叠"。

    // v1.4.5：每个子步骤独立隔离 —— 任一失败只记日志，不再中断后续绑定
    safeInit("localize", function () {
      localize(document, curLang())
    })
    safeInit("initModes", initModes)
    safeInit("initOpponents", initOpponents)

    // v1.5.0：首屏只做「首页看得到的东西」。
    // 以下初始化都属于**二级页面**（外观定制 / 球杆主题 / 场景 / 回放 / 设置面板），
    // 玩家在首页根本看不到，却和首屏抢主线程 —— 返回主菜单时这段是白付的成本。
    // 现统一延后到首帧绘制完成之后执行（见 deferAfterFirstPaint）：
    // 首页可见内容不变、可点按钮（开始游戏/玩法/难度）在首帧前就已绑定完毕，
    // 二级面板的渲染延后几十毫秒，用户点开时早已就绪（点开二级页本身就要几百毫秒）。
    deferAfterFirstPaint(function () {
      safeInit("initLanPanel", initLanPanel)
      safeInit("initSettingsPanel", initSettingsPanel)
      safeInit("initSettingsIndex", initSettingsIndex)
      // v1.23.24：比分栏版式按钮（设置页「比分栏样式」三选一）
      safeInit("initScoreLayout", initScoreLayoutButtons)
      safeInit("initControlScheme", initControlSchemeButtons)
      safeInit("initCueThemes", initCueThemes)
      safeInit("initScenes", initScenes)
      // v1.2.12：恢复首页「查看回放」按钮绑定（v1.2.11 #3 误删 initMyReplays 时一并丢失）
      safeInit("initReplays", initReplays)
      safeInit("applyCardPreviews", applyCardPreviews)
      safeInit("refreshCustomRows", refreshCustomRows)
    })

    // 首页「外观定制」二级菜单入口（item 4）
    // 修复：原型首页卡片是纯 .skin-card（无 .menu-row），旧选择器一个都选不到
    // → 点击无反应。改用 #customRows 下的 data-target 精确绑定，不依赖会被换掉的类名。
    Array.prototype.forEach.call(
      document.querySelectorAll("#customRows [data-target]"),
      function (row) {
        row.addEventListener("click", function () {
          buzz(10)
          showScreen(row.getAttribute("data-target"))
        })
      }
    )

    // v1.3.104：首页空闲时预渲染球杆主题等，点开二级面板即秒出（消除卡顿）
    // 延后 2.5s，避开首屏启动竞争
    window.setTimeout(warmUpPreviews, 2500)

    // v1.4.5：btnStart/btnGuide/btnSettings 已提前到 init() 开头绑定（见 bindCoreButtons），
    // 此处原绑定代码删除，避免重复绑定导致一次点击触发两次 startGame。

    // v1.3.60：语言分段控件已从设置面板移除（DOM 一并删除），绑定代码同步移除。

    var licenseBtn = $("btnLicense")
    if (licenseBtn) {
      licenseBtn.addEventListener("click", function () {
        showScreen("license")
      })
    }

    // v2.4.9：游戏内变更履历只放当前版本，点「变更履历」就地展开，不另起屏/弹窗；
    // 展开后增加「查看在线完整变更履历」按钮，交给系统浏览器打开在线归档页。
    var CHANGELOG_ONLINE_URL =
      "https://a7b9dc0cd0da80587.app.workbuddy.host/changelog.html?sharecode=I67DJCFW6E"
    var changelogInline = $("changelogInline")
    var changelogBtn = $("btnChangelog")
    if (changelogBtn && changelogInline) {
      changelogBtn.addEventListener("click", function () {
        buzz(15)
        var willOpen = changelogInline.hidden
        changelogInline.hidden = !willOpen
        changelogBtn.setAttribute("aria-expanded", willOpen ? "true" : "false")
        changelogBtn.textContent = willOpen ? "收起变更履历" : "变更履历"
        if (willOpen) injectChangelog(function () {})
      })
    }
    var changelogOnlineBtn = $("btnChangelogOnline")
    if (changelogOnlineBtn) {
      changelogOnlineBtn.addEventListener("click", function () {
        buzz(15)
        var url = changelogOnlineBtn.getAttribute("data-url") || CHANGELOG_ONLINE_URL
        try {
          window.open(url, "_blank")
        } catch (e) {
          if (copyText(url)) flashLabel(changelogOnlineBtn, "已复制链接")
        }
      })
    }

    // ---------- 关于页：GitHub 项目链接 ----------
    // WebView 内不加载外链（应用保持纯离线），点击后交给系统浏览器打开；
    // 若设备没有可用浏览器，则退化为复制链接到剪贴板。
    var GITHUB_URL = "https://github.com/huang336-cc/taiqiu_offline"

    function copyText(text) {
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text)
          return true
        }
      } catch (e) {
        /* 继续走兜底方案 */
      }
      try {
        var ta = document.createElement("textarea")
        ta.value = text
        ta.style.position = "fixed"
        ta.style.opacity = "0"
        document.body.appendChild(ta)
        ta.select()
        var ok = document.execCommand("copy")
        document.body.removeChild(ta)
        return ok
      } catch (e) {
        return false
      }
    }

    function flashLabel(btn, text) {
      if (!btn || btn.dataset.flashing === "1") return
      var old = btn.textContent
      btn.dataset.flashing = "1"
      btn.textContent = text
      setTimeout(function () {
        btn.textContent = old
        btn.dataset.flashing = "0"
      }, 1400)
    }

    var githubBtn = $("btnGithub")
    if (githubBtn) {
      githubBtn.addEventListener("click", function () {
        buzz(15)
        var url = githubBtn.getAttribute("data-url") || GITHUB_URL
        try {
          window.open(url, "_blank")
        } catch (e) {
          copyText(url)
        }
      })
    }

    // 「查看 GitHub Release 更新」：同样交给系统浏览器打开 Release 页
    var releasesBtn = $("btnReleases")
    if (releasesBtn) {
      releasesBtn.addEventListener("click", function () {
        buzz(15)
        var url =
          releasesBtn.getAttribute("data-url") ||
          GITHUB_URL + "/releases"
        try {
          window.open(url, "_blank")
        } catch (e) {
          copyText(url)
        }
      })
    }

    // v1.2.11 #F5：删除「复制链接」按钮的绑定（按钮已从 HTML 移除）。

    // 关于 / 许可页里的 <a> 外链，统一走系统浏览器
    var extLinks = document.querySelectorAll("a.ext-link")
    Array.prototype.forEach.call(extLinks, function (a) {
      a.addEventListener("click", function (ev) {
        ev.preventDefault()
        buzz(10)
        try {
          window.open(a.getAttribute("href"), "_blank")
        } catch (e) {
          copyText(a.getAttribute("href"))
        }
      })
    })

    var replayBtn = $("btnReplayTutorial")
    if (replayBtn) {
      replayBtn.addEventListener("click", function () {
        buzz(15)
        replayTutorial()
      })
    }

    // data-back 可指定返回目标，缺省回主页
    // v1.5.1：走 goBackScreen（history.back + popstate 落 UI），
    // 让「点返回按钮」与「按系统返回键」走同一条路径、栈状态一致。
    var backs = document.querySelectorAll("[data-back]")
    Array.prototype.forEach.call(backs, function (b) {
      b.addEventListener("click", function () {
        goBackScreen(b.getAttribute("data-back") || "home")
      })
    })

    var v = $("versionText")
    if (v) v.style.display = "none"

    // 用构建时注入的 __BILLIARDS_VERSION__ 同步刷新「关于」页的版本单元格，
    // 避免 HTML 里的硬编码版本号随着打包逐渐过期。
    var versionCell = $("versionCell")
    if (typeof window.__BILLIARDS_VERSION__ === "string") {
      var raw = window.__BILLIARDS_VERSION__
      // "1.1.0-26080504" → 显示主版本号；如需详细可改成 raw
      var main = raw.split("-")[0]
      if (versionCell) {
        if (main) versionCell.textContent = main
        versionCell.title = raw
      }
      // v1.23.34：首页左上角标题右下角的小字版本号，随 OTA 自动同步
      var brandVer = $("brandVer")
      if (brandVer && main) {
        brandVer.textContent = "v" + main
        brandVer.title = "当前版本 " + raw
      }
    }
  }

  /* ---------------- 球杆主题卡片（item 2） ---------------- */

  /* ===================== 球杆 3D 预览（原生 WebGL，不引 three.js） ===================== */
  // 生成球杆皮展开纹理：宽=周向(256) 高=杆长(1024)，轴向渐变 + 纹样
  function makeCueSkinCanvas(kind, c1, c2) {
    var W = 256, H = 1024
    var cv = makeCanvas(W, H)
    var ctx = cv.getContext("2d")
    // 轴向渐变底（皮头在底端=亮木色）
    var g = ctx.createLinearGradient(0, 0, 0, H)
    g.addColorStop(0.0, c2)
    g.addColorStop(0.5, c1)
    g.addColorStop(0.82, "#efe0bf")
    g.addColorStop(1.0, "#f4ead0")
    ctx.fillStyle = g
    ctx.fillRect(0, 0, W, H)
    // 纹样：drawCueMotif 的 x=杆长 y=厚度，旋转 -90° 映射到 展开图(宽=周 高=轴)
    ctx.save()
    ctx.translate(W / 2, H / 2)
    ctx.rotate(-Math.PI / 2)
    // 调用前把全局 alpha 等状态交给 drawCueMotif（其内部自带 save/restore）
    try { drawCueMotif(ctx, kind, H, W / 2) } catch (e) {}
    ctx.restore()
    // 两端金属环
    ctx.fillStyle = "#caa15a"
    ctx.fillRect(0, H * 0.84, W, H * 0.05)
    ctx.fillStyle = "#3a6ea5"
    ctx.fillRect(0, H * 0.90, W, H * 0.035)
    return cv
  }

  // 极简 mat4 工具
  function m4identity() { return [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1] }
  function m4mul(a, b) {
    var o = new Array(16)
    for (var r = 0; r < 4; r++) for (var c = 0; c < 4; c++) {
      o[r*4+c] = a[r*4+0]*b[0*4+c] + a[r*4+1]*b[1*4+c] + a[r*4+2]*b[2*4+c] + a[r*4+3]*b[3*4+c]
    }
    return o
  }
  function m4perspective(fovy, asp, n, f) {
    var t = 1 / Math.tan(fovy / 2)
    return [t/asp,0,0,0, 0,t,0,0, 0,0,(f+n)/(n-f),-1, 0,0,(2*f*n)/(n-f),0]
  }
  function m4translate(x, y, z) { var m = m4identity(); m[12]=x; m[13]=y; m[14]=z; return m }
  function m4rotX(a){var c=Math.cos(a),s=Math.sin(a);return[1,0,0,0,0,c,-s,0,0,s,c,0,0,0,0,1]}
  function m4rotY(a){var c=Math.cos(a),s=Math.sin(a);return[c,0,s,0,0,1,0,0,-s,0,c,0,0,0,0,1]}

  // 生成圆柱侧面顶点（轴沿 Y，半径 rad，高 hgt，seg 段），返回 {pos,nrm,uv,idx}
  function buildCylinder(rad, hgt, seg) {
    var pos = [], nrm = [], uv = [], idx = []
    var y0 = -hgt/2, y1 = hgt/2
    for (var i = 0; i <= seg; i++) {
      var u = i / seg
      var ang = u * Math.PI * 2
      var cx = Math.cos(ang), cz = Math.sin(ang)
      // 两个端点（底/顶）同 uv.u，v=0/1
      pos.push(rad*cx, y0, rad*cz); nrm.push(cx,0,cz); uv.push(u, 0)
      pos.push(rad*cx, y1, rad*cz); nrm.push(cx,0,cz); uv.push(u, 1)
    }
    for (var i = 0; i < seg; i++) {
      var a = i*2, b = i*2+1, c = i*2+2, d = i*2+3
      idx.push(a,b,d, a,d,c)
    }
    return { pos:new Float32Array(pos), nrm:new Float32Array(nrm), uv:new Float32Array(uv), idx:new Uint16Array(idx) }
  }

  // 球杆主题预览：电影级写实 3D（three.js）。
  // 按需加载 three_global.js（复用主包 three 共享块，挂 window.THREE）
  //   → cue-texture-factory.js（挂 window.CueGameCue：游戏内真实球杆的贴图工厂与几何参数。
  //     必须在 three 之后注入——打包时 three 是外部依赖，产物会把 window.THREE 提升为
  //     模块级常量，先注入就会拿到 undefined）
  //   → cue-preview-3d.js（挂 window.CuePreview3D，预览本体），
  // 仅首次预览时加载一次。关键：WebGLRenderer 整个页面生命周期只创建一次、永不销毁——
  // 松手只停旋转，不 dispose，避免真机 WebView「第二次新建 context 失败/丢失」导致白屏。
  var cueViewer3D = null          // CuePreview3D 实例（只创建一次，复用）
  var cue3DScriptPromise = null   // 脚本加载 Promise（缓存，只加载一次）
  function loadCuePreview3DLib() {
    if (cue3DScriptPromise) return cue3DScriptPromise
    cue3DScriptPromise = new Promise(function (resolve, reject) {
      if (window.CuePreview3D) { resolve(); return }
      var base = (window.__APP_ROOT__ || "")  // 发布目录根（默认空串=同源）
      function inject(src, ok, fail) {
        var s = document.createElement("script")
        s.src = base + src
        s.onload = ok
        s.onerror = function () { fail(new Error("加载失败: " + src)) }
        document.head.appendChild(s)
      }
      // v2.6.0：复用主包 three 共享块，不加载重复的 three.standalone.js
      injectThreeShared(base, function () {
        inject("cue-texture-factory.js", function () {
          inject("cue-preview-3d.js", function () {
            if (window.CuePreview3D) resolve()
            else reject(new Error("CuePreview3D 未定义"))
          }, reject)
        }, reject)
      }, reject)
    })
    return cue3DScriptPromise
  }
  // WebGL 不可用 / 加载失败时，在预览窗内给出明确提示（纯 3D 路径，不做 2D 降级）
  function showCuePreviewError(msg) {
    var cv = $("cuePreview3D")
    if (cv) {
      var ctx = cv.getContext("2d")
      if (ctx) {
        ctx.fillStyle = "#0a0e18"; ctx.fillRect(0, 0, cv.width, cv.height)
        ctx.fillStyle = "#8fa6d8"; ctx.font = "13px sans-serif"; ctx.textAlign = "center"
        ctx.fillText(msg || "无法显示 3D 预览", cv.width / 2, cv.height / 2)
      }
    }
  }

  // 球杆主题预览（v1.3.52）：点击「已选中的卡片」全屏弹出，单指拖动旋转 / 双指捏合缩放。
  // 【红线】关闭时只 stop()，绝不 dispose / 销毁 WebGL 上下文——v1.3.32 的
  // 「第二次预览白屏」就是销毁后重建 context 失败导致的。
  var cueOverlay = null
  var cuePushedHistory = false // 本次预览是否为返回键压过一条历史
  /**
   * 关闭全屏预览。
   * @param {boolean} [fromPopState] 是否由 popstate 触发。是则不能再调 history.back()，
   *   否则会多退一步、直接退出菜单页。
   */
  function closeCuePreviewOverlay(fromPopState) {
    if (!cueOverlay) cueOverlay = $("cuePreviewOverlay")
    if (!cueOverlay) return
    if (!cueOverlay.classList.contains("active")) return
    cueOverlay.classList.remove("active")
    // 只停渲染，绝不 dispose / 释放 WebGL 上下文（见上方红线）
    if (cueViewer3D && cueViewer3D.stop) cueViewer3D.stop()
    // 清掉为返回键压入的那条历史，避免关闭后残留一次空返回
    if (cuePushedHistory) {
      cuePushedHistory = false
      if (!fromPopState) {
        try {
          // 这次 back 只是为了清掉预览压的那条历史，别让它再退一级子屏
          screenSuppressPop = true
          history.back()
        } catch (e) { /* 忽略 */ }
      }
    }
  }
  /**
   * 全屏预览的三种关闭方式：✕ 按钮 / Android 返回键 / Esc。
   * 不做「点遮罩关闭」——画布几乎铺满屏幕，没有稳定的遮罩区可点。
   */
  function bindCuePreviewClose() {
    document.addEventListener("click", function (e) {
      var t = e.target
      if (t && t.closest && t.closest("[data-close-cue-preview]")) closeCuePreviewOverlay()
    })
    window.addEventListener("popstate", function () {
      if (cuePushedHistory) closeCuePreviewOverlay(true)
    })
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" || e.keyCode === 27) closeCuePreviewOverlay()
    })
  }
  function showCuePreviewOverlay(themeId) {
    if (!cueOverlay) cueOverlay = $("cuePreviewOverlay")
    if (!cueOverlay) return
    var card = document.querySelector(
      '#cueThemeCards .skin-card[data-cuetheme="' + themeId + '"]'
    )
    var kind = card ? card.getAttribute("data-pattern") : "natural"
    var c1 = card ? card.getAttribute("data-c1") : "#d2b48c"
    var c2 = card ? card.getAttribute("data-c2") : "#1a1a1a"
    // 顶栏显示主题名：全屏预览要让用户一眼知道在看哪一款
    var nameEl = $("cuePreviewName")
    if (nameEl) {
      var nameSpan = card ? card.querySelector(".skin-name") : null
      nameEl.textContent = nameSpan ? nameSpan.textContent : ""
    }
    cueOverlay.classList.add("active")
    // 为返回键压一条历史：Android 主 Activity 对非 play 页面走
    // webView.canGoBack() ? goBack() : finish()，压一条就能让返回键先关预览，
    // 无需改 Java（改 Java 会影响「菜单页返回 = 退出应用」的现有行为）。
    if (!cuePushedHistory) {
      try {
        history.pushState({ cuePreview: true }, "", location.href)
        cuePushedHistory = true
      } catch (e) { /* 个别环境不支持 pushState，退化为返回键直接退出页面 */ }
    }
    // 双 rAF 确保浮层布局完成、预览 canvas 有真实尺寸后再初始化 3D 渲染器。
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        if (!cueOverlay.classList.contains("active")) return
        var cv = $("cuePreview3D")
        if (!cv) return
        // 主题色：c1=杆身主色, c2=握把/杆尾深色；金属色和皮头色从主题派生
        var wood = c1 || "#d2b48c", dark = c2 || "#1a1a1a"
        // 简单派生：金属色 = 主色提亮偏暖；皮头色 = 深色再压暗
        function hexToRgb(h) {
          var n = parseInt((h || "#000000").replace("#", ""), 16)
          return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }
        }
        function rgbToHex(c) {
          return "#" + ((1 << 24) + (c.r << 16) + (c.g << 8) + c.b).toString(16).slice(1)
        }
        function clamp(v) { return Math.max(0, Math.min(255, Math.round(v))) }
        function deriveMetal(hex) {
          var c = hexToRgb(hex)
          var lum = 0.299 * c.r + 0.587 * c.g + 0.114 * c.b
          if (lum < 60) return "#c9a24b" // 深色主题用经典金
          return rgbToHex({
            r: clamp(c.r * 1.25 + 25),
            g: clamp(c.g * 1.12 + 10),
            b: clamp(c.b * 0.95)
          })
        }
        function deriveTip(hex) {
          var c = hexToRgb(hex)
          return rgbToHex({ r: clamp(c.r * 0.5), g: clamp(c.g * 0.5), b: clamp(c.b * 0.5) })
        }
        loadCuePreview3DLib().then(function () {
          if (!cueOverlay.classList.contains("active")) return
          // 只创建一次 renderer（首次），之后复用，避免真机第二次新建 context 失败
          if (!cueViewer3D) {
            cueViewer3D = new window.CuePreview3D(cv)
            try {
              cueViewer3D.init()   // WebGL 不可用会在此抛出（仅首次可能）
            } catch (err) {
              cueViewer3D = null   // 初始化失败：丢弃半成品，走错误提示
              throw err
            }
          }
          // v1.3.54：先按游戏内 ID 建真实球杆（几何 + 分区贴图），再补倒影压暗色。
          // setTheme 只记颜色、不重建；重建由 setCueTheme 触发，一次打开只建一遍。
          cueViewer3D.setTheme(wood, dark, deriveMetal(wood), deriveTip(dark), kind)
          cueViewer3D.setCueTheme(themeId, settings.skin, "classic")
          // 每次打开都重置到统一的展示角度，便于横向对比不同主题
          if (cueViewer3D.resetView) cueViewer3D.resetView()
          // v1.3.52：取消自动旋转，改为按需渲染一帧（视角完全由手指控制）
          if (cueViewer3D.requestRender) cueViewer3D.requestRender()
        }).catch(function (e) {
          // 纯 3D 路径：加载或 WebGL 失败时给出明确提示，不降级 2D
          console.error("[cuePreview] 3D 预览失败:", e)
          showCuePreviewError(e && /WebGL/i.test(String(e)) ? "当前设备不支持 WebGL" : "无法加载 3D 预览")
        })
      })
    })
  }

  function initCueThemes() {
    var cards = document.querySelectorAll("#cueThemeCards .skin-card")
    if (!cards.length) return
    function syncActive() {
      Array.prototype.forEach.call(cards, function (c) {
        c.classList.toggle(
          "active",
          c.getAttribute("data-cuetheme") === (settings.cueTheme || "natural")
        )
      })
      // v1.3.59：游戏设置里的 #setCueTheme 已移除，无需再回写
      refreshCustomRows()
    }
    // v1.3.52：触发方式由「长按 380ms」改为「点两下」——第一下选中主题，
    // 第二下点已选中的卡片开全屏预览。长按那套（pressTimer / longFired /
    // pointerdown-up-cancel-leave 四个监听，以及 document 上全局 pointerup 关闭）
    // 整体移除，原因：
    //   ① 全局「松手即关」与预览窗内的拖动旋转直接冲突——拖完一抬手就关；
    //   ② 长按在可发现性上远不如点击，改点击后配合选中态卡片的「3D」角标
    //      与首次选中时的 toast 提示即可。
    Array.prototype.forEach.call(cards, function (c) {
      var themeId = c.getAttribute("data-cuetheme")
      c.addEventListener("click", function () {
        // 已选中 → 再点一下开全屏预览
        if (c.classList.contains("active")) {
          showCuePreviewOverlay(themeId)
          return
        }
        settings.cueTheme = themeId
        saveSettings(settings)
        syncActive()
        buzz(10)
        // 首次选中时提示一次，否则用户很难发现「再点一下能预览」
        try {
          if (localStorage.getItem("cue3dHintShown") !== "1") {
            localStorage.setItem("cue3dHintShown", "1")
            showToast("再点一下卡片可全屏预览 3D 效果")
          }
        } catch (e) { /* localStorage 不可用时静默忽略 */ }
      })
    })
    bindCuePreviewClose()
    syncActive()
  }

  /* ---------------- 环境场景卡片（item 4） ---------------- */

  function initScenes() {
    var cards = document.querySelectorAll("#sceneCards .skin-card")
    if (!cards.length) return
    function syncActive() {
      Array.prototype.forEach.call(cards, function (c) {
        c.classList.toggle(
          "active",
          c.getAttribute("data-scene") === (settings.scene || "min")
        )
      })
      // v1.3.59：游戏设置里的 #setScene 已移除，无需再回写
      refreshCustomRows()
    }
    Array.prototype.forEach.call(cards, function (c) {
      c.addEventListener("click", function () {
        settings.scene = c.getAttribute("data-scene")
        saveSettings(settings)
        syncActive()
        buzz(10)
      })
    })
    syncActive()
  }

  /* ---------------- v1.2.4：我的回放（离线本地保存列表） ----------------
     与游戏内 src/utils/replay-store.ts 共用同一 IndexedDB（库名 / 表名 / keyPath），
     因此「游戏内保存」与「主菜单我的回放」共享同一数据源。 */
  var REPLAY_DB = "billiards_replays"
  var REPLAY_STORE = "replays"
  // v2.1.5：大回放经 IndexedDB 交接的固定记录 key（与 src/utils/replay-store.ts 一致），
  // 不属于真实回放，列表必须过滤掉。
  var REPLAY_HANDOFF_ID = "__handoff__"

  function replayOpenDB() {
    return new Promise(function (resolve, reject) {
      if (!window.indexedDB) {
        reject(new Error("no idb"))
        return
      }
      var req = window.indexedDB.open(REPLAY_DB, 1)
      req.onupgradeneeded = function () {
        var db = req.result
        if (!db.objectStoreNames.contains(REPLAY_STORE)) {
          db.createObjectStore(REPLAY_STORE, { keyPath: "id" })
        }
      }
      req.onsuccess = function () {
        resolve(req.result)
      }
      req.onerror = function () {
        reject(req.error)
      }
    })
  }

  function replayList() {
    return replayOpenDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(REPLAY_STORE, "readonly")
        var req = tx.objectStore(REPLAY_STORE).getAll()
        req.onsuccess = function () {
          db.close()
          var arr = (req.result || []).filter(function (r) {
            return r && r.id !== REPLAY_HANDOFF_ID
          })
          arr.sort(function (a, b) {
            return b.createdAt - a.createdAt
          })
          resolve(arr)
        }
        req.onerror = function () {
          db.close()
          reject(req.error)
        }
      })
    })
  }

  function replayDelete(id) {
    return replayOpenDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(REPLAY_STORE, "readwrite")
        tx.objectStore(REPLAY_STORE).delete(id)
        tx.oncomplete = function () {
          db.close()
          resolve()
        }
        tx.onerror = function () {
          db.close()
          reject(tx.error)
        }
      })
    })
  }

  /* ---------------- v2.0.35：回放写入 / 导出 / 导入 ---------------- */
  function replayPut(rec) {
    return replayOpenDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(REPLAY_STORE, "readwrite")
        tx.objectStore(REPLAY_STORE).put(rec)
        tx.oncomplete = function () {
          db.close()
          resolve()
        }
        tx.onerror = function () {
          db.close()
          reject(tx.error)
        }
      })
    })
  }

  // v2.3.10：更新整局回放的小字备注（只改 note 字段，保留原回放数据）
  function replayUpdateNote(id, note) {
    return replayOpenDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(REPLAY_STORE, "readwrite")
        var store = tx.objectStore(REPLAY_STORE)
        var req = store.get(id)
        req.onsuccess = function () {
          var rec = req.result
          if (!rec) return
          rec.note = typeof note === "string" ? note : ""
          store.put(rec)
        }
        tx.oncomplete = function () {
          db.close()
          resolve(true)
        }
        tx.onerror = function () {
          db.close()
          reject(tx.error)
        }
      })
    })
  }

  function replayDownloadText(filename, text, mime) {
    try {
      var blob = new Blob([text], { type: mime || "application/json" })
      var url = URL.createObjectURL(blob)
      var a = document.createElement("a")
      a.href = url
      a.download = filename
      a.style.display = "none"
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      setTimeout(function () {
        URL.revokeObjectURL(url)
      }, 1000)
      return true
    } catch (e) {
      console.error("replay download failed", e)
      return false
    }
  }

  // v2.0.36：优先走安卓壳原生保存桥（window.__save.saveText），文件落到系统「下载」；
  // 浏览器环境回退 a[download]。返回 {ok, where} 让界面明确告诉用户导出到了哪里。
  function replaySaveText(filename, text, mime) {
    try {
      var bridge = window.__save
      if (bridge && typeof bridge.saveText === "function") {
        var raw = String(bridge.saveText(filename, text, mime || "application/json") || "")
        if (raw.indexOf("OK|") === 0) return { ok: true, where: raw.slice(3) }
        if (raw.indexOf("ERR|") === 0) {
          var err = raw.slice(4)
          var fallbackOk = replayDownloadText(filename, text, mime)
          return fallbackOk
            ? { ok: true, where: "浏览器默认下载目录" }
            : { ok: false, where: "", error: err }
        }
        return { ok: true, where: "系统下载目录" }
      }
    } catch (e) {
      console.warn("native save failed, fallback to anchor:", e)
    }
    var ok = replayDownloadText(filename, text, mime)
    return { ok: ok, where: ok ? "浏览器默认下载目录" : "" }
  }

  // JSONCrush 逆向解码（与 src/utils/replay-encoder.ts 的 crush 对应，兼容老回放）
  function replayUncrush(str) {
    if (typeof str !== "string" || !str.length) throw new Error("empty")
    str = str.substring(0, str.length - 1)
    var parts = str.split("\u0001")
    var out = parts[0]
    if (parts.length > 1) {
      var split = parts[1]
      for (var i = 0; i < split.length; i++) {
        var ch = split.charAt(i)
        var arr = out.split(ch)
        var last = arr.pop()
        out = arr.join(last)
      }
    }
    var groups = [
      ['"', "'"],
      ["':", "!"],
      [",'", "~"],
      ["}", ")"],
      ["{", "("],
    ]
    var esc = function (t) {
      return t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    }
    for (var gi = groups.length - 1; gi >= 0; gi--) {
      var ga = groups[gi][0]
      var gb = groups[gi][1]
      var re = new RegExp(esc(ga) + "|" + esc(gb), "g")
      out = out.replace(re, function (m) {
        return m === ga ? gb : ga
      })
    }
    return out
  }

  function replayParseAny(text) {
    if (typeof text !== "string" || !text.length) throw new Error("empty")
    try {
      return JSON.parse(text)
    } catch (e) {}
    return JSON.parse(replayUncrush(text))
  }

  function replayB64Bytes(b64) {
    var bin = atob(b64)
    var bytes = new Uint8Array(bin.length)
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return bytes
  }

  function replayDecodePos(b64) {
    var bytes = replayB64Bytes(b64)
    var n = Math.floor(bytes.length / 2)
    var out = new Array(n)
    for (var i = 0; i < n; i++) {
      out[i] = ((bytes[i * 2] | (bytes[i * 2 + 1] << 8)) << 16) >> 16
    }
    return out
  }

  var REPLAY_STATE_NAMES = [
    "Stationary",
    "Rolling",
    "Sliding",
    "Falling",
    "Airborne",
    "InPocket",
  ]

  function replayR4(v) {
    if (!Number.isFinite(v)) return 0
    return Math.round(v * 10000) / 10000
  }

  function replayNum(v) {
    var n = Number(v)
    return Number.isFinite(n) ? n : 0
  }

  function replayReadFrame(rec, frame, ballMeta, ballCount) {
    var pos = replayDecodePos(rec.posB64)
    var state = replayB64Bytes(rec.stateB64)
    var bc = ballCount || rec.ballCount
    var f = Math.max(0, Math.min(rec.frameCount - 1, frame))
    var balls = []
    for (var b = 0; b < bc; b++) {
      var base = (f * bc + b) * 3
      var code = state[f * bc + b] || 0
      var st = REPLAY_STATE_NAMES[code & 0x07] || "Stationary"
      var off = (code & 0x80) !== 0
      var meta = ballMeta[b] || {}
      balls.push({
        index: b,
        label: meta.label != null ? meta.label : null,
        pos: [
          replayR4(pos[base] / 10000),
          replayR4(pos[base + 1] / 10000),
          replayR4(pos[base + 2] / 10000),
        ],
        state: st,
        inPlay: !off && st !== "InPocket",
      })
    }
    return balls
  }

  var REPLAY_RULE_LABELS = {
    nineball: "九球",
    eightball: "八球",
    snooker: "斯诺克",
    threecushion: "三颗星",
    duya: "独牙",
    freetraining: "自由训练",
    sagu: "四球",
    "threecushion-drill": "开伦练习",
    drill: "练习模式",
  }

  function replayRuleLabel(rule) {
    return REPLAY_RULE_LABELS[rule] || rule || "台球"
  }

  // v2.1.7：回放导出的几何/轨迹分析辅助函数（与回放页 replay-export.ts 同算法）
  function replayBallRadius(rule) {
    return rule === "snooker" ? 0.02625 : 0.03275
  }

  function replayTableInfo(rule, tableSize) {
    var R = replayBallRadius(rule)
    var defaultSize = rule === "snooker" ? 12 : 10
    var size = tableSize != null ? Number(tableSize) : defaultSize
    if (!Number.isFinite(size) || size <= 0) size = defaultSize
    var X, Y, tableX, tableY
    if (rule === "snooker") {
      X = 3.569 / 2
      Y = 1.778 / 2
      tableX = X - R
      tableY = Y - R
    } else {
      var scale = size / 10
      if (rule === "threecushion" || rule === "sagu") {
        tableX = R * (92.36 / 2 - 1) * scale
        tableY = R * (46.18 / 2 - 1) * scale
      } else {
        tableX = R * 43 * scale
        tableY = R * 21 * scale
      }
      X = tableX + R
      Y = tableY + R
    }
    var PX = tableX + R * 1.6
    var PY = tableY + R * 1.6
    var pockets = [
      { x: replayR4(-PX), y: replayR4(PY) },
      { x: replayR4(-PX), y: replayR4(-PY) },
      { x: 0, y: replayR4(PY + R * 1.4) },
      { x: 0, y: replayR4(-(PY + R * 1.4)) },
      { x: replayR4(PX), y: replayR4(PY) },
      { x: replayR4(PX), y: replayR4(-PY) },
    ]
    return {
      tableSize: size,
      ballRadius: replayR4(R),
      tableX: replayR4(tableX),
      tableY: replayR4(tableY),
      X: replayR4(X),
      Y: replayR4(Y),
      pockets: pockets,
    }
  }

  function replayDecodeRec(rec) {
    var pos = replayDecodePos(rec.posB64)
    var state = replayB64Bytes(rec.stateB64)
    var bc = rec.ballCount || 0
    var n = rec.frameCount || 0
    return { pos: pos, state: state, bc: bc, n: n }
  }

  function replayIsOutCode(code) {
    return ((code & 0x07) === 5) || ((code & 0x80) !== 0)
  }

  function replayReadBallRaw(dec, frame, b) {
    var f = Math.max(0, Math.min(dec.n - 1, frame))
    var base = (f * dec.bc + b) * 3
    var code = dec.state[f * dec.bc + b] || 0
    var st = REPLAY_STATE_NAMES[code & 0x07] || "Stationary"
    var off = (code & 0x80) !== 0
    return {
      x: (dec.pos[base] || 0) / 10000,
      y: (dec.pos[base + 1] || 0) / 10000,
      z: (dec.pos[base + 2] || 0) / 10000,
      code: code,
      state: st,
      inPlay: !off && st !== "InPocket",
      offTable: off,
    }
  }

  function replayReadFrameDec(dec, frame, ballMeta) {
    var f = Math.max(0, Math.min(dec.n - 1, frame))
    var balls = []
    for (var b = 0; b < dec.bc; b++) {
      var code = dec.state[f * dec.bc + b] || 0
      var st = REPLAY_STATE_NAMES[code & 0x07] || "Stationary"
      var off = (code & 0x80) !== 0
      var base = (f * dec.bc + b) * 3
      var meta = ballMeta[b] || {}
      balls.push({
        index: b,
        label: meta.label != null ? meta.label : null,
        pos: [
          replayR4((dec.pos[base] || 0) / 10000),
          replayR4((dec.pos[base + 1] || 0) / 10000),
          replayR4((dec.pos[base + 2] || 0) / 10000),
        ],
        state: st,
        inPlay: !off && st !== "InPocket",
        offTable: off,
      })
    }
    return balls
  }

  function replayFindFirstContact(dec, startFrame, cueIdx, before, ballMeta, R) {
    if (dec.n < 2) return null
    var moveThresh = Math.max(0.001, R * 0.03)
    var starts = []
    for (var b = 0; b < dec.bc; b++) {
      var p0 = replayReadBallRaw(dec, 0, b)
      starts.push([p0.x, p0.y])
    }
    var cueStart = replayReadBallRaw(dec, 0, cueIdx)
    for (var f = 1; f < dec.n; f++) {
      var cands = []
      for (var bi = 0; bi < dec.bc; bi++) {
        if (bi === cueIdx) continue
        var bef = before[bi]
        if (!bef || !bef.inPlay) continue
        var cur = replayReadBallRaw(dec, f, bi)
        var moved = Math.hypot(cur.x - starts[bi][0], cur.y - starts[bi][1]) > moveThresh
        if (!moved) continue
        var prev = replayReadBallRaw(dec, f - 1, bi)
        var cuePrev = replayReadBallRaw(dec, f - 1, cueIdx)
        var distPrev = Math.hypot(cuePrev.x - prev.x, cuePrev.y - prev.y)
        cands.push({ ballIdx: bi, distPrev: distPrev })
      }
      if (cands.length) {
        cands.sort(function (a, b2) { return a.distPrev - b2.distPrev })
        var hit = cands[0]
        var bp = replayReadBallRaw(dec, f - 1, hit.ballIdx)
        var cp = replayReadBallRaw(dec, f - 1, cueIdx)
        var meta = ballMeta[hit.ballIdx] || {}
        return {
          ballIndex: hit.ballIdx,
          label: meta.label != null ? meta.label : null,
          localFrame: f,
          frame: (startFrame || 0) + f,
          timeMs: replayR4(f * 16.6666666667),
          cueBallPos: [replayR4(cp.x), replayR4(cp.y)],
          objectBallPos: [replayR4(bp.x), replayR4(bp.y)],
          cueBallStartPos: [replayR4(cueStart.x), replayR4(cueStart.y)],
          centerDistanceBeforeContact: replayR4(hit.distPrev),
          gapBeforeContact: replayR4(hit.distPrev - 2 * R),
          note: "首撞帧 = 第一颗目标球开始移动的帧；位置取撞击前一帧",
        }
      }
    }
    return null
  }

  function replayPredictAim(aimPos, angle, before, cueIdx, ballMeta, pockets, R) {
    var cue = null
    for (var i = 0; i < before.length; i++) {
      if (before[i].index === cueIdx) { cue = before[i]; break }
    }
    if (!cue) return null
    var cx = aimPos && aimPos.x != null ? Number(aimPos.x) : cue.pos[0]
    var cy = aimPos && aimPos.y != null ? Number(aimPos.y) : cue.pos[1]
    var ang = Number(angle) || 0
    var dx = Math.cos(ang)
    var dy = Math.sin(ang)
    var best = null
    for (var j = 0; j < before.length; j++) {
      var b = before[j]
      if (b.index === cueIdx || !b.inPlay) continue
      var rx = b.pos[0] - cx
      var ry = b.pos[1] - cy
      var along = rx * dx + ry * dy
      if (along <= 0) continue
      var perp = Math.abs(rx * dy - ry * dx)
      var contactDist = 2 * R
      if (perp > contactDist) continue
      var halfChord = Math.sqrt(Math.max(0, contactDist * contactDist - perp * perp))
      var dist = along - halfChord
      if (dist < -R) continue
      if (!best || dist < best.dist) best = { ball: b, dist: Math.max(0, dist), perp: perp }
    }
    if (!best) return null
    var ghostX = cx + dx * best.dist
    var ghostY = cy + dy * best.dist
    var ox = best.ball.pos[0] - ghostX
    var oy = best.ball.pos[1] - ghostY
    var oLen = Math.hypot(ox, oy) || 1
    var outX = ox / oLen
    var outY = oy / oLen
    var cutCos = Math.max(-1, Math.min(1, dx * outX + dy * outY))
    var bLabel = best.ball.label != null ? best.ball.label : null
    var bestPocket = null
    if (bLabel !== null && bLabel !== 0) {
      for (var k = 0; k < pockets.length; k++) {
        var px = pockets[k].x - best.ball.pos[0]
        var py = pockets[k].y - best.ball.pos[1]
        var len = Math.hypot(px, py) || 1
        var cos = (outX * px + outY * py) / len
        if (!bestPocket || cos > bestPocket.alignmentCos) {
          bestPocket = { pocketIndex: k, alignmentCos: replayR4(cos), distance: replayR4(len) }
        }
      }
    }
    return {
      ballIndex: best.ball.index,
      label: bLabel,
      distance: replayR4(best.dist),
      ghostBallPos: [replayR4(ghostX), replayR4(ghostY)],
      impactParameter: replayR4(best.perp),
      contactRatio: replayR4(best.perp / (2 * R)),
      cutAngleDeg: Math.round((Math.acos(cutCos) * 180 / Math.PI) * 100) / 100,
      objectBallOutgoingDir: [replayR4(outX), replayR4(outY)],
      bestPocket: bestPocket,
    }
  }

  function replayBuildTrajectory(dec, cueIdx, before, ballMeta, R, step) {
    var stepFrames = Math.max(1, Math.floor(step || 2))
    var moved = {}
    if (cueIdx >= 0 && cueIdx < dec.bc) moved[cueIdx] = true
    var starts = []
    for (var b = 0; b < dec.bc; b++) {
      var p0 = replayReadBallRaw(dec, 0, b)
      starts.push([p0.x, p0.y])
    }
    for (var bi = 0; bi < dec.bc; bi++) {
      if (bi === cueIdx) continue
      var bef = before[bi]
      if (!bef || !bef.inPlay) continue
      for (var f = 1; f < dec.n; f++) {
        var p = replayReadBallRaw(dec, f, bi)
        if (Math.hypot(p.x - starts[bi][0], p.y - starts[bi][1]) > Math.max(0.001, R * 0.03)) {
          moved[bi] = true
          break
        }
      }
    }
    var indices = Object.keys(moved).map(Number).sort(function (a, b2) { return a - b2 })
    var balls = []
    for (var ii = 0; ii < indices.length; ii++) {
      var idx = indices[ii]
      var samples = []
      var dist = 0
      var prevX = 0, prevY = 0, prevZ = 0, hasPrev = false
      var lastFrame = -1
      var potted = false
      var finalState = "Stationary"
      for (var fi = 0; fi < dec.n; fi++) {
        var q = replayReadBallRaw(dec, fi, idx)
        if (!q.inPlay) {
          potted = true
          finalState = q.state
          if (lastFrame !== fi) {
            samples.push([fi, replayR4(q.x), replayR4(q.y), replayR4(q.z)])
          }
          break
        }
        finalState = q.state
        if (hasPrev) dist += Math.hypot(q.x - prevX, q.y - prevY, q.z - prevZ)
        prevX = q.x; prevY = q.y; prevZ = q.z; hasPrev = true
        if (fi % stepFrames === 0 && lastFrame !== fi) {
          samples.push([fi, replayR4(q.x), replayR4(q.y), replayR4(q.z)])
          lastFrame = fi
        }
        if (fi === dec.n - 1 && lastFrame !== fi) {
          samples.push([fi, replayR4(q.x), replayR4(q.y), replayR4(q.z)])
          lastFrame = fi
        }
      }
      var meta = ballMeta[idx] || {}
      balls.push({
        ballIndex: idx,
        label: meta.label != null ? meta.label : null,
        role: idx === cueIdx ? "cue" : "object",
        movedDistance: replayR4(dist),
        potted: potted,
        finalState: finalState,
        samples: samples,
      })
    }
    return {
      sampleStepFrames: stepFrames,
      frameMs: replayR4(1000 / 60),
      format: "samples = [localFrame, x, y, z]",
      balls: balls,
    }
  }

  function replayCopyScore(ev) {
    if (!ev) return null
    return {
      p1: ev.p1 != null ? ev.p1 : 0,
      p2: ev.p2 != null ? ev.p2 : 0,
      b: ev.b != null ? ev.b : 0,
      active: ev.active != null ? ev.active : 0,
      p1Balls: ev.p1Balls || [],
      p2Balls: ev.p2Balls || [],
    }
  }

  // 把整局回放数据整理成面向 AI 行为分析的 JSON（与回放页片段导出同一 schema v2）
  function replayBuildExport(state, record) {
    var events = Array.isArray(state.shots) ? state.shots : []
    var recs = Array.isArray(state.recordedShots) ? state.recordedShots : []
    var aimCursor = 0
    var globalFrameCursor = 0
    var ballCount = recs.length ? recs[0].ballCount || 0 : 0
    var rule = (record && record.rule) || state.rule || ""
    var tableSize =
      state.tableSize != null ? Number(state.tableSize) : (rule === "snooker" ? 12 : 10)
    var R = replayBallRadius(rule)
    var tableInfo = replayTableInfo(rule, tableSize)
    var pockets = tableInfo.pockets

    var ballMetaMap = {}
    for (var ri = 0; ri < recs.length; ri++) {
      var rm = recs[ri] && recs[ri].meta
      if (Array.isArray(rm)) {
        for (var mi = 0; mi < rm.length; mi++) {
          var mmMeta = rm[mi]
          if (mmMeta && mmMeta.label != null) {
            ballMetaMap[mi] = {
              label: mmMeta.label,
              color: mmMeta.color || "#cccccc",
              striped: !!mmMeta.striped,
            }
          }
        }
      }
      var rp = (recs[ri] && recs[ri].pots) || []
      for (var pi = 0; pi < rp.length; pi++) {
        var p = rp[pi]
        if (p && p.ballIdx != null && p.ballLabel != null) {
          ballMetaMap[p.ballIdx] = {
            label: p.ballLabel,
            color: p.ballColor || "#cccccc",
            striped: !!p.striped,
          }
        }
      }
    }
    // 兜底：已落袋球在 later 杆 rec.pots 不再出现时，也保留球色元数据。
    var ballMeta = []
    var orderedRack = rule === "eightball" || rule === "nineball" || rule === "duya"
    for (var b = 0; b < ballCount; b++) {
      var mm = ballMetaMap[b]
      // 老录像无 rec.meta：八球/九球球号与数组下标一致，可安全回填球号。
      var fbLabel = orderedRack && b >= 1 && b <= 15 ? b : null
      var label = mm ? mm.label : fbLabel
      ballMeta.push({
        index: b,
        label: label,
        color: mm ? mm.color : "#cccccc",
        striped: mm ? !!mm.striped : label != null && label > 8,
      })
    }

    var outShots = []
    var lastShot = null
    var scoreSnap = null

    for (var i = 0; i < events.length; i++) {
      var ev = events[i]
      if (!ev || typeof ev !== "object") continue
      if (ev.type === "SCORE") {
        scoreSnap = {
          p1: ev.p1 != null ? ev.p1 : scoreSnap ? scoreSnap.p1 : 0,
          p2: ev.p2 != null ? ev.p2 : scoreSnap ? scoreSnap.p2 : 0,
          b: ev.b != null ? ev.b : scoreSnap ? scoreSnap.b : 0,
          active: ev.active != null ? ev.active : scoreSnap ? scoreSnap.active : 0,
          p1Balls: ev.p1Balls || (scoreSnap ? scoreSnap.p1Balls : []),
          p2Balls: ev.p2Balls || (scoreSnap ? scoreSnap.p2Balls : []),
        }
        if (lastShot) lastShot.scoreAfter = scoreSnap
        continue
      }
      if (ev.type === "PLACEBALL" || ev.type === "RERACK") continue
      var aimEv = ev
      if (ev.type !== "AIM") {
        if (ev.type === "HIT" && ev.tablejson && ev.tablejson.aim) aimEv = ev.tablejson.aim
        else continue
      }
      var rec = recs[aimCursor] || null
      var owner = (aimEv.ow === 2 || ev.ow === 2) ? "ai" : "player"
      aimCursor++
      var posObj = aimEv.pos || {}
      var offObj = aimEv.offset || {}
      var shotIndex = outShots.length
      var shotObj = {
        shotIndex: shotIndex,
        shotNumber: shotIndex + 1,
        owner: owner,
        startFrame: rec ? globalFrameCursor : null,
        frameCount: rec ? rec.frameCount : null,
        frameMs: replayR4(1000 / 60),
        durationMs: rec ? replayR4(rec.durationMs || 0) : null,
        aim: {
          cueBallIndex: Number(aimEv.i) || 0,
          cueBallPos: [replayNum(posObj.x), replayNum(posObj.y), replayNum(posObj.z)],
          angle: replayR4(replayNum(aimEv.angle)),
          power: replayR4(replayNum(aimEv.power)),
          offset: [replayNum(offObj.x), replayNum(offObj.y), replayNum(offObj.z)],
          elevation: replayR4(replayNum(aimEv.elevation)),
        },
        before: null,
        after: null,
        potted: [],
        scoreAfter: null,
        result: {
          pottedLabels: [],
          cueBallPotted: false,
          cueBallOffTable: false,
          cueBallInPlayAfter: false,
          cueBallFinalPos: null,
          cueBallFinalState: null,
          firstContact: null,
          objectBallsMoved: [],
          eventCounts: { cueHit: 0, collision: 0, cushion: 0, pot: 0 },
          foulReason:
            typeof aimEv.foulReason === "string"
              ? aimEv.foulReason
              : typeof ev.foulReason === "string"
                ? ev.foulReason
                : null,
          turnChanged: null,
          activeBefore: null,
          activeAfter: null,
        },
        aimPrediction: null,
        events: [],
        trajectory: null,
        context: {
          scoreBefore: replayCopyScore(scoreSnap),
          tableBefore: null,
        },
      }
      if (rec && rec.frameCount > 0) {
        var dec = replayDecodeRec(rec)
        shotObj.before = {
          frame: globalFrameCursor,
          balls: replayReadFrameDec(dec, 0, ballMeta),
        }
        shotObj.after = {
          frame: globalFrameCursor + rec.frameCount - 1,
          balls: replayReadFrameDec(dec, rec.frameCount - 1, ballMeta),
        }
        var beforeBalls = shotObj.before.balls
        var afterBalls = shotObj.after.balls
        var beforeByIdx = {}
        for (var bbi = 0; bbi < beforeBalls.length; bbi++) beforeByIdx[beforeBalls[bbi].index] = beforeBalls[bbi]
        var cueIdx = Number(aimEv.i) || 0

        // v2.1.7：过滤掉第 0 帧就已经在袋里/台外的球（旧录像会误记为本杆进球）。
        var pots = Array.isArray(rec.pots) ? rec.pots : []
        for (var ppi = 0; ppi < pots.length; ppi++) {
          var pp = pots[ppi]
          if (pp.ballIdx == null || pp.ballIdx < 0 || pp.ballIdx >= dec.bc) continue
          var code0 = dec.state[pp.ballIdx] || 0
          if (replayIsOutCode(code0)) continue
          if (beforeByIdx[pp.ballIdx] && !beforeByIdx[pp.ballIdx].inPlay) continue
          var lf = Number(pp.localFrame) || 0
          var pocketIndex = typeof pp.pocketIdx === "number" ? pp.pocketIdx : -1
          if (pocketIndex < 0 && pockets.length) {
            var ppos = replayReadBallRaw(dec, lf, pp.ballIdx)
            var bestD = Infinity
            for (var pk = 0; pk < pockets.length; pk++) {
              var dd = Math.hypot(ppos.x - pockets[pk].x, ppos.y - pockets[pk].y)
              if (dd < bestD) { bestD = dd; pocketIndex = pk }
            }
            if (bestD > R * 6) pocketIndex = -1
          }
          shotObj.potted.push({
            ballIndex: pp.ballIdx,
            label: pp.ballLabel,
            color: pp.ballColor,
            striped: !!pp.striped,
            localFrame: lf,
            globalFrame: globalFrameCursor + lf,
            timeMs: replayR4(lf * (1000 / 60)),
            pocketIndex: pocketIndex,
          })
        }

        var cueBefore = beforeByIdx[cueIdx] || null
        var cueAfter = afterBalls[cueIdx] || null
        shotObj.result.pottedLabels = shotObj.potted
          .map(function (x) { return x.label })
          .filter(function (l) { return l > 0 })
        shotObj.result.cueBallPotted = shotObj.potted.some(function (x) {
          return x.ballIndex === cueIdx || x.label === -1
        })
        shotObj.result.cueBallOffTable = !!(cueAfter && cueAfter.offTable)
        shotObj.result.cueBallInPlayAfter = !!(cueAfter && cueAfter.inPlay)
        shotObj.result.cueBallFinalPos = cueAfter ? cueAfter.pos : null
        shotObj.result.cueBallFinalState = cueAfter ? cueAfter.state : null

        shotObj.result.firstContact = replayFindFirstContact(
          dec,
          globalFrameCursor,
          cueIdx,
          beforeBalls,
          ballMeta,
          R
        )
        shotObj.aimPrediction = replayPredictAim(
          posObj,
          aimEv.angle,
          beforeBalls,
          cueIdx,
          ballMeta,
          pockets,
          R
        )
        shotObj.trajectory = replayBuildTrajectory(dec, cueIdx, beforeBalls, ballMeta, R, 2)
        shotObj.result.objectBallsMoved = shotObj.trajectory.balls
          .filter(function (x) { return x.role === "object" && x.movedDistance > 0 })
          .map(function (x) {
            return { ballIndex: x.ballIndex, label: x.label, movedDistance: x.movedDistance }
          })

        var sfx = Array.isArray(rec.sfx) ? rec.sfx : []
        for (var si = 0; si < sfx.length; si++) {
          var se = sfx[si]
          var slf = Number(se.f) || 0
          var stype = ["cueHit", "collision", "cushion", "pot"][se.t] || String(se.t)
          var eBall = typeof se.b === "number" && se.b >= 0 ? se.b : null
          var eBall2 = typeof se.b2 === "number" && se.b2 >= 0 ? se.b2 : null
          var evObj = {
            frame: globalFrameCursor + slf,
            localFrame: slf,
            timeMs: replayR4(slf * (1000 / 60)),
            type: stype,
            speed: replayR4(Number(se.s) || 0),
            ballIndex: eBall,
            ballLabel: eBall != null && ballMeta[eBall] ? ballMeta[eBall].label : null,
            ball2Index: eBall2,
            ball2Label: eBall2 != null && ballMeta[eBall2] ? ballMeta[eBall2].label : null,
            cushion: typeof se.cu === "string" ? se.cu : null,
            pos: [replayR4(Number(se.x) || 0), replayR4(Number(se.y) || 0)],
          }
          shotObj.events.push(evObj)
          if (evObj.type === "cueHit" || evObj.type === "hit") shotObj.result.eventCounts.cueHit++
          else if (evObj.type === "collision") shotObj.result.eventCounts.collision++
          else if (evObj.type === "cushion") shotObj.result.eventCounts.cushion++
          else if (evObj.type === "pot") shotObj.result.eventCounts.pot++
        }

        var remaining = beforeBalls
          .filter(function (x) { return x.inPlay && x.label != null && x.label > 0 })
          .map(function (x) { return x.label })
          .sort(function (a, b2) { return a - b2 })
        var allObjectsOn =
          ballMeta.length > 0 &&
          ballMeta
            .filter(function (x) { return x.label != null && x.label !== 0 })
            .every(function (x) {
              return !beforeByIdx[x.index] || beforeByIdx[x.index].inPlay
            })
        shotObj.context.tableBefore = {
          cueBallPos: cueBefore ? cueBefore.pos : null,
          ballsOnTable: beforeBalls
            .filter(function (x) { return x.inPlay })
            .map(function (x) { return { ballIndex: x.index, label: x.label, pos: x.pos } }),
          remainingObjectLabels: remaining,
          objectBallsOnTableCount: remaining.length,
          allObjectBallsOnTable: allObjectsOn,
        }
        globalFrameCursor += rec.frameCount
      }
      outShots.push(shotObj)
      lastShot = shotObj
    }

    // 回合是否换手：按杆前/杆后比分快照的 active 对比。
    for (var oi = 0; oi < outShots.length; oi++) {
      var so = outShots[oi]
      var sb = so.context.scoreBefore
      var sa = so.scoreAfter
      so.context.scoreBefore = replayCopyScore(sb)
      so.scoreAfter = replayCopyScore(sa)
      so.result.activeBefore = sb ? sb.active : null
      so.result.activeAfter = sa ? sa.active : null
      so.result.turnChanged =
        sb && sa && sb.active && sa.active ? sb.active !== sa.active : null
    }

    return {
      format: "billiards-cn-replay-export",
      schemaVersion: 2,
      generator: "Ultraman Billiards (menu-export)",
      mode: "full",
      exportedAt: new Date().toISOString(),
      rule: rule,
      tableSize: tableSize,
      ballCount: ballCount,
      players: {
        player:
          (state.players && (state.players.player1 || state.players.player)) || "玩家",
        opponent: (state.players && state.players.player2) || "对手",
      },
      coordinateSystem: {
        units: "meters (table world coordinates)",
        plane: "x/y horizontal table plane, z vertical",
        ballRadiusUnit: "meter",
        spinConvention:
          "aim.offset: x = side spin (left/right), y > 0 = topspin/follow, y < 0 = backspin/draw",
        angleConvention:
          "aim.angle is direction of cue-ball velocity: (cos(angle), sin(angle)) on x/y plane",
        powerUnit: "m/s",
        angleUnit: "radian",
        owner: "player = 保存回放的一方（玩家），ai = 对手/电脑",
        note:
          "v2.1.7 纠正：坐标单位为米，球半径并非 1（见 table.ballRadius，球直径=2×ballRadius）；旧版本此处误写为 R=1。",
      },
      timeBasis: {
        frameMs: replayR4(1000 / 60),
        frameOrigin: "每杆 localFrame 0 = 出杆瞬间；帧号为 60fps 物理采样",
      },
      ballRadius: replayR4(R),
      table: tableInfo,
      ballMeta: ballMeta,
      shotCount: outShots.length,
      totalShotsInGame: outShots.length,
      shots: outShots,
      score: state.score != null ? state.score : 0,
      start: state.start != null ? state.start : null,
      // 原始回放数据：用于「导入回放」无损恢复播放（含逐帧录像）
      replayData: state,
    }
  }

  function replaySumDuration(state) {
    var recs = state && state.recordedShots
    if (!Array.isArray(recs)) return 0
    var sum = 0
    for (var i = 0; i < recs.length; i++) sum += Number(recs[i] && recs[i].durationMs) || 0
    return sum
  }

  function replayImportText(text) {
    var obj
    try {
      obj = JSON.parse(text)
    } catch (e) {
      obj = replayParseAny(text)
    }
    if (!obj || typeof obj !== "object") throw new Error("无法识别的文件格式")
    var state
    if (obj.format === "billiards-cn-replay-export") {
      if (obj.replayData && obj.replayData.init && Array.isArray(obj.replayData.shots)) {
        state = obj.replayData
      } else if (obj.init && Array.isArray(obj.shots)) {
        state = obj
      } else if (obj.mode === "clips") {
        throw new Error("片段导出文件不含完整对局，无法导入播放")
      } else {
        throw new Error("文件缺少完整回放数据")
      }
    } else if (obj.init && Array.isArray(obj.shots) && obj.shots.length) {
      state = obj
    } else {
      throw new Error("不是有效的回放文件")
    }
    if (!state || !state.init || !Array.isArray(state.shots) || !state.shots.length) {
      throw new Error("回放数据不完整")
    }
    var rule = obj.rule || state.rule || "eightball"
    var rec = {
      id: "imp_" + Date.now() + "_" + Math.floor(Math.random() * 1e6),
      rule: rule,
      compressed: JSON.stringify(state),
      createdAt: Date.now(),
      score: state.score != null ? state.score : 0,
      label: replayRuleLabel(rule) + " · 导入回放",
      durationMs: replaySumDuration(state),
    }
    return replayPut(rec)
  }

  function replayEscape(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      }[c]
    })
  }

  function replayFmtDate(ts) {
    var d = new Date(ts)
    function p(n) {
      return (n < 10 ? "0" : "") + n
    }
    return (
      d.getFullYear() +
      "-" +
      p(d.getMonth() + 1) +
      "-" +
      p(d.getDate()) +
      " " +
      p(d.getHours()) +
      ":" +
      p(d.getMinutes())
    )
  }

  // v2.0.13：把录像游戏时长（毫秒）格式化为 mm:ss，回放列表显示在保存日期旁。
  function replayFmtDuration(ms) {
    var total = Math.max(0, Math.floor(ms / 1000))
    var mm = Math.floor(total / 60)
    var ss = total % 60
    return (
      (mm < 10 ? "0" : "") + mm + ":" + (ss < 10 ? "0" : "") + ss
    )
  }

  // v2.0.17：老回放（v2.0.13 之前保存）没有顶层 durationMs，但其 compressed
  // 里含录像式 recordedShots（每杆 durationMs = table.time）。含录像的数据是
  // 原始 JSON（见 recorder.getWholeGameCompressed），直接 parse 即可累加还原
  // 对局时长。crush 格式的老数据 parse 失败则跳过（返回 0 → 不显示）。
  function replayDurationOf(r) {
    if (typeof r.durationMs === "number" && r.durationMs > 0) return r.durationMs
    try {
      var data = JSON.parse(r.compressed)
      var shots = data && data.recordedShots
      if (!Array.isArray(shots) || !shots.length) return 0
      var sum = 0
      for (var i = 0; i < shots.length; i++) {
        sum += Number(shots[i] && shots[i].durationMs) || 0
      }
      return sum > 0 ? sum : 0
    } catch (e) {
      return 0
    }
  }

  // v2.1.5：清掉历史 bcr: 会话键 —— 此前每次打开回放都会新增一条且从不清理，
  // 累积占满 sessionStorage 配额后，连短局回放都写入失败（报「回放数据过大」）。
  function clearReplaySessionKeys() {
    try {
      var keys = []
      for (var i = 0; i < sessionStorage.length; i++) {
        var k = sessionStorage.key(i)
        if (k && k.indexOf("bcr:") === 0) keys.push(k)
      }
      keys.forEach(function (k) {
        sessionStorage.removeItem(k)
      })
    } catch (e) {}
  }

  // v1.2.5：经 sessionStorage 传递完整回放数据，再跳转回放页。
  // 规避 Android WebView 对 URL 长度的限制（之前 ?state= 超长被截断，
  // 只回放出前几个球）。与游戏内 src/utils/replay-nav.ts 同方案。
  // v1.5.4（#69）：sessionStorage 写入失败时**不再继续跳转** —— 旧行为带一个
  // 空 replayId 跳到 play.html，回放页读不到数据只能 alert（部分 WebView 会
  // 吞掉 alert），用户看到的就是「进入回放模式后一动不动」。写失败时就地
  // 提示并留在菜单。compressed 为空/损坏的记录同样就地拦截。
  // v2.1.5：先清理旧 bcr: 键再写入；仍写不下时改用 IndexedDB 交接（回放页
  // 启动时异步读回），只有 IndexedDB 也失败才提示无法打开。
  function navigateToReplay(compressed, rule) {
    if (typeof compressed !== "string" || compressed.length === 0) {
      console.error("replay data is empty or corrupted")
      try { window.alert("这条回放的数据已损坏，无法播放。") } catch (e) {}
      return
    }
    var id = "bcr_" + Date.now() + "_" + Math.floor(Math.random() * 1e9)
    clearReplaySessionKeys()
    var stored = false
    try {
      sessionStorage.setItem("bcr:" + id, compressed)
      stored = true
    } catch (e) {
      console.error("replay sessionStorage 写入失败，改用 IndexedDB 交接", e)
    }
    var url =
      "play.html?replayId=" +
      encodeURIComponent(id) +
      "&ruletype=" +
      encodeURIComponent(rule || "nineball")
    if (stored) {
      location.href = url
      return
    }
    replayPut({
      id: REPLAY_HANDOFF_ID,
      forId: id,
      compressed: compressed,
      createdAt: Date.now(),
    })
      .then(function () {
        location.href = url
      })
      .catch(function (err) {
        console.error("replay handoff failed", err)
        try { window.alert("回放数据过大，无法在本机打开。") } catch (e2) {}
      })
  }

  // v1.5.5（#75）：删除回放的二次确认弹窗。
  // 不用 window.confirm —— 真机 WebView 可能吞掉原生弹窗（项目已有多起先例），
  // 与回放列表一致走自绘 DOM 弹层。pendingDeleteId 记录待删条目，确认后才删。
  var pendingDeleteId = null
  // v1.5.5（#75 修复②）：列表刷新回调。renderList 是 initReplays 的内部函数，
  // 模块级的 bindDeleteConfirm / openDeleteConfirm 直接引用会 ReferenceError
  // （被 .catch 吞掉）—— 表现为「确认删除后库里已删、列表却仍显示该条目」。
  // 由 initReplays 把真正的 renderList 注入进来。
  var refreshList = null
  function openDeleteConfirm(record) {
    var box = document.getElementById("replayDeleteConfirm")
    if (!box) {
      // 弹层 DOM 缺失（异常环境）：退回旧行为直接删，至少功能可用
      replayDelete(record.id)
        .then(function () { if (refreshList) refreshList() })
        .catch(function (err) { console.error("delete replay failed", err) })
      return
    }
    pendingDeleteId = record.id
    var nameEl = document.getElementById("replayDelName")
    if (nameEl) {
      nameEl.textContent =
        (record.label || record.rule || "未命名回放") +
        " · " + replayFmtDate(record.createdAt)
    }
    box.hidden = false
  }
  function closeDeleteConfirm() {
    var box = document.getElementById("replayDeleteConfirm")
    if (box) box.hidden = true
    pendingDeleteId = null
  }
  function bindDeleteConfirm(refresh) {
    refreshList = refresh || refreshList
    var box = document.getElementById("replayDeleteConfirm")
    if (!box) return
    Array.prototype.forEach.call(
      box.querySelectorAll("[data-replay-del-cancel]"),
      function (el) {
        el.addEventListener("click", closeDeleteConfirm)
      }
    )
    var yes = document.getElementById("replayDelYes")
    if (yes) {
      yes.addEventListener("click", function () {
        if (!pendingDeleteId) {
          closeDeleteConfirm()
          return
        }
        var id = pendingDeleteId
        closeDeleteConfirm()
        replayDelete(id)
          .then(function () {
            if (refreshList) refreshList()
          })
          .catch(function (err) {
            console.error("delete replay failed", err)
          })
      })
    }
  }

  // v1.2.12：恢复首页「查看回放」按钮（v1.2.11 #3 删除「我的回放」时误删了本按钮的绑定）。
  // 仅绑定首页 btnReplays + 回放列表 overlay；「我的回放」（关于页）按需求已删除，不再接线。
  function initReplays() {
    var homeBtn = $("btnReplays")
    var overlay = $("replayListOverlay")
    if (!overlay) return
    var listEl = $("replayList")
    var emptyEl = $("replayEmpty")
    var countEl = $("replayListCount")
    function setCount(n) {
      if (!countEl) return
      countEl.textContent = n > 0 ? "共 " + n + " 条回放" : "暂无回放记录"
    }

    // v2.3.10：整局回放小字备注（分数右侧，点击备注直接编辑，无新增按钮）
    var REPLAY_NOTE_MAX = 12
    function paintReplayNote(noteEl, r) {
      if (!noteEl) return
      var text = typeof r.note === "string" ? r.note.slice(0, REPLAY_NOTE_MAX) : ""
      r.note = text
      noteEl.classList.remove("is-editing")
      if (text) {
        noteEl.textContent = text
        noteEl.classList.add("has-note")
        noteEl.title = text
      } else {
        noteEl.textContent = curLang() === "en" ? "+ Note" : "＋ 备注"
        noteEl.classList.remove("has-note")
        noteEl.title = curLang() === "en" ? "Tap to add a note" : "点击添加备注"
      }
    }
    function editReplayNote(noteEl, r) {
      if (!noteEl || noteEl.classList.contains("is-editing")) return
      var oldVal = typeof r.note === "string" ? r.note : ""
      noteEl.classList.add("is-editing")
      noteEl.classList.remove("has-note")
      noteEl.textContent = ""
      var input = document.createElement("input")
      input.type = "text"
      input.className = "replay-note-input"
      input.maxLength = REPLAY_NOTE_MAX
      input.value = oldVal
      input.placeholder = curLang() === "en" ? "Note…" : "备注…"
      input.setAttribute("aria-label", curLang() === "en" ? "Replay note" : "回放备注")
      noteEl.appendChild(input)
      try {
        input.focus()
        input.setSelectionRange(oldVal.length, oldVal.length)
      } catch (e) {}
      var done = false
      function commit(save) {
        if (done) return
        done = true
        var val = save ? input.value.trim().slice(0, REPLAY_NOTE_MAX) : oldVal
        r.note = val
        paintReplayNote(noteEl, r)
        if (save && val !== oldVal) {
          replayUpdateNote(r.id, val).catch(function (err) {
            console.error("save replay note failed", err)
          })
        }
      }
      input.addEventListener("click", function (ev) {
        ev.stopPropagation()
      })
      input.addEventListener("pointerdown", function (ev) {
        ev.stopPropagation()
      })
      input.addEventListener("blur", function () {
        commit(true)
      })
      input.addEventListener("keydown", function (ev) {
        ev.stopPropagation()
        if (ev.key === "Enter") {
          ev.preventDefault()
          commit(true)
          input.blur()
        } else if (ev.key === "Escape") {
          ev.preventDefault()
          commit(false)
          input.blur()
        }
      })
    }
    function bindReplayNote(noteEl, r) {
      if (!noteEl) return
      paintReplayNote(noteEl, r)
      noteEl.addEventListener("click", function (ev) {
        ev.stopPropagation()
        ev.preventDefault()
        editReplayNote(noteEl, r)
      })
      noteEl.addEventListener("pointerdown", function (ev) {
        ev.stopPropagation()
      })
      noteEl.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault()
          ev.stopPropagation()
          editReplayNote(noteEl, r)
        }
      })
    }

    Array.prototype.forEach.call(
      overlay.querySelectorAll("[data-close-replay]"),
      function (el) {
        el.addEventListener("click", function () {
          overlay.hidden = true
        })
      }
    )

    function renderList() {
      listEl.innerHTML = ""
      replayList()
        .then(function (items) {
          setCount(items.length)
          if (!items.length) {
            emptyEl.hidden = false
            return
          }
          emptyEl.hidden = true
          items.forEach(function (r) {
            var row = document.createElement("div")
            row.className = "replay-item"
            // v2.0.17：老回放从 compressed 兜底还原对局时长，确保每条都显示时间。
            var durationMs = replayDurationOf(r)

            // v2.3.10：info 改 div（内含可编辑备注，不能把 input 嵌进 button）；
            // 保留 role=button / tabindex 与键盘 Enter/Space 行为。
            var info = document.createElement("div")
            info.className = "replay-info"
            info.setAttribute("role", "button")
            info.tabIndex = 0
            info.innerHTML =
              '<span class="replay-play-badge" aria-hidden="true">' +
              '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor">' +
              '<path d="M8 5.2v13.6a1 1 0 0 0 1.53.85l10.6-6.8a1 1 0 0 0 0-1.7L9.53 4.35A1 1 0 0 0 8 5.2z"/>' +
              "</svg></span>" +
              '<span class="replay-text">' +
              '<span class="replay-headline">' +
              '<span class="replay-label">' +
              replayEscape(r.label || r.rule) +
              "</span>" +
              '<span class="replay-note" role="button" tabindex="0" data-a11y-key="manual"></span>' +
              "</span>" +
              '<span class="replay-meta">' +
              '<span class="replay-date">' +
              replayFmtDate(r.createdAt) +
              "</span>" +
              (durationMs > 0
                ? '<span class="replay-duration" title="游戏时长">' +
                  replayFmtDuration(durationMs) +
                  "</span>"
                : "") +
              "</span>" +
              "</span>"
            info.addEventListener("click", function () {
              overlay.hidden = true
              navigateToReplay(r.compressed, r.rule)
            })
            info.addEventListener("keydown", function (ev) {
              if (ev.target !== info) return
              if (ev.key === "Enter" || ev.key === " ") {
                ev.preventDefault()
                overlay.hidden = true
                navigateToReplay(r.compressed, r.rule)
              }
            })
            bindReplayNote(info.querySelector(".replay-note"), r)

            // v2.0.35：导出整个对局数据（JSON，供 AI 击球行为分析）
            var exp = document.createElement("button")
            exp.type = "button"
            exp.className = "replay-export"
            exp.textContent = "导出"
            exp.addEventListener("click", function (e) {
              e.stopPropagation()
              try {
                var state = replayParseAny(r.compressed)
                if (!state || !state.init || !Array.isArray(state.shots)) {
                  throw new Error("回放数据损坏")
                }
                var payload = replayBuildExport(state, r)
                var ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)
                var fname =
                  "奥特曼的台球_对局回放_" +
                  (r.rule || payload.rule || "game") +
                  "_" +
                  ts +
                  ".json"
                var saved = replaySaveText(
                  fname,
                  JSON.stringify(payload),
                  "application/json"
                )
                showToast(
                  saved.ok
                    ? "已导出到 " + saved.where + "：" + fname
                    : "导出失败" + (saved.error ? "：" + saved.error : ""),
                  3600
                )
              } catch (err) {
                console.error("export replay failed", err)
                showToast("导出失败：" + ((err && err.message) || "数据异常"), 2800)
              }
            })

            var del = document.createElement("button")
            del.type = "button"
            del.className = "replay-del"
            del.textContent = "删除"
            // v1.5.5（#75）：删除前二次确认 —— 点击「删除」先弹确认框，
            // 点「确认删除」才真正落库，防单次误触直接删掉回放。
            del.addEventListener("click", function (e) {
              e.stopPropagation()
              openDeleteConfirm(r)
            })

            var actions = document.createElement("div")
            actions.className = "replay-actions"
            actions.appendChild(exp)
            actions.appendChild(del)
            row.appendChild(info)
            row.appendChild(actions)
            listEl.appendChild(row)
          })
        })
        .catch(function () {
          setCount(0)
          emptyEl.hidden = false
          emptyEl.textContent = "读取回放失败（当前环境可能不支持本地存储）。"
        })
    }

    if (homeBtn) {
      homeBtn.addEventListener("click", function () {
        overlay.hidden = false
        renderList()
      })
    }
    // v2.0.35：标题右下角「导入回放」——支持本游戏导出的整局 JSON 与 .bcr 回放文件
    var importBtn = $("replayImportBtn")
    if (importBtn) {
      var fileInput = document.createElement("input")
      fileInput.type = "file"
      fileInput.accept = ".json,.bcr,application/json,application/octet-stream,text/plain"
      // v2.0.36：不要 display:none（部分 WebView 会忽略对不可见 input 的 click 触发），
      // 改成移出视口的 1px 元素，保证系统文件选择器一定能弹出。
      fileInput.style.position = "fixed"
      fileInput.style.left = "-9999px"
      fileInput.style.top = "0"
      fileInput.style.width = "1px"
      fileInput.style.height = "1px"
      fileInput.style.opacity = "0"
      overlay.appendChild(fileInput)
      importBtn.addEventListener("click", function () {
        fileInput.value = ""
        fileInput.click()
      })
      fileInput.addEventListener("change", function () {
        var f = fileInput.files && fileInput.files[0]
        if (!f) return
        var reader = new FileReader()
        reader.onload = function () {
          var onFail = function (err) {
            console.error("import replay failed", err)
            showToast("导入失败：" + ((err && err.message) || "文件格式不正确"), 3200)
          }
          try {
            replayImportText(String(reader.result || ""))
              .then(function () {
                showToast("已导入回放", 2400)
                renderList()
              })
              .catch(onFail)
          } catch (err) {
            onFail(err)
          }
        }
        reader.onerror = function () {
          showToast("读取文件失败")
        }
        reader.readAsText(f)
      })
    }
    // v2.3.7：回退「回放目录」跳转功能 —— 小米 HyperOS 上多次尝试（URI 编码 /
    // createChooser / file:// 通道 / 指定包名）仍跳到发送面板或停根目录，做不好，
    // 干脆移除按钮。存档路径改为在「共 x 条回放」旁直接显示（menu.html 静态文字，
    // 主题色 --ui-accent 随主题同步），用户自行到「下载/奥特曼的台球」查看。
    // v1.5.5（#75）：绑定删除确认弹窗按钮（一次即可，重复绑定防抖由 DOM 初始化顺序保证）
    bindDeleteConfirm(renderList)
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init)
  } else {
    init()
  }
})()
