import { id, getInput } from "../utils/dom"

/**
 * Generate SVG markup for a ball icon with a blue dot at the given angle.
 * @param angleDeg - 0=N ↑, 90=E →, 180=S ↓, 270=W ←
 * @returns SVG markup string
 */
export function ballSvg(angleDeg: number): string {
  const rad = (angleDeg * Math.PI) / 180
  const offset = 4.0 // dot offset from center
  const cx = (10 + offset * Math.sin(rad)).toFixed(1)
  const cy = (10 - offset * Math.cos(rad)).toFixed(1)
  return `<svg width="20" height="20" viewBox="0 0 20 20" style="vertical-align:middle"><circle cx="10" cy="10" r="7.2" fill="white" stroke="black" stroke-width="0.5"/><circle cx="${cx}" cy="${cy}" r="1.5" fill="blue"/></svg>`
}

// P0（v2.4.5）：聊天消息允许的标签与属性白名单。
// 旧实现只过滤了标签名、完全没动属性 —— <svg onload=...>、<a href="javascript:...">
// 都能执行任意 JS；APK 里页面还能调 __upd/__lan/__save 桥。现在：
//   · 非白名单标签整棵移除；
//   · 白名单标签只保留下面列出的展示属性，其余（on*、style、id、class…）全部剥掉；
//   · <a> 只保留 http(s) href，并强制 rel=noopener noreferrer。
const ALLOWED_TAGS: Record<string, string[]> = {
  svg: ["width", "height", "viewbox"],
  circle: ["cx", "cy", "r", "fill", "stroke", "stroke-width"],
  a: ["href"],
  br: [],
}

function isSafeHref(value: string): boolean {
  return /^https?:\/\//i.test(value.trim())
}

export class Chat {
  chatoutput: HTMLElement | null
  chatInput!: HTMLElement | null
  chatSend: HTMLElement | null
  chatInputText: HTMLInputElement | null
  send
  constructor(send: (msg: any) => void) {
    this.chatoutput = id("chatoutput")
    this.chatInputText = getInput("chatinputtext")
    this.chatSend = id("chatsend")
    this.chatSend?.addEventListener("click", this.sendClicked)
    this.send = send
  }

  sendClicked = (_: any) => {
    this.send(this.chatInputText?.value)
    this.showMessage(this.chatInputText?.value)
  }

  showMessage(msg: string | null | undefined) {
    if (!this.chatoutput || msg === undefined || msg === null) {
      this.updateScroll()
      return
    }

    if (msg.includes("<")) {
      const template = document.createElement("template")
      template.innerHTML = msg
      const content = template.content

      const sanitize = (node: Node) => {
        if (node.nodeType === Node.ELEMENT_NODE) {
          const el = node as Element
          const tag = el.tagName.toLowerCase()
          const allowedAttrs = ALLOWED_TAGS[tag]
          if (!allowedAttrs) {
            // 非白名单标签：连同子树整棵移除（script/style/foreignObject 等）
            el.remove()
            return
          }
          for (const attr of Array.from(el.attributes)) {
            const name = attr.name.toLowerCase()
            if (!allowedAttrs.includes(name)) {
              el.removeAttribute(attr.name)
              continue
            }
            if (tag === "a" && name === "href" && !isSafeHref(attr.value)) {
              el.removeAttribute(attr.name)
            }
          }
          if (tag === "a") {
            el.setAttribute("rel", "noopener noreferrer")
          }
        }
        Array.from(node.childNodes).forEach(sanitize)
      }

      sanitize(content)
      this.chatoutput.appendChild(content)
    } else {
      if (msg.length > 2) {
        this.chatoutput.appendChild(document.createElement("br"))
      }
      this.chatoutput.appendChild(document.createTextNode(msg))
    }
    this.updateScroll()
  }

  updateScroll() {
    if (this.chatoutput) {
      this.chatoutput.scrollTop = this.chatoutput.scrollHeight
    }
  }
}
