import { launch, open, pool, LABS, shot } from './lib.mjs';
const b = await launch(); const T=Date.now(); const labs=(process.env.ONLY?.split(','))??LABS;
await pool(labs, 3, async (lab) => {
  const o=[]; let h; const t0=Date.now();
  try {
    h=await open(b,`/lab/${lab}`,{seen:true}); const {page}=h; await page.waitForTimeout(5000);
    const btn=(n,root=page)=>root.getByRole('button',{name:n}).filter({visible:true});
    const panel=page.getByTestId('fix-panel');
    // FIX
    await btn(/^Fix$/).first().click(); await page.waitForTimeout(700);
    if(!(await panel.count())) await btn(/See the cases|Open the case/).click();
    const n=await panel.locator('ol li button').count(); o.push(`FIX ${n} cases`);
    for(let i=0;i<n;i++){
      let title='?';
      try{
        if(!(await panel.count())) await btn(/See the cases|Open the case/).click({timeout:4000});
        const item=panel.locator('ol li button').nth(i); title=(await item.innerText()).split('\n')[0]; await item.click(); await page.waitForTimeout(300);
        const txt=await panel.innerText(); if(/NaN|undefined|Infinity/.test(txt)) o.push(`  BAD TEXT in ${title}`);
        let checked='';
        if(i===1){ // look at a part the way a student does
          await btn('Look at the machine').click(); await page.waitForTimeout(500);
          const bars=page.locator('[aria-label="Camera presets"] button').filter({hasNotText:/Taken apart|Overview/}); const c=await bars.count(); await bars.nth(c-1).click(); await page.waitForTimeout(900);
          const card=page.getByTestId('fix-part-card'); await page.screenshot({path:shot(`fix-check-${lab}`)});
          const label=await card.getByRole('button',{name:/Check it/}).innerText({timeout:4000}); await card.getByRole('button',{name:/Check it/}).click(); await page.waitForTimeout(300);
          checked=` | ${label} -> ${(await card.innerText()).replace(/\s+/g,' ').slice(0,140)}`;
          await card.getByRole('button',{name:'Back to the case'}).click(); await page.waitForTimeout(300);
        }
        const sus=panel.locator('section[aria-label=Suspects] button[aria-expanded]'); const k=await sus.count(); let wrong=0;
        for(let j=0;j<k;j++){ await panel.locator('section[aria-label=Suspects] button[aria-expanded]').nth(j).click(); await btn('Yes, fix it',panel).click(); await page.waitForTimeout(350); if(await page.getByTestId('fix-repair').count()) break; wrong++; if(i===1&&wrong===1) checked+=' | wrong: '+(await panel.locator('[role=status]').innerText()).replace(/\s+/g,' ').slice(0,260); }
        const rep=page.getByTestId('fix-repair'); await rep.waitFor({timeout:5000}); if(i===1) await page.screenshot({path:shot(`fix-mend-${lab}`)});
        const before=await rep.innerText(); if(/NaN|undefined|Infinity/.test(before)) o.push(`  BAD TEXT in repair ${title}`);
        await btn('Do it for me',rep).click(); await btn(/It runs again/,rep).click({timeout:6000}); await page.waitForTimeout(500);
        if(!(await panel.count())) await btn(/See the cases|Open the case/).click({timeout:4000});
        const done=(await panel.innerText()).replace(/\s+/g,' '); if(i===1) await page.screenshot({path:shot(`fix-done-${lab}`)});
        o.push(`  ok ${title} (${wrong} wrong first)${checked} => ${done.match(/(Found, and mended\.|You found it for .*?\.( Nobody could do it for less\.| An expert would have spent \$[\d,]+\.)?)/)?.[0]??done.slice(0,120)}`);
        await btn('All cases',panel).first().click(); await page.waitForTimeout(300);
      }catch(e){ o.push(`  FAILED ${title}: ${e.message.split('\n')[0]}`); await page.screenshot({path:shot(`fail-fix-${lab}-${i}`)}); if(await btn('All cases').count()) await btn('All cases').first().click().catch(()=>{}); await page.waitForTimeout(400); }
    }
    // PROVE
    const x=btn('Close',panel); if(await x.count()) await x.first().click(); await page.waitForTimeout(300);
    await btn(/^Prove$/).first().click(); const card=page.getByTestId('prove-card'); await card.waitFor({timeout:15000}); await page.waitForTimeout(800);
    let i=0;
    for(;i<20;i++){
      const t=(await card.innerText()).replace(/\s+/g,' '); if(/You know this machine|You called \d/.test(t)){ o.push('  summary: '+t.slice(0,140)); break; }
      if(/NaN|undefined|Infinity/.test(t)) o.push('  BAD TEXT '+t.slice(0,120));
      const r=card.locator('input[type=range]'); let kind='job';
      if(await r.count()){ kind='call'; const {min,max}=await r.evaluate(e=>({min:+e.min,max:+e.max})); const bx=await r.boundingBox(); await page.mouse.click(bx.x+bx.width*(i%2?0.75:0.3),bx.y+bx.height/2); await page.waitForTimeout(150); if(i===0) await page.screenshot({path:shot(`prove-${lab}`)}); await btn('Lock it in',card).click({timeout:4000}); }
      else { await btn('Show me',card).click(); }
      const next=btn(/^(Next|See how you did)$/,card); await next.waitFor({timeout:12000});
      const a=(await card.locator('[role=status]').innerText()).replace(/\s+/g,' '); if(/NaN|undefined|Infinity/.test(a)||a.length<20) o.push('  BAD ANSWER '+a);
      if(i===0){ await page.screenshot({path:shot(`prove-answer-${lab}`)}); }
      o.push(`  ${kind} ${i+1}: ${a.slice(0,150)}`); await next.click(); await page.waitForTimeout(500);
    }
    o.splice(o.findIndex(l=>/^  (call|job) 1/.test(l)),0,`PROVE ${i} questions`);
  } catch(e){ o.push('FAILED '+e.message.split('\n')[0]); await h?.page.screenshot({path:shot(`fail-fp-${lab}`)}).catch(()=>{}); }
  if(h) o.push('errors: '+([...new Set(h.errs)].join(' ; ')||'none')); await h?.ctx.close();
  console.log(`\n== ${lab} (${Math.round((Date.now()-t0)/1000)}s)\n`+o.join('\n'));
});
console.log('\nall done '+Math.round((Date.now()-T)/1000)+'s'); await b.close();
