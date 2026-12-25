import { launch, open, pool, LABS, shot } from './lib.mjs';
const b = await launch(); const T=Date.now();
await pool([...LABS,'plant'].filter(l=>!process.env.ONLY||process.env.ONLY.split(',').includes(l)), 3, async (lab) => {
  const t0=Date.now(); const s=()=>Math.round((Date.now()-t0)/1000); const o=[]; let h;
  try {
    h = await open(b, lab==='plant'?'/plant':`/lab/${lab}`); const { page }=h;
    await page.evaluate(()=>{ window.__ends=0; window.__fails=[]; const P=HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play=function(){ this.addEventListener('ended',()=>window.__ends++,{once:true}); const r=P.call(this); r?.catch(e=>window.__fails.push(e.name)); return r; }; });
    await page.locator('[role=dialog][aria-label=Welcome]').waitFor({timeout:60000}); o.push('welcome '+s()+'s');
    await page.getByRole('button',{name:/Walk me through/}).click(); const t1=Date.now();
    const subs=new Set(); let pictured=false, lastSub='', lastAt=Date.now(), longest=0, longestAt='';
    for(;;){
      if (await page.locator('#your-turn-heading').count()) break;
      const sub=await page.locator('[data-testid=story-subtitle]').first().innerText({timeout:300}).catch(()=> '');
      if(sub&&sub!==lastSub){ subs.add(sub); lastSub=sub; lastAt=Date.now(); } else if(Date.now()-lastAt>longest){longest=Date.now()-lastAt; longestAt=lastSub.slice(0,50);}
      const el=(Date.now()-t1)/1000; if(!pictured&&el>45){ pictured=true; await page.screenshot({path:shot(`story-${lab}`)}); }
      if(el>330){ o.push('STORY DID NOT END'); break; }
      await page.waitForTimeout(400);
    }
    o.push(`story ${Math.round((Date.now()-t1)/1000)}s, ${subs.size} subtitles, longest same line ${Math.round(longest/1000)}s "${longestAt}"`);
    await page.screenshot({path:shot(`predict-${lab}`)});
    for (const g of await page.locator('[role=dialog] [role=group]').all()) await g.getByRole('button',{name:'Yes'}).click();
    const t2=Date.now(); await page.locator('[role=dialog][aria-labelledby=your-turn-heading] button:not([aria-pressed])').first().click();
    await page.getByText('What really happened').waitFor({timeout:120000}); o.push(`follow-up ${Math.round((Date.now()-t2)/1000)}s`);
    o.push('reveal: '+(await page.locator('[role=dialog][aria-labelledby=your-turn-heading]').innerText()).replace(/\s+/g,' ').slice(0,330));
    await page.screenshot({path:shot(`reveal-${lab}`)});
    await page.locator('[role=dialog][aria-labelledby=your-turn-heading] button').last().click(); await page.waitForTimeout(500);
    await page.locator('[role=dialog][aria-labelledby=your-turn-heading] button').last().click(); await page.waitForTimeout(1500);
    o.push('closed '+((await page.locator('#your-turn-heading').count())===0));
    const m=await page.evaluate(()=>({ends:window.__ends,fails:window.__fails})); o.push(`voice clips loaded ${h.audio.length} (${h.audio.filter(a=>!/^2/.test(a)).length} bad), played to end ${m.ends}, refused ${m.fails.length} ${[...new Set(m.fails)]}`);
  } catch(e){ o.push('FAILED '+e.message.split('\n')[0]); await h?.page.screenshot({path:shot(`fail-story-${lab}`)}).catch(()=>{}); }
  if(h) o.push('errors: '+([...new Set(h.errs)].join(' ; ')||'none')); await h?.ctx.close();
  console.log(`\n== ${lab}\n`+o.join('\n'));
});
console.log('\nall done '+Math.round((Date.now()-T)/1000)+'s'); await b.close();
