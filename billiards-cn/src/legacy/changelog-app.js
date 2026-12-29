/**
 * 在线完整更新履历页应用（v2.4.10，A + B + D 优化）。
 *
 * A：changelog.html 内联 content-visibility:auto 让浏览器原生跳过屏幕外绘制；
 * B：全量正文拆至 changelog-full.js，本脚本仅挂载视口附近 ±3 组（虚拟滚动）；
 * D：默认折叠为「版本号 + 一行小结」，点击就地展开完整条目，支持搜索/筛选定位。
 *
 * 无依赖、无构建，供静态站点直接加载。
 */
(function () {
  "use strict"

  var raw = window.__FULL_CHANGELOG_HTML || ""
  var viewport = document.getElementById("clViewport")
  var win = document.getElementById("clWindow")
  var topSpacer = document.getElementById("clTopSpacer")
  var botSpacer = document.getElementById("clBottomSpacer")
  var stat = document.getElementById("clStat")
  var search = document.getElementById("clSearch")
  var topBtn = document.getElementById("clTop")
  var toggleAll = document.getElementById("clToggleAll")
  var filterBtns = {
    all: document.getElementById("clAll"),
    v2: document.getElementById("clV2"),
    v1: document.getElementById("clV1"),
  }
  if (!viewport || !win || !topSpacer || !botSpacer) return

  // v2.13.1：关闭浏览器滚动锚定（scroll anchoring）。虚拟滚动自己用
  // topSpacer / botSpacer 维护滚动高度；快速滑动时挂载窗口前移会让 topSpacer
  // 一次长高上千像素，Chrome 的滚动锚定会再替用户补一次 scrollTop，与惯性
  // 滚动叠加成正反馈，轻滑一下就被放大成瞬间滑到底。CSS 里已声明同款规则，
  // 这里再写一次兜底（防止旧 HTML 被缓存）。
  viewport.style.overflowAnchor = "none"

  var OVERSCAN = 3
  var MARGIN = 10

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]
    })
  }

  // ---------- 解析全量归档 ----------
  var parts = raw.split(/(?=<div class="setting-group">)/).filter(Boolean)
  var all = []
  for (var p = 0; p < parts.length; p++) {
    var part = parts[p].replace(/(\s*<\/div>\s*)+$/, "</div>")
    var hm = part.match(/<h3>([\s\S]*?)<\/h3>/)
    if (!hm) continue
    var title = hm[1].trim()
    var vm = title.match(/v?([0-9][0-9.]*)/)
    var ver = vm ? vm[1] : ""
    var detail = part.slice(part.indexOf("</h3>") + 5).replace(/<\/div>\s*$/, "").trim()
    var li = detail.match(/<li[^>]*>([\s\S]*?)<\/li>/i)
    var summary = li ? li[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim() : ""
    if (summary.length > 110) summary = summary.slice(0, 110) + "…"
    all.push({
      ver: ver,
      title: title,
      detail: detail,
      summary: summary,
      text: (title + " " + detail.replace(/<[^>]+>/g, " ")).toLowerCase(),
      expanded: false,
    })
  }

  function estH(item, expanded) {
    if (!expanded) return 72
    return Math.max(120, 96 + Math.ceil(item.detail.length / 50) * 24)
  }

  // ---------- 虚拟滚动状态 ----------
  var view = []
  var heights = []
  var offsets = [0]
  var first = 0
  var last = 0
  var raf = 0
  var filt = "all"
  var query = ""
  var allExpanded = false

  function rebuildOffsets() {
    offsets = new Array(view.length + 1)
    offsets[0] = 0
    for (var i = 0; i < view.length; i++) {
      offsets[i + 1] = offsets[i] + (heights[i] || 72) + MARGIN
    }
  }

  function lowerBound(y) {
    var lo = 0
    var hi = view.length
    while (lo < hi) {
      var mid = (lo + hi) >> 1
      if (offsets[mid + 1] <= y) lo = mid + 1
      else hi = mid
    }
    return lo
  }

  function syncSpacers() {
    topSpacer.style.height = offsets[first] + "px"
    botSpacer.style.height = Math.max(0, offsets[view.length] - offsets[last]) + "px"
  }

  function itemHTML(item, idx) {
    var arrow = '<span class="cl-arrow">▶</span>'
    if (item.expanded) {
      return (
        '<div class="setting-group open" data-i="' + idx + '"><h3>' + arrow + item.title +
        '</h3><div class="cl-detail">' + item.detail + '</div></div>'
      )
    }
    return (
      '<div class="setting-group" data-i="' + idx + '"><h3>' + arrow + item.title +
        '</h3><p class="cl-summary">' + esc(item.summary) + '</p></div>'
    )
  }

  function render(force) {
    raf = 0
    if (!view.length) {
      first = 0
      last = 0
      topSpacer.style.height = "0px"
      botSpacer.style.height = "0px"
      win.innerHTML = '<div class="cl-empty">没有匹配的履历版本</div>'
      topBtn.style.display = "none"
      return
    }
    var y = viewport.scrollTop || 0
    var vh = viewport.clientHeight || 600
    var start = Math.max(0, lowerBound(y) - OVERSCAN)
    var end = Math.min(view.length, lowerBound(y + vh) + OVERSCAN + 1)
    if (!force && start >= first && end <= last) return

    var anchor = y - offsets[start]
    first = start
    last = end
    var out = []
    for (var k = start; k < end; k++) out.push(itemHTML(view[k], k))
    win.innerHTML = out.join("")

    var nodes = win.children
    var changed = false
    for (var j = 0; j < nodes.length && start + j < end; j++) {
      var node = nodes[j]
      // 窗口内显式可见，确保 offsetHeight 为真实高度；窗口外仍由 A 方案跳过绘制
      node.style.contentVisibility = "visible"
      var h = node.offsetHeight || node.getBoundingClientRect().height
      if (h > 0 && Math.abs(h - heights[start + j]) > 1) {
        heights[start + j] = h
        changed = true
      }
    }
    if (changed) {
      rebuildOffsets()
      var corrected = offsets[start] + anchor
      if (Math.abs(corrected - y) > 1) viewport.scrollTop = corrected
    }
    syncSpacers()
    topBtn.style.display = (viewport.scrollTop > 600) ? "block" : "none"
  }

  function schedule() {
    if (!raf) raf = requestAnimationFrame(function () { render(false) })
  }

  // ---------- 筛选与搜索 ----------
  function applyFilter() {
    view = []
    for (var i = 0; i < all.length; i++) {
      var it = all[i]
      if (filt === "v2" && it.ver.charAt(0) !== "2") continue
      if (filt === "v1" && it.ver.charAt(0) !== "1") continue
      if (query && it.text.indexOf(query) < 0) continue
      view.push(it)
    }
    heights = view.map(function (it) { return estH(it, it.expanded) })
    rebuildOffsets()
    first = 0
    last = 0
    viewport.scrollTop = 0
    stat.textContent = "共 " + all.length + " 版 · 当前显示 " + view.length + " 版" +
      (query ? "（关键词：" + query + "）" : "")
    render(true)
  }

  function setFilter(name) {
    filt = name
    Object.keys(filterBtns).forEach(function (k) {
      if (filterBtns[k]) filterBtns[k].classList.toggle("on", k === name)
    })
    applyFilter()
  }

  if (filterBtns.all) filterBtns.all.addEventListener("click", function () { setFilter("all") })
  if (filterBtns.v2) filterBtns.v2.addEventListener("click", function () { setFilter("v2") })
  if (filterBtns.v1) filterBtns.v1.addEventListener("click", function () { setFilter("v1") })

  var typing = 0
  if (search) {
    search.addEventListener("input", function () {
      clearTimeout(typing)
      typing = setTimeout(function () {
        query = (search.value || "").trim().toLowerCase()
        applyFilter()
      }, 100)
    })
  }

  if (toggleAll) {
    toggleAll.addEventListener("click", function () {
      allExpanded = !allExpanded
      var topIdx = lowerBound(viewport.scrollTop || 0)
      var topItem = view[topIdx]
      var delta = topItem ? (viewport.scrollTop - offsets[topIdx]) : 0
      for (var i = 0; i < all.length; i++) all[i].expanded = allExpanded
      heights = view.map(function (it) { return estH(it, it.expanded) })
      rebuildOffsets()
      if (topItem) viewport.scrollTop = offsets[topIdx] + delta
      toggleAll.textContent = allExpanded ? "全部收起" : "全部展开"
      render(true)
    })
  }

  // ---------- 就地展开/收起 ----------
  win.addEventListener("click", function (e) {
    var node = e.target && e.target.closest ? e.target.closest(".setting-group") : null
    if (!node) return
    var idx = Number(node.getAttribute("data-i"))
    var item = view[idx]
    if (!item) return
    var anchor = (viewport.scrollTop || 0) - offsets[idx]
    item.expanded = !item.expanded
    heights[idx] = estH(item, item.expanded)
    rebuildOffsets()
    viewport.scrollTop = offsets[idx] + anchor
    render(true)
  })

  viewport.addEventListener("scroll", function () {
    schedule()
    topBtn.style.display = (viewport.scrollTop > 600) ? "block" : "none"
  }, { passive: true })
  window.addEventListener("resize", function () { render(true) })
  topBtn.addEventListener("click", function () { viewport.scrollTop = 0 })

  // ---------- 初始化（支持 #v2.4.7 直接定位并展开） ----------
  function applyHash() {
    var hash = (window.location.hash || "").replace(/^#/, "")
    if (!/^v?[0-9]/.test(hash)) return
    query = hash.toLowerCase()
    if (search) search.value = hash
    applyFilter()
    if (view.length) {
      view[0].expanded = true
      heights[0] = estH(view[0], true)
      rebuildOffsets()
      render(true)
    }
  }
  window.addEventListener("hashchange", applyHash)
  applyFilter()
  applyHash()
})()
