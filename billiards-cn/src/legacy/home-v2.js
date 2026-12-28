/**
 * home-v2.js — 忠实复刻 billiards-ui 原型的大厅视觉逻辑
 * ----------------------------------------------------------------------------
 * 球台 SVG、球堆、场景色、母球/球杆/瞄准线全部移植自原型 js/app.js。
 * 交互（玩法/对手/外观/存档/主题）仍由 menu-cn.js 负责，本文件只做呈现层：
 *  - renderHero：按玩法+场景生成球台 SVG
 *  - updateHeroText / paintModeBalls：文案与玩法球色
 *  - bindNewButtons：新按钮接线
 *  - syncDots：主题圆点高亮
 */
;(function () {
  "use strict"
  var KEY = "billiards_cn_settings_v1"
  var $ = function (id) {
    return document.getElementById(id)
  }

  function readSettings() {
    try {
      return JSON.parse(localStorage.getItem(KEY) || "{}") || {}
    } catch (e) {
      return {}
    }
  }

  var MODES = {
    nineball: {
      name: "九球",
      en: "NINE BALL",
      desc: "按序击球，先打进 9 号者胜。",
      rack: "nineball",
      no: "01",
    },
    eightball: {
      name: "八球",
      en: "EIGHT BALL",
      desc: "清完己方色球，再打进 8 号。",
      rack: "eightball",
      no: "01",
    },
    snooker: {
      name: "斯诺克",
      en: "SNOOKER",
      desc: "红球与彩球交替，比谁得分更高。",
      rack: "snooker",
      no: "01",
    },
    // v2.0.0：独牙改为自由训练；左侧预览只显示母球（rack 返回空数组）
    freetraining: {
      name: "自由训练",
      en: "FREE TRAINING",
      desc: "自由摆球练球，不计分、无对手。",
      rack: "freetraining",
      no: "01",
    },
  }
  var OPP_LABEL = {
    solo: "自己练习",
    ClawBreak: "稳健 AI",
    TheFarJaw: "激进 AI",
    Professional: "专业 AI",
    lan: "局域网对战",
  }

  /* ── 与原原型一致的场景 / 球杆 / 球色表 ────────────────────────────── */
  var SCENES = [
    { id: "room", c1: "#1a6650", c2: "#08251c" },
    { id: "tea", c1: "#5a4322", c2: "#241708" },
    { id: "cell", c1: "#1a6470", c2: "#082a30" },
    { id: "seed", c1: "#477f38", c2: "#1a3d16" },
    { id: "min", c1: "#5c6862", c2: "#2a332f" },
  ]
  var CUES = [
    { id: "auto", c1: "#c9a24a", c2: "#6b3a1e" },
    { id: "dragon", c1: "#caa23a", c2: "#3a0d0d" },
    { id: "azure", c1: "#5fd0e0", c2: "#093b54" },
    { id: "minions", c1: "#f4d000", c2: "#1f6fb2" },
    { id: "peppa", c1: "#ff9ec4", c2: "#ff6fa8" },
    { id: "qilin", c1: "#ffd24a", c2: "#d8320a" },
    { id: "ultraman", c1: "#e8eef2", c2: "#c81f1f" },
    { id: "moyun", c1: "#3a3320", c2: "#0c0a07" },
    { id: "qingzhu", c1: "#bfe3a0", c2: "#3f7d2f" },
    { id: "fengyu", c1: "#caa24a", c2: "#1a1410" },
    { id: "xinghe", c1: "#1b2a4a", c2: "#05060a" },
    { id: "nihong", c1: "#ff7be0", c2: "#3a1d6e" },
  ]
  var BALL_COLORS = {
    1: "#f2c230",
    2: "#2d6fd1",
    3: "#d0443a",
    4: "#7b4ba8",
    5: "#e07a2e",
    6: "#2e8b57",
    7: "#8b3a33",
    8: "#171717",
    9: "#f2c230",
    10: "#2d6fd1",
    11: "#d0443a",
    12: "#7b4ba8",
    13: "#e07a2e",
    14: "#2e8b57",
    15: "#8b3a33",
  }
  function sceneOf(id) {
    for (var i = 0; i < SCENES.length; i++)
      if (SCENES[i].id === id) return SCENES[i]
    // v1.21.2：默认场景改为极简，脏 id 也回落到极简
    for (var j = 0; j < SCENES.length; j++)
      if (SCENES[j].id === "min") return SCENES[j]
    return SCENES[0]
  }
  function cueOf(id) {
    for (var i = 0; i < CUES.length; i++) if (CUES[i].id === id) return CUES[i]
    return CUES[0]
  }

  /* ── 球台几何（与原型一致 viewBox 640×330） ────────────────────────── */
  var HW = 640,
    HH = 330
  var TX = 46,
    TY = 40,
    TW = 548,
    TH = 250
  var PAD = 16
  var FX = TX + PAD,
    FY = TY + PAD
  var FW = TW - PAD * 2,
    FH = TH - PAD * 2

  function rackPositions(kind) {
    var cy = FY + FH / 2
    var fx = FX + FW * 0.705
    var out = [],
      row,
      i
    if (kind === "nineball") {
      var counts = [1, 2, 3, 2, 1]
      counts.forEach(function (n, r) {
        for (var k = 0; k < n; k++)
          out.push({ x: fx + r * 14.5, y: cy + (k - (n - 1) / 2) * 16.5 })
      })
      var order = [1, 2, 3, 4, 9, 5, 6, 7, 8]
      return out.map(function (p, k) {
        p.num = order[k]
        return p
      })
    }
    if (kind === "eightball") {
      for (row = 0; row < 5; row++)
        for (i = 0; i <= row; i++)
          out.push({ x: fx + row * 14, y: cy + (i - row / 2) * 16 })
      var order8 = [1, 9, 14, 2, 8, 10, 3, 11, 15, 4, 12, 5, 13, 6, 7]
      return out.map(function (p, k) {
        p.num = order8[k]
        return p
      })
    }
    if (kind === "snooker") {
      var d = 16,
        gapX = 13.9,
        apexX = FX + FW * 0.685
      for (row = 0; row < 5; row++)
        for (i = 0; i <= row; i++)
          out.push({
            x: apexX + row * gapX,
            y: cy + (i - row / 2) * d,
            num: 0,
            color: "#b8382c",
          })
      var baulkX = FX + FW * 0.207
      out.push({ x: baulkX, y: FY + 18, num: 0, color: "#e8c33c" })
      out.push({ x: baulkX, y: FY + FH - 18, num: 0, color: "#2f7d4f" })
      out.push({ x: baulkX, y: cy, num: 0, color: "#8a5a2b" })
      out.push({ x: FX + FW * 0.5, y: cy, num: 0, color: "#2f6fd0" })
      out.push({ x: apexX - d, y: cy, num: 0, color: "#e58aa6" })
      out.push({ x: FX + FW * 0.92, y: cy, num: 0, color: "#15100c" })
      return out
    }
    if (kind === "threecushion") {
      return [
        { x: FX + FW * 0.74, y: cy + 34, num: 0, color: "#c0392b" },
        { x: FX + FW * 0.26, y: cy - 18, num: 0, color: "#e8c33c" },
      ]
    }
    // v2.0.0：自由训练默认只有母球；母球在 renderHero 里单独绘制，这里返回空
    if (kind === "freetraining") return []
    return []
  }

  function ballSvg(x, y, num, color, stripe, delay, prefix) {
    var id = prefix + num + "-" + Math.round(x)
    var numHtml = num
      ? '<circle class="pv-hb-num-bg" r="3.5"/><text class="pv-hb-num" y=".3">' +
        num +
        "</text>"
      : ""
    var stripeHtml = stripe
      ? '<clipPath id="clip-' +
        id +
        '"><circle r="8"/></clipPath><g clip-path="url(#clip-' +
        id +
        ')"><rect class="pv-hb-stripe" x="-8" y="-3.2" width="16" height="6.4"/></g>'
      : ""
    return (
      '<g class="pv-hb pv-re-rack" style="animation-delay:' +
      delay +
      'ms" transform="translate(' +
      x +
      " " +
      y +
      ')">' +
      '<ellipse cx="0" cy="2.6" rx="8.4" ry="2.6" fill="rgba(0,0,0,.4)"/>' +
      '<circle class="pv-hb-body" r="8" style="fill:' +
      color +
      '"/>' +
      stripeHtml +
      '<circle class="pv-hb-gloss" r="8"/>' +
      numHtml +
      "</g>"
    )
  }

  function renderHero() {
    var art = $("heroArt")
    if (!art) return
    var settings = readSettings()
    var rule = settings.lastRule || "nineball"
    if (!MODES[rule]) rule = "nineball"
    var m = MODES[rule]

    var cu = cueOf(settings.cue)
    var isThree = m.rack === "threecushion"
    var isSnooker = m.rack === "snooker"
    var cx = FX + FW * (isThree ? 0.5 : isSnooker ? 0.16 : 0.255)
    var cy = FY + FH / 2
    var balls = rackPositions(m.rack)

    var ballMarkup = ""
    balls.forEach(function (b, i) {
      var color = b.color || BALL_COLORS[b.num] || "#ddd"
      var stripe = b.num > 8 && b.num <= 15
      ballMarkup += ballSvg(b.x, b.y, b.num, color, stripe, i * 32, "h")
    })

    var cueBall =
      '<g class="pv-hb"><ellipse cx="0" cy="2.6" rx="8.4" ry="2.6" fill="rgba(0,0,0,.4)"/>' +
      '<circle class="pv-hb-body" r="8" style="fill:#fbf7ea"/><circle class="pv-hb-gloss" r="8"/></g>'

    var target = balls[0] || { x: FX + FW * 0.72, y: cy }
    var ang = Math.atan2(target.y - cy, target.x - cx)
    var dx = Math.cos(ang),
      dy = Math.sin(ang)
    var cueStart = { x: cx - dx * 15, y: cy - dy * 15 }
    var cueLen = 236
    var cueEnd = { x: cueStart.x - dx * cueLen, y: cueStart.y - dy * cueLen }

    // 袋口（原型统一 6 袋；三库开伦也带袋口轮廓）
    var pockets = [
      [TX + 4, TY + 4],
      [HW / 2, TY + 4],
      [TX + TW - 4, TY + 4],
      [TX + 4, TY + TH - 4],
      [HW / 2, TY + TH - 4],
      [TX + TW - 4, TY + TH - 4],
    ]
      .map(function (p) {
        return (
          '<circle class="pv-art-pocket" cx="' +
          p[0] +
          '" cy="' +
          p[1] +
          '" r="9.5"/>'
        )
      })
      .join("")

    var diamonds = ""
    for (var d = 1; d <= 7; d++) {
      var dxp = FX + (FW / 8) * d
      diamonds +=
        '<circle class="pv-art-diamond" cx="' +
        dxp +
        '" cy="' +
        (TY + 5.5) +
        '" r="1.1"/>' +
        '<circle class="pv-art-diamond" cx="' +
        dxp +
        '" cy="' +
        (TY + TH - 5.5) +
        '" r="1.1"/>'
    }
    for (var e = 1; e <= 3; e++) {
      var dyp = FY + (FH / 4) * e
      diamonds +=
        '<circle class="pv-art-diamond" cx="' +
        (TX + 5.5) +
        '" cy="' +
        dyp +
        '" r="1.1"/>' +
        '<circle class="pv-art-diamond" cx="' +
        (TX + TW - 5.5) +
        '" cy="' +
        dyp +
        '" r="1.1"/>'
    }

    art.innerHTML =
      '<svg viewBox="0 0 ' +
      HW +
      " " +
      HH +
      '" preserveAspectRatio="xMidYMid meet" role="img" aria-label="' +
      m.name +
      '球台示意">' +
      "<defs>" +
      '<linearGradient id="pv-heroFelt" x1="0" y1="0" x2="0.4" y2="1">' +
      '<stop offset="0" style="stop-color:var(--felt-1)"/>' +
      '<stop offset="1" style="stop-color:var(--felt-2)"/>' +
      "</linearGradient>" +
      '<radialGradient id="pv-feltLight" cx="32%" cy="18%" r="80%">' +
      '<stop offset="0" stop-color="#fff" stop-opacity=".16"/>' +
      '<stop offset=".55" stop-color="#fff" stop-opacity="0"/>' +
      '<stop offset="1" stop-color="#000" stop-opacity=".22"/>' +
      "</radialGradient>" +
      '<radialGradient id="pv-ballGloss" cx="33%" cy="26%" r="72%">' +
      '<stop offset="0" stop-color="#fff" stop-opacity=".78"/>' +
      '<stop offset=".42" stop-color="#fff" stop-opacity=".12"/>' +
      '<stop offset=".72" stop-color="#fff" stop-opacity="0"/>' +
      '<stop offset="1" stop-color="#000" stop-opacity=".3"/>' +
      "</radialGradient>" +
      '<linearGradient id="pv-cueGrad" gradientUnits="userSpaceOnUse" x1="' +
      cueEnd.x +
      '" y1="' +
      cueEnd.y +
      '" x2="' +
      cueStart.x +
      '" y2="' +
      cueStart.y +
      '">' +
      '<stop offset="0" stop-color="#20140c"/>' +
      '<stop offset=".18" stop-color="' +
      cu.c2 +
      '"/>' +
      '<stop offset=".62" stop-color="' +
      cu.c1 +
      '"/>' +
      '<stop offset="1" stop-color="#f0e4c8"/>' +
      "</linearGradient>" +
      '<linearGradient id="pv-railGrad" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" style="stop-color:var(--rail-1)"/>' +
      '<stop offset=".5" style="stop-color:var(--rail-1)"/>' +
      '<stop offset="1" style="stop-color:var(--rail-2)"/>' +
      "</linearGradient>" +
      "</defs>" +
      '<rect class="pv-art-frame" x="' +
      TX +
      '" y="' +
      TY +
      '" width="' +
      TW +
      '" height="' +
      TH +
      '" rx="16"/>' +
      '<rect x="' +
      (TX + 3) +
      '" y="' +
      (TY + 3) +
      '" width="' +
      (TW - 6) +
      '" height="' +
      (TH - 6) +
      '" rx="14" fill="url(#pv-railGrad)" opacity=".55"/>' +
      '<rect class="pv-art-frame-in" x="' +
      (TX + 10) +
      '" y="' +
      (TY + 10) +
      '" width="' +
      (TW - 20) +
      '" height="' +
      (TH - 20) +
      '" rx="12" opacity=".55"/>' +
      '<rect class="pv-art-trim" x="' +
      (TX + 11) +
      '" y="' +
      (TY + 11) +
      '" width="' +
      (TW - 22) +
      '" height="' +
      (TH - 22) +
      '" rx="11"/>' +
      '<rect class="pv-art-felt" x="' +
      FX +
      '" y="' +
      FY +
      '" width="' +
      FW +
      '" height="' +
      FH +
      '" rx="5"/>' +
      '<rect x="' +
      FX +
      '" y="' +
      FY +
      '" width="' +
      FW +
      '" height="' +
      FH +
      '" rx="5" fill="url(#pv-feltLight)"/>' +
      '<rect x="' +
      FX +
      '" y="' +
      FY +
      '" width="' +
      FW +
      '" height="' +
      FH +
      '" rx="5" fill="none" stroke="rgba(0,0,0,.35)" stroke-width="2"/>' +
      '<line class="pv-art-headstring" x1="' +
      (FX + FW * 0.25) +
      '" y1="' +
      FY +
      '" x2="' +
      (FX + FW * 0.25) +
      '" y2="' +
      (FY + FH) +
      '"/>' +
      pockets +
      diamonds +
      '<g transform="translate(' +
      cueStart.x +
      " " +
      cueStart.y +
      ") rotate(" +
      (ang * 180) / Math.PI +
      ')">' +
      '<path class="pv-art-aim" d="M16 0 H' +
      (Math.hypot(target.x - cx, target.y - cy) - 12) +
      '"/>' +
      "</g>" +
      '<circle class="pv-art-ghost" cx="' +
      (cx + dx * 92) +
      '" cy="' +
      (cy + dy * 92) +
      '" r="8"/>' +
      '<line class="pv-art-cue" x1="' +
      cueEnd.x +
      '" y1="' +
      cueEnd.y +
      '" x2="' +
      cueStart.x +
      '" y2="' +
      cueStart.y +
      '"/>' +
      '<circle class="pv-art-cue-tip" cx="' +
      cueStart.x +
      '" cy="' +
      cueStart.y +
      '" r="2.1"/>' +
      '<g transform="translate(' +
      cx +
      " " +
      cy +
      ')">' +
      cueBall +
      "</g>" +
      ballMarkup +
      // v2.5.5：移除球桌左下角「CLUB 147」铭牌，只保留底部玩法编号
      '<text class="pv-art-note" x="' +
      HW / 2 +
      '" y="' +
      (HH - 8) +
      '" text-anchor="middle">TABLE NO. 01 · ' +
      m.en +
      "</text>" +
      "</svg>"

    var hero = $("hero")
    if (hero) {
      // v2.11.1：首页球台台呢固定用局内「经典原木」同款墨绿
      // （clothColor 0x1f6b34 / clothColor2 0x124a22）。此前跟随所选场景色，
      // 选「中式茶室」时台呢会被染成场景的棕色（#5a4322），与局内绿色台呢割裂。
      // 场景色只保留在场景缩略图上，不再覆盖球桌台呢。
      hero.style.setProperty("--felt-1", "#1f6b34")
      hero.style.setProperty("--felt-2", "#124a22")
    }
  }

  function updateHeroText() {
    var settings = readSettings()
    var rule = settings.lastRule || "nineball"
    if (!MODES[rule]) rule = "nineball"
    var m = MODES[rule]
    if ($("heroName")) $("heroName").textContent = m.name
    if ($("heroEn")) $("heroEn").textContent = m.en
    if ($("heroDesc")) $("heroDesc").textContent = m.desc
    if ($("dockMode")) $("dockMode").textContent = m.name
    var opp = settings.lastOpponent || "solo"
    if ($("dockOpp")) $("dockOpp").textContent = OPP_LABEL[opp] || "自己练习"
  }

  function paintModeBalls() {
    Object.keys(MODES).forEach(function (rule) {
      var card = document.querySelector(
        '#modeGrid .mode-card[data-rule="' + rule + '"]'
      )
      if (!card) return
      var color =
        rule === "nineball"
          ? "#f2c230"
          : rule === "eightball"
            ? "#f7f4ea"
            : rule === "snooker"
              ? "#c0392b"
              : rule === "freetraining"
                ? "#e0a92e"
                : "#9b7bff"
      card.style.setProperty("--ball", color)
    })
  }

  function bindNewButtons() {
    function go(id, screen) {
      var b = $(id)
      if (b)
        b.addEventListener("click", function () {
          if (window.__menuShowScreen) window.__menuShowScreen(screen)
        })
    }
    go("btnRules", "rules")
    go("btnAllSettings", "settings")
    go("btnSceneQuick", "scene")
    go("btnGuideDock", "guide")

    var lan = $("btnLanEntry")
    if (lan)
      lan.addEventListener("click", function () {
        if (window.__menuSelectOpponent) window.__menuSelectOpponent("lan")
      })
    setInterval(function () {
      if (!lan) return
      var s = readSettings()
      lan.classList.toggle("active", s.lastOpponent === "lan")
    }, 220)
  }

  function syncDots() {
    var cur = document.documentElement.getAttribute("data-ui-theme") || "ivory"
    document.querySelectorAll(".theme-dot").forEach(function (d) {
      var on = d.getAttribute("data-theme-value") === cur
      d.classList.toggle("on", on)
      d.classList.toggle("active", on)
    })
  }

  // v2.5.2：切换对手时重播左侧球台的 ballIn 入场动画，让左侧视觉与选择同步。
  // 不重建整张 SVG（v1.23.15 前重建整张会带来明显卡顿），只统一暂停一次动画、
  // 做一次强制重排再恢复，16 个球共用同一次布局刷新。
  function replayHeroBalls() {
    var art = $("heroArt")
    if (!art) return
    var balls = art.querySelectorAll(".pv-hb.pv-re-rack")
    if (!balls.length) return
    // animation 简写会清掉内联 animation-delay，必须先存完整 style 再原样恢复，
    // 保留 15 个球依次错峰 ballIn 的原有节奏。
    var styles = []
    Array.prototype.forEach.call(balls, function (el) {
      styles.push(el.getAttribute("style") || "")
      el.style.animation = "none"
    })
    void art.getBoundingClientRect()
    Array.prototype.forEach.call(balls, function (el, i) {
      el.setAttribute("style", styles[i])
    })
  }

  function init() {
    paintModeBalls()
    renderHero()
    updateHeroText()
    bindNewButtons()
    syncDots()

    // v1.23.15：球桌视觉的签名与文案的签名分离。
    //  - 球桌 SVG 只在玩法/场景/球杆变化时重建（这些才改变几何或场景色）；
    //  - 界面主题变化不再重建球桌——台呢/库边已走 CSS 变量，实时生效；
    //  - v2.5.2：对手变化重播入场动画（不重建 SVG）+ 立即更新文案，避免只更新文字的割裂感。
    var s0 = readSettings()
    var sig = {
      art: [s0.lastRule, s0.scene, s0.cue].join("|"),
      text: [s0.lastRule, s0.lastOpponent].join("|"),
      opp: s0.lastOpponent || "solo",
    }
    // menu-cn.js 选中对手后立即调用，无需等 250ms 轮询；同步刷新签名防重复重播
    window.__menuSyncHeroForOpponent = function () {
      var s = readSettings()
      sig.text = [s.lastRule, s.lastOpponent].join("|")
      sig.opp = s.lastOpponent || "solo"
      updateHeroText()
      replayHeroBalls()
    }
    function refresh() {
      var s = readSettings()
      var artSig = [s.lastRule, s.scene, s.cue].join("|")
      var textSig = [s.lastRule, s.lastOpponent].join("|")
      var oppSig = s.lastOpponent || "solo"
      if (artSig !== sig.art) {
        sig.art = artSig
        renderHero()
      }
      if (textSig !== sig.text) {
        sig.text = textSig
        updateHeroText()
      }
      if (oppSig !== sig.opp) {
        sig.opp = oppSig
        replayHeroBalls()
      }
    }
    setInterval(refresh, 250)

    document.querySelectorAll("#modeGrid .mode-card").forEach(function (c) {
      c.addEventListener("click", function () {
        setTimeout(function () {
          renderHero()
          updateHeroText()
        }, 0)
      })
    })
    document.querySelectorAll(".theme-dot").forEach(function (d) {
      d.addEventListener("click", function () {
        setTimeout(syncDots, 0)
      })
    })
  }

  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", init)
  else init()
})()
