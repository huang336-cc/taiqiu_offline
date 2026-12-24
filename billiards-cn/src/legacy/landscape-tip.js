/* v2.1.13：在线网页版竖屏游玩提示（非阻断）
 * - 仅在浏览器环境 + 移动设备 + 竖屏时显示
 * - 安卓壳（billiards.local）与桌面浏览器不显示
 * - 指针事件默认穿透，不挡游戏操作；可关闭（本次会话内不再提示）
 * - 旋转到横屏自动隐藏，转回竖屏再次出现
 */
;(function () {
  "use strict"
  if (location.hostname === "billiards.local") return

  var ua = navigator.userAgent || ""
  var coarse = false
  try {
    coarse = window.matchMedia && window.matchMedia("(pointer: coarse)").matches
  } catch (e) {}
  var mobile = /Android|iPhone|iPad|iPod|Mobile|HarmonyOS/i.test(ua) || (coarse && Math.min(screen.width || 9999, screen.height || 9999) < 1024)
  if (!mobile) return

  var KEY = "billiards_landscape_tip_closed"
  var closed = false
  try {
    closed = sessionStorage.getItem(KEY) === "1"
  } catch (e) {}
  if (closed) return

  var style = document.createElement("style")
  style.textContent =
    "#landscapeTip{position:fixed;left:50%;top:calc(env(safe-area-inset-top,0px) + 62px);transform:translateX(-50%);z-index:9998;" +
    "display:flex;align-items:center;gap:8px;max-width:calc(100vw - 20px);padding:7px 8px 7px 12px;border-radius:999px;" +
    "background:var(--ui-surface,#141b27);color:var(--ui-ink,#e9eef6);border:1px solid var(--ui-line,rgba(210,180,110,.45));" +
    "box-shadow:0 6px 20px rgba(0,0,0,.35);font-family:var(--font-family-primary,system-ui,-apple-system,sans-serif);" +
    "font-size:12.5px;font-weight:600;line-height:1.25;white-space:nowrap;pointer-events:none;opacity:0;transition:opacity .22s ease}" +
    "#landscapeTip.is-on{opacity:1}" +
    "#landscapeTip[hidden]{display:none}" +
    "#landscapeTip .lt-ico{width:18px;height:18px;flex:0 0 auto;color:var(--ui-accent,#d9b25a);animation:lt-rot 2.4s ease-in-out infinite}" +
    "#landscapeTip .lt-ico svg{display:block;width:100%;height:100%}" +
    "@keyframes lt-rot{0%,100%{transform:rotate(0)}50%{transform:rotate(-90deg)}}" +
    "#landscapeTip .lt-close{pointer-events:auto;flex:0 0 auto;width:20px;height:20px;padding:0;border:none;border-radius:50%;" +
    "background:transparent;color:inherit;opacity:.65;font-size:15px;line-height:1;cursor:pointer;font-family:inherit}" +
    "#landscapeTip .lt-close:active{opacity:1}"
  ;(document.head || document.documentElement).appendChild(style)

  var el = document.createElement("div")
  el.id = "landscapeTip"
  el.setAttribute("role", "status")
  el.setAttribute("aria-live", "polite")
  el.hidden = true
  el.innerHTML =
    '<span class="lt-ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<rect x="7" y="2.5" width="10" height="19" rx="2.2"/><line x1="11" y1="18.6" x2="13" y2="18.6"/>' +
    '<path d="M4.6 9.6a4.4 4.4 0 0 1 4.4-4.4"/><polyline points="4 6 4.6 9.6 8.2 9.2"/></svg></span>' +
    '<span class="lt-text">横屏游玩体验更佳</span>' +
    '<button class="lt-close" type="button" aria-label="不再提示">×</button>'

  function isPortrait() {
    return window.innerHeight > window.innerWidth
  }
  function update() {
    if (closed || !isPortrait()) {
      el.hidden = true
      el.classList.remove("is-on")
      return
    }
    if (!el.parentNode) (document.body || document.documentElement).appendChild(el)
    el.hidden = false
    // 下一帧加透明度过渡，避免从 hidden 直接闪现
    requestAnimationFrame(function () {
      if (!el.hidden) el.classList.add("is-on")
    })
  }

  el.querySelector(".lt-close").addEventListener("click", function (e) {
    e.preventDefault()
    e.stopPropagation()
    closed = true
    try {
      sessionStorage.setItem(KEY, "1")
    } catch (err) {}
    el.hidden = true
    el.classList.remove("is-on")
  })

  var timer
  function schedule() {
    clearTimeout(timer)
    timer = setTimeout(update, 80)
  }
  window.addEventListener("resize", schedule)
  window.addEventListener("orientationchange", schedule)
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", update)
  else update()
})()
