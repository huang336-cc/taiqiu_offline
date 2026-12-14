import "./predom"
import { Table } from "../../src/model/table"
import { Ball, State } from "../../src/model/ball"
import { R } from "../../src/model/physics/constants"
import { TableGeometry } from "../../src/view/tablegeometry"
import { Vector3 } from "three"
import { AimCalculator } from "../../src/network/bot/aimcalculator"
import { Cue } from "../../src/view/cue"

const STEP = 0.001953125
const TX = TableGeometry.tableX, TY = TableGeometry.tableY
const cue = new Ball(new Vector3(0.5, 8*R, 0), undefined, 0)
const obj = new Ball(new Vector3(-TX, 8*R, 0), undefined, 1)
const others: Ball[] = []
for (let l = 2; l <= 15; l++) { const b = new Ball(new Vector3(TX*3,TY*3+l*0.1,0),undefined,l); b.setStationary(); b.state=State.InPocket; others.push(b) }
const table = new Table([cue,obj,...others]); table.cue=new Cue(); table.cueball=cue
const calc = new AimCalculator()
const hit = calc.generateShot(table,0,65*R,obj.pos.clone(),new Vector3(0,0,0))
table.cue!.aim=(hit.tablejson as {aim:never}).aim
table.cue!.hit(cue)
let guard=0, prevCount=0
while(!table.allStationary() && guard++<200000){
  try{
    const before=table.outcome.length
    table.advance(STEP)
    const news=table.outcome.slice(before)
    if(news.length && guard<700){
      const tags=news.map(o=>`${o.type}(${o.ballA?.label}${o.type==='Collision'?'-'+o.ballB?.label:''}${o.cushion||''})`).join(',')
      console.log(`f${guard} objX=${(obj.pos.x/R).toFixed(2)} objVX=${(obj.vel.x/R).toFixed(2)} cueX=${(cue.pos.x/R).toFixed(2)} cueVX=${(cue.vel.x/R).toFixed(2)} EVT=${tags}`)
    }
  }catch(e){ console.log('DEPTH ERR at',guard); break }
}
console.log('total events by type:', ['Collision','Cushion','Pot','OffTable','Hit'].map(t=>`${t}=${table.outcome.filter(o=>o.type===t).length}`).join(' '))
console.log('final objX',(obj.pos.x/R).toFixed(2),'objMoved',(obj.pos.distanceTo(new Vector3(-TX,8*R,0))/R).toFixed(2))
