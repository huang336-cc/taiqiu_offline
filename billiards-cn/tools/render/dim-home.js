const puppeteer=require("puppeteer-core")
;(async()=>{const br=await puppeteer.launch({executablePath:"/usr/bin/chromium",headless:false,args:["--no-sandbox","--window-size=1300,700","--user-data-dir=/tmp/cd"+Date.now()]})
const p=await br.newPage();await p.setViewport({width:1200,height:540})
await p.goto("http://127.0.0.1:8191/menu.html",{waitUntil:"load"});await new Promise(r=>setTimeout(r,700))
console.log(JSON.stringify(await p.evaluate(()=>{
 const q=s=>{const e=document.querySelector(s);if(!e)return null;const r=e.getBoundingClientRect();return{x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)}}
 const svg=document.querySelector("#heroArt svg")
 return {hero:q("#screen-home .hero"),head:q("#screen-home .hero-head"),art:q("#screen-home .hero-art"),stage:q("#heroArt"),svg:q("#heroArt svg"),foot:q("#screen-home .hero-foot"),vb:svg?svg.getAttribute("viewBox"):null,cssW:svg?getComputedStyle(svg).width:null,cssH:svg?getComputedStyle(svg).height:null}
}),null,1));await br.close()})()
