/**
 * 游戏内菜单覆盖层逻辑（操作说明 / 设置 / 规则）
 * 与主菜单共用同一份 localStorage 设置。
 */
;(function () {
  "use strict"

  // v2.6.0：统一 i18n 与设置读取/保存（菜单 / 帮助 / 对局页共用）
  var BS = window.BilliardsSettings
  var STORAGE_KEY = BS.STORAGE_KEY
  var I18N = window.BilliardsI18n.I18N
  var TX = window.BilliardsI18n.dict("help")
  var curLang = window.BilliardsI18n.curLang
  var setLang = window.BilliardsI18n.setLang
  var localize = function (root, toLang) { window.BilliardsI18n.localize(root, toLang, TX) }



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
  // v2.19.0：辅助线档位（五档固定组合）
  var AIM_LINE_MODES = ["off", "aim", "pot", "walk", "full"]
  function TL(mode) {
    var idx = AIM_LINE_MODES.indexOf(mode)
    if (idx < 0) idx = 2
    var a = localePkg().tline
    return a[idx] != null ? a[idx] : I18N.zh.tline[idx]
  }

  // v1.18.20：帧率上限档位（滑块下标 → fps，0 表示不限制）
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



  // 兼容旧引用
  var LABELS = I18N.zh.quality
  var HINTS = I18N.zh.qualityHint
  var TLINE_LABELS = I18N.zh.tline

  var DEFAULTS = BS.DEFAULTS


  function load() { return BS.load() }
  function save(s) { return BS.write(s) }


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
    $("tline").value = AIM_LINE_MODES.indexOf(st.aimLineMode) >= 0 ? st.aimLineMode : "pot"
    if ($("aimSensitivity")) {
      var sensIdx = AIM_SENS_STEPS.indexOf(st.aimSensitivity)
      if (sensIdx < 0) sensIdx = 1
      $("aimSensitivity").value = String(sensIdx)
      if ($("aimSensitivityVal")) $("aimSensitivityVal").textContent = AS(sensIdx)
    }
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
  // v2.19.0：辅助线档位（select，五档）
  $("tline").addEventListener("change", function (e) {
    var v = e.target.value
    if (AIM_LINE_MODES.indexOf(v) < 0) v = "pot"
    st.aimLineMode = v
    save(st)
  })

  // v2.6.0：瞄准灵敏度（写存档 + postMessage 通知对局页实时生效）
  if ($("aimSensitivity")) {
    $("aimSensitivity").addEventListener("input", function (e) {
      var idx = parseInt(e.target.value, 10)
      if (idx < 0 || idx > 2) idx = 1
      st.aimSensitivity = AIM_SENS_STEPS[idx]
      if ($("aimSensitivityVal")) $("aimSensitivityVal").textContent = AS(idx)
      save(st)
    })
  }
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
