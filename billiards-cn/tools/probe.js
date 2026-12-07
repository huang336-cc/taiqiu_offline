const puppeteer=require("puppeteer-core");
(async()=>{
const b=await puppeteer.launch({executablePath:"/usr/bin/google-chrome",headless:false,args:["--no-sandbox","--disable-setuid-sandbox","--no-zygote","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
const p=await b.newPage();
await p.evaluateOnNewDocument(()=>{try{localStorage.setItem("billiards_cn_settings_v1",JSON.stringify({cueTheme:"qingzhutingfeng"}))}catch(e){}});
await p.goto("http://127.0.0.1:8899/play.html?practice=true&ruletype=eightball&debug=1",{waitUntil:"networkidle2"});
await p.waitForFunction(()=>globalThis.__bc&&globalThis.__bc.container&&globalThis.__bc.container.table,{timeout:60000});
await new Promise(r=>setTimeout(r,1500));
const info=await p.evaluate(()=>{
 const c=window.__bc.container;
 const keys=Object.keys(c);
 const out={keys, hasView:!!c.view, hasView3d:!!c.view3d, probe:[]};
 for(const k of keys){const v=c[k]; if(v&&typeof v==="object"){ if(v.renderer||v.scene||v.camera) out.probe.push(k+" {renderer:"+!!v.renderer+",scene:"+!!v.scene+",camera:"+!!v.camera+"}"); }}
 // 沿 cueBody 父链找 scene
 const t=c.table, cb=t&&t.cue&&t.cue.cueBody;
 let node=cb, chain=[];
 while(node){chain.push(node.type+(node.name?"#"+node.name:"")); node=node.parent;}
 out.chain=chain;
 return out;
});
console.log(JSON.stringify(info,null,2));
await b.close();
})().catch(e=>{console.error(e);process.exit(1)});
