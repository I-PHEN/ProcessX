// A phone stand-in: phone-size screen at phone sharpness, processor slowed (CPU=2 times by default), 4G. The graphics chip is this laptop's.
import { BASE, launch, LABS, shot } from './lib.mjs';
const b=await launch();
const fps=(page,ms)=>page.evaluate((ms)=>new Promise(done=>{ const f=[]; let p=performance.now(); const t0=p; const k=n=>{ if(window.__drew){ f.push(n-p); p=n; window.__drew=false; } if(n-t0<ms) requestAnimationFrame(k); else { f.sort((a,b)=>a-b); done({fps:Math.round(1000*f.length/(n-t0)),p95:Math.round(f[Math.floor(f.length*.95)]),worst:Math.round(f.at(-1))}); } }; requestAnimationFrame(k); }),ms);
for(const lab of (process.env.ONLY?.split(',')??['plant',...LABS])){
  const ctx=await b.newContext({viewport:{width:390,height:844},deviceScaleFactor:3,isMobile:true,hasTouch:true,userAgent:'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36'});
  await ctx.route('**/api/events**',r=>r.fulfill({status:204,body:''}));
  // Only a frame that draws counts: at half rate the page is still asked 60 times a second, and shows 30.
  await ctx.addInitScript(()=>{ window.__drew=false; for(const n of ['drawElements','drawArrays','drawElementsInstanced','drawArraysInstanced']){ const o=WebGL2RenderingContext.prototype[n]; WebGL2RenderingContext.prototype[n]=function(...a){ window.__drew=true; return o.apply(this,a); }; } });
  const page=await ctx.newPage(); const c=await ctx.newCDPSession(page); await c.send('Network.enable');
  await c.send('Network.emulateNetworkConditions',{offline:false,latency:120,downloadThroughput:9e6/8,uploadThroughput:3e6/8}); await c.send('Emulation.setCPUThrottlingRate',{rate:+(process.env.CPU??2)});
  let bytes=0; c.on('Network.loadingFinished',e=>bytes+=e.encodedDataLength); const t0=Date.now();
  await page.goto(BASE+(lab==='plant'?'/plant':'/lab/'+lab),{waitUntil:'domcontentloaded',timeout:90000});
  await page.waitForSelector('[role=dialog][aria-label=Welcome]',{timeout:40000}).catch(()=>{}); const w=Date.now()-t0;
await page.waitForFunction(()=>!document.querySelector('[aria-hidden="false"] svg.animate-spin'),null,{timeout:15000}).catch(()=>{}); const ready=Date.now()-t0; const mb=(bytes/1e6).toFixed(1);
  await page.waitForTimeout(400); await page.screenshot({path:shot(`speed-${lab}`)}); await page.getByRole('button',{name:'Let me explore'}).click().catch(()=>{}); await page.waitForTimeout(2500);
  const still=await fps(page,4000);
  const turning=fps(page,4000); for(let i=0;i<14;i++){ await page.mouse.move(120+i*10,380); if(i===0) await page.mouse.down(); await page.waitForTimeout(200);} await page.mouse.up(); const t=await turning;
  console.log(`${lab.padEnd(15)} welcome ${(w/1000).toFixed(1)}s | 3D shown ${(ready/1000).toFixed(1)}s | ${mb} MB | still ${still.fps} fps (slow frame ${still.p95} ms) | turning ${t.fps} fps (slow frame ${t.p95}, worst ${t.worst} ms)`);
  await ctx.close();
}
await b.close();
