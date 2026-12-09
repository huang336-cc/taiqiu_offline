/*
 * 设置页「游戏更新」交互（v1.15.0）
 *
 * 只在安卓壳里才有 window.__upd（见 HotUpdater.java）；浏览器打开时整块降级为
 * 「打开即最新」，不显示检查按钮，也不发任何请求。
 */
(function () {
  "use strict"

  // v1.18.0：把当前生效主题上报给原生壳，让系统 AlertDialog（更新询问 / 更新完成 /
  // 壳升级 / 致命错误）与游戏主题一致。head 脚本此时已设好 data-ui-theme（含 ?theme= 选稿），
  // 读 <html> 属性即可拿到真正生效值。浏览器环境无 __upd，安全跳过。
  // v1.23.11：白名单补齐五套主题（ivory / mist / felt / abyss / midnight），
  // 旧逻辑漏了 mist / abyss，导致这两套主题下原生更新弹窗被回退成象牙色。
  try {
    if (window.__upd && typeof window.__upd.setTheme === "function") {
      var eff = document.documentElement.getAttribute("data-ui-theme") || "ivory"
      var OK_THEME = { ivory: 1, mist: 1, felt: 1, abyss: 1, midnight: 1 }
      if (!OK_THEME[eff]) eff = "ivory"
      window.__upd.setTheme(eff)
    }
  } catch (e) {}

  var group = document.getElementById("otaGroup")
  if (!group) return

  var bridge = window.__upd
  var autoEl = document.getElementById("setAutoUpdate")
  var verEl = document.getElementById("otaVersion")
  var statusEl = document.getElementById("otaStatusText")
  var hintEl = document.getElementById("otaHintOnly")
  var btnCheck = document.getElementById("btnCheckUpdate")
  // v1.23.2：需要重装安装包时，下载完成后出现的「立即安装」入口
  var apkRow = document.getElementById("apkInstallRow")
  var apkVerEl = document.getElementById("apkPendingVersion")
  var apkHint = document.getElementById("apkInstallHint")
  var btnInstallApk = document.getElementById("btnInstallApk")
  // v1.18.15：已移除「恢复内置版本」入口，相关变量与逻辑一并删除。

  function pageVersion() {
    var raw = window.__BILLIARDS_VERSION__ || ""
    var v = raw.split("-")[0]
    return v || "—"
  }

  // ---- 浏览器版：没有原生桥
  if (!bridge || typeof bridge.status !== "function") {
    if (verEl) verEl.textContent = pageVersion()
    if (hintEl) hintEl.style.display = ""
    if (statusEl) statusEl.style.display = "none"
    if (btnCheck) btnCheck.style.display = "none"
    if (apkRow) apkRow.style.display = "none"
    if (apkHint) apkHint.style.display = "none"
    if (autoEl) {
      autoEl.checked = true
      autoEl.disabled = true
    }
    return
  }

  var STATE_TEXT = {
    checking: function (st) {
      return "正在检查更新…"
    },
    downloading: function (st) {
      return st.message || "正在下载更新…"
    },
    ready: function (st) {
      return "✓ " + (st.message || "已更新，重启后生效")
    },
    uptodate: function (st) {
      return "✓ 已是最新版本 v" + (st.installed || "")
    },
    ask: function (st) {
      return st.message || "发现新版本，请在弹窗中确认"
    },
    pending: function (st) {
      return st.message || "发现新版本，回到主菜单后询问"
    },
    skipped: function (st) {
      return st.message || "已跳过此版本"
    },
    error: function (st) {
      return "检查失败（可能是网络问题）：" + (st.message || "")
    },
    "need-shell": function () {
      return "新版本需要先安装新版安装包"
    },
    "apk-downloading": function (st) {
      return st.message || "正在下载新版安装包…"
    },
    "apk-ready": function (st) {
      return st.message || "安装包已下载，点下方「立即安装」"
    },
    "apk-installing": function (st) {
      return st.message || "已调起系统安装，按提示完成即可"
    },
    "apk-perm": function (st) {
      return st.message || "请在系统设置中允许本应用安装未知应用"
    },
    "rolled-back": function (st) {
      return st.message || "已回退到内置版本"
    },
    idle: function (st) {
      return st.message || ""
    }
  }

  function paint(st) {
    if (!st) return
    if (verEl) verEl.textContent = st.installed || pageVersion()

    var fn = STATE_TEXT[st.state] || STATE_TEXT.idle
    var text = ""
    try {
      text = fn(st) || ""
    } catch (e) {
      text = ""
    }
    if (statusEl) {
      statusEl.textContent = text
      statusEl.style.display = text ? "" : "none"
    }

    if (btnCheck) {
      btnCheck.disabled = st.state === "checking" || st.state === "downloading"
        || st.state === "apk-downloading" || st.state === "apk-installing"
    }

    // v1.23.2：只要本地有下载好的安装包，就常驻「立即安装」入口。
    // 这样即使安装被取消、失败或进程被杀，用户也能从设置里直接重装，无需重下。
    if (apkRow) {
      var hasApk = !!st.apkPending
      apkRow.style.display = hasApk ? "" : "none"
      if (apkHint) apkHint.style.display = hasApk ? "" : "none"
      if (hasApk && apkVerEl) {
        apkVerEl.textContent = st.apkPendingVersion ? "v" + st.apkPendingVersion : ""
      }
      if (btnInstallApk) {
        btnInstallApk.disabled = st.state === "apk-installing"
      }
    }
  }

  function refresh() {
    try {
      var raw = bridge.status()
      if (typeof raw === "string" && raw) paint(JSON.parse(raw))
    } catch (e) {
      /* 桥异常时保持界面不变 */
    }
  }

  if (autoEl) {
    try {
      autoEl.checked = bridge.autoUpdate() !== false
    } catch (e) {
      autoEl.checked = true
    }
    autoEl.addEventListener("change", function () {
      try {
        bridge.setAutoUpdate(!!autoEl.checked)
      } catch (e) {}
      if (statusEl) {
        statusEl.style.display = ""
        statusEl.textContent = autoEl.checked
          ? "已开启：启动时检查更新，发现新版本会先询问是否更新。"
          : "已关闭：不再联网检查更新，游戏完全离线。"
      }
    })
  }

  if (btnCheck) {
    btnCheck.addEventListener("click", function () {
      if (btnCheck.disabled) return
      btnCheck.disabled = true
      if (statusEl) {
        statusEl.style.display = ""
        statusEl.textContent = "正在检查更新…"
      }
      try {
        bridge.checkNow()
      } catch (e) {
        if (statusEl) statusEl.textContent = "无法调用更新模块"
        btnCheck.disabled = false
      }
      setTimeout(refresh, 900)
    })
  }

  // v1.23.2：安装已下载的安装包（系统安装器被取消 / 失败后可从设置重试）
  if (btnInstallApk) {
    btnInstallApk.addEventListener("click", function () {
      if (btnInstallApk.disabled) return
      if (typeof bridge.installPendingApk !== "function") {
        if (statusEl) {
          statusEl.style.display = ""
          statusEl.textContent = "当前 App 版本不支持应用内安装，请更新安装包"
        }
        return
      }
      btnInstallApk.disabled = true
      if (statusEl) {
        statusEl.style.display = ""
        statusEl.textContent = "正在校验安装包并调起安装…"
      }
      try {
        bridge.installPendingApk()
      } catch (e) {
        if (statusEl) statusEl.textContent = "无法调用安装模块"
      }
      setTimeout(refresh, 1200)
    })
  }

  refresh()
  // 只在设置屏可见时轮询，避免在首页/对局里空转
  setInterval(function () {
    var s = document.getElementById("screen-settings")
    if (s && s.classList.contains("active")) refresh()
  }, 1500)
})()
