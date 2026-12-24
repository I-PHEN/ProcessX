import path from 'node:path';
import { launch, open, shot } from './lib.mjs';
const wav=path.resolve(process.argv[2]);
const b=await launch(['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream',`--use-file-for-fake-audio-capture=${wav}%noloop`]);
const {page,errs}=await open(b,'/lab/compressor',{ai:true,seen:true,permissions:['microphone']});
const t0=Date.now(); const s=()=>((Date.now()-t0)/1000).toFixed(1)+'s'; const log=(...a)=>console.log(s(),...a);
await page.evaluate(()=>{ window.__a=[]; const P=HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play=function(){ this.addEventListener('playing',()=>window.__a.push(['playing',Date.now()]),{once:true}); this.addEventListener('ended',()=>window.__a.push(['ended',Date.now()]),{once:true}); return P.call(this); }; const S=AudioBufferSourceNode.prototype.start; AudioBufferSourceNode.prototype.start=function(...x){ if(this.buffer&&!this.loop&&this.buffer.duration>0.4) window.__a.push(['clip '+this.buffer.duration.toFixed(1)+'s',Date.now()]); return S.apply(this,x); }; });
page.on('request',r=>{ if(/\/api\/(talk|tts|tutor)/.test(r.url())) log('->',r.method(),new URL(r.url()).pathname); });
page.on('requestfailed',r=>{ if(/\/api\/(talk|tts|tutor)/.test(r.url())) log('dropped',r.method(),new URL(r.url()).pathname,r.failure()?.errorText); });
page.on('response',r=>{ if(/\/api\/(talk|tts|tutor)/.test(r.url())) log('<-',r.status(),new URL(r.url()).pathname, 'heard:',decodeURIComponent(r.headers()['x-gibbs-heard']??'-')); });
await page.waitForTimeout(6000); log('tap Talk'); const tap=Date.now();
await page.getByRole('button',{name:/Talk to Gibbs/}).click(); await page.waitForTimeout(3500); await page.screenshot({path:shot('talk-listening')});
let last=''; for(let i=0;i<110;i++){ const t=(await page.evaluate(()=>[...document.querySelectorAll('[role=status],[aria-live],[data-testid*=caption],[data-testid*=talk]')].map(e=>e.innerText).join(' | '))).replace(/\s+/g,' ').slice(0,300); if(t&&t!==last){ log('screen:',t); last=t; } if(i===28) await page.screenshot({path:shot('talk-answer')}); await page.waitForTimeout(400); }
await page.screenshot({path:shot('talk-end')});
console.log('sound', (await page.evaluate(()=>window.__a)).map(([k,t])=>k+' at '+((t-tap)/1000).toFixed(1)+'s after tap').join(', ')); console.log('errors',[...new Set(errs)]);
await b.close();
