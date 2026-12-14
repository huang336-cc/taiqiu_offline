import "./predom"
import { Table } from "../../src/model/table"
import { Ball, State } from "../../src/model/ball"
import { R } from "../../src/model/physics/constants"
import { TableGeometry } from "../../src/view/tablegeometry"
import { Vector3 } from "three"
import { AimCalculator } from "../../src/network/bot/aimcalculator"
import { Cue } from "../../src/view/cue"

const STEP=0.001953125, TX=TableGeometry.tableX, TY=TableGeometry.tableY
function shot(aimOffsetY:number){
  const cue=new Ball(new Vector3(0.5,8*R,0),undefined,0)
  const obj=new Ball(new Vector3(-TX,8*R,0),undefined,1)
  const others:Ball[]=[]
  for(let l=2;l<=15;l++){const b=new Ball(new Vector3(TX*3,TY*3+l*0.1,0),undefined,l);b.setStationary();b.state=State.InPocket;others.push(b)}
  const table=new Table([cue,obj,...others]);table.cue=new Cue();table.cueball=cue
  const calc=new AimCalculator()
  const aimPoint=obj.pos.clone().add(new Vector3(0,aimOffsetY,0))
  const hit=calc.generateShot(table,0,90*R,aimPoint,new Vector3(0,0,0))
  table.cue!.aim=(hit.tablejson as {aim:never}).aim
  table.cue!.hit(cue)
  const start=obj.pos.clone();let g=0,err=false
  while(!table.allStationary()&&g++<300000){try{table.advance(STEP)}catch{err=true;break}}
  return {moved:obj.pos.distanceTo(start)/R, dy:(obj.pos.y-start.y)/R, dx:(obj.pos.x-start.x)/R, err, frames:g}
}
for(const off of [0,0.5,0.8,1.0,1.4]){
  const r=shot(off*R)
  console.log(`瞄准y偏移=${off}R  目标球位移=${r.moved.toFixed(2)}R  Δx=${r.dx.toFixed(2)}R Δy=${r.dy.toFixed(2)}R  帧=${r.frames} 卡死=${r.err}`)
}
