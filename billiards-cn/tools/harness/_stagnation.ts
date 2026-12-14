import "./predom"
import { Table } from "../../src/model/table"
import { Ball, State } from "../../src/model/ball"
import { R } from "../../src/model/physics/constants"
import { TableGeometry } from "../../src/view/tablegeometry"
import { Vector3 } from "three"
import { Professional } from "../../src/network/bot/strategies/professional"
import { AimCalculator } from "../../src/network/bot/aimcalculator"
import { Cue } from "../../src/view/cue"

const TX = TableGeometry.tableX, TY = TableGeometry.tableY
const cue = new Ball(new Vector3(0.5, 8*R, 0), undefined, 0)
const obj = new Ball(new Vector3(-TX, 8*R, 0), undefined, 1)
const others: Ball[] = []
for (let l = 2; l <= 15; l++) { const b = new Ball(new Vector3(TX*3,TY*3+l*0.1,0),undefined,l); b.setStationary(); b.state=State.InPocket; others.push(b) }
const table = new Table([cue,obj,...others]); table.cue=new Cue(); table.cueball=cue
const calc = new AimCalculator()
const strategy = new Professional()
const ctx:any={ table, cueBall:cue, validTargetBalls:[obj], ballInHand:false, pockets:calc.pockets, ruleName:"eightball", opponentBalls:[], isBreak:false }

// 只决策，不推进物理：前两杆局面视为不变，观察打法切换
for(let i=1;i<=4;i++){
  const events=strategy.aim(ctx,calc)
  const hit:any=events.find((e:any)=>e.type==="hit")??events[events.length-1]
  const aim=hit.tablejson?.aim
  console.log(`第${i}杆 path=${(strategy as any).lastShotPath} angle=${(aim.angle*180/Math.PI).toFixed(1)}° power=${aim.power.toFixed(3)} (${(aim.power/R).toFixed(1)}R)`)
}
