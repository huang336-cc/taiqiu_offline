/**
 * v2.2.1 探针：局域网对战四项修复的行为验证（直接驱动真实 LanRelay）
 *
 * 覆盖用户本轮反馈：
 *   1. 继续对战一白一彩：End 残局态收到新页面 hello 时，不得下发残局快照
 *   2. 断线重连弹窗常驻：收到任意 ev 必须精确 dismiss("lan-room")
 *   3. 同代重连：主机补发一条心跳 ev（触发客机关窗）
 *   4. 犯规摆球 useStartPos 语义在 rules 层（见代码审查，本探针不重复）
 *
 * 运行：npx tsx tools/harness/lanfix.ts
 */
import { LanRelay } from "../../src/network/client/lanrelay"

interface Sent {
  k: string
  d?: string
  epoch?: number
}

function makeContainer(controllerName: string, dismissed: string[]) {
  return {
    controller: { name: controllerName },
    notification: {
      stickyKey: "lan-room",
      dismiss: (key?: string) => dismissed.push(key ?? "<none>"),
    },
    table: {
      serialise: () => ({ balls: [], aim: undefined }),
    },
    notifyLocal: () => {},
    notify: () => {},
  } as any
}

function makeRelay(role: "host" | "join", container: any) {
  // 不调用 subscribe，避免 open() 触发建链；直接测私有方法。
  const relay = new LanRelay(role, "1.2.3.4", "eightball", container, 0)
  // 捕获 send：优先原生通道 mock，以便读取信封
  const sent: Sent[] = []
  ;(globalThis as any).__lan = {
    wsSend: (text: string) => {
      sent.push(JSON.parse(text))
      return true
    },
    wsConnect: () => {},
    wsClose: () => {},
  }
  return { relay, sent }
}

let pass = 0
let fail = 0
function check(name: string, cond: boolean, detail: string) {
  if (cond) {
    pass++
    console.log(`✓ ${name} — ${detail}`)
  } else {
    fail++
    console.log(`✗ ${name} — ${detail}`)
  }
}

// ---- 用例1：End 态收到新页面 hello（epoch=0），不下发残局快照 ----
{
  const dismissed: string[] = []
  const container = makeContainer("End", dismissed)
  const { relay, sent } = makeRelay("host", container)
  // 模拟主机已开过一局
  ;(relay as any).begun = true
  ;(relay as any).epoch = 12345
  // onHello 内部会 pushSelfDiag → fileLog（无 bridge.diagLog，安全跳过）
  ;(relay as any).onHello({ k: "hello", ruletype: "eightball", epoch: 0 })
  const evCount = sent.filter((s) => s.k === "ev").length
  check(
    "End 态不下发残局快照",
    evCount === 0,
    `发出 ev 数=${evCount}（期望 0）`
  )
}

// ---- 用例2：对局中（Aim）收到新页面 hello，正常下发快照（不回归） ----
{
  const dismissed: string[] = []
  const container = makeContainer("Aim", dismissed)
  const { relay, sent } = makeRelay("host", container)
  ;(relay as any).begun = true
  ;(relay as any).epoch = 12345
  ;(relay as any).onHello({ k: "hello", ruletype: "eightball", epoch: 0 })
  // sendSnapshot 会连发三轮，每轮 WatchEvent+ScoreEvent(+可能 StartAim)
  const evCount = sent.filter((s) => s.k === "ev").length
  check(
    "对局中收到新页面仍下发快照",
    evCount > 0,
    `发出 ev 数=${evCount}（期望 >0）`
  )
}

// ---- 用例3：收到 ev 时精确 dismiss lan-room ----
{
  const dismissed: string[] = []
  const container = makeContainer("WatchAim", dismissed)
  const { relay } = makeRelay("join", container)
  // 喂一条普通对局事件
  ;(relay as any).handleEnvelope(
    JSON.stringify({ k: "ev", d: "some-game-event", epoch: 7 })
  )
  check(
    "收到 ev 即关闭房间弹窗",
    dismissed.includes("lan-room"),
    `dismiss 调用=${JSON.stringify(dismissed)}`
  )
}

// ---- 用例4：同代重连（sameSession）补发心跳 ev ----
{
  const dismissed: string[] = []
  const container = makeContainer("Aim", dismissed)
  const { relay, sent } = makeRelay("host", container)
  ;(relay as any).begun = true
  ;(relay as any).epoch = 777
  // peerEpoch=777 与本机一致 → sameSession
  ;(relay as any).onHello({ k: "hello", ruletype: "eightball", epoch: 777 })
  const evs = sent.filter((s) => s.k === "ev")
  check(
    "同代重连补发心跳",
    evs.length >= 1,
    `心跳 ev 数=${evs.length}（期望 >=1）`
  )
}

console.log(`\n结果：通过 ${pass} 项，失败 ${fail} 项`)
process.exit(fail === 0 ? 0 : 1)
