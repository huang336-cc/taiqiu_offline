/* v2.6.0：统一可交互卡片（role="button"）的键盘行为与焦点可达性。
   替代散落在页面脚本里的手写 keydown，动态插入的节点也自动补齐。 */
(function () {
  function enhanceCard(card) {
    if (!card || card.nodeType !== 1 || card.dataset.a11yBound === "1") return
    card.dataset.a11yBound = "1"
    if (!card.hasAttribute("tabindex")) card.setAttribute("tabindex", "0")
    // 特殊控件（如回放备注编辑）可声明 data-a11y-key="manual" 自行处理键盘
    if (card.dataset.a11yKey === "manual") return
    card.addEventListener("keydown", function (e) {
      // 内部嵌套按钮（如「规则」）由自身处理，避免冒泡触发父卡片点击
      if (e.target !== card) return
      if (e.key === "Enter" || e.key === " " || e.key === "Spacebar") {
        e.preventDefault()
        card.click()
      }
    })
  }

  function scan(root) {
    if (!root || !root.querySelectorAll) return
    var list = root.querySelectorAll('[role="button"]')
    for (var i = 0; i < list.length; i++) enhanceCard(list[i])
  }

  window.__a11yEnhanceCards = scan

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      scan(document)
    })
  } else {
    scan(document)
  }

  if (window.MutationObserver) {
    var mo = new MutationObserver(function (records) {
      for (var i = 0; i < records.length; i++) {
        var added = records[i].addedNodes
        for (var j = 0; j < added.length; j++) {
          var node = added[j]
          if (node && node.nodeType === 1) {
            if (node.getAttribute && node.getAttribute("role") === "button") {
              enhanceCard(node)
            }
            scan(node)
          }
        }
      }
    })
    mo.observe(document.documentElement, { childList: true, subtree: true })
  }
})()
