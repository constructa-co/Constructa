import {expect,test} from "@playwright/test";
import {writeFileSync} from "node:fs";
for(const width of [375,1024,1440]) for(const scenario of ["domestic","commercial"]) {
 test(`planner names ${scenario} ${width}`,async({page},info)=>{
  test.skip(info.project.name!=="desktop","Viewport and native disclosure checks only; no full touch/keyboard journey.");
  await page.setViewportSize({width,height:900});await page.emulateMedia({reducedMotion:"reduce"});
  const writes:string[]=[];await page.route("**/*",async route=>{const r=route.request();if(!["GET","HEAD"].includes(r.method())){writes.push(r.method());await route.abort();}else if(new URL(r.url()).hostname!=="127.0.0.1")await route.abort();else await route.continue();});
  await page.goto(`/admin-e2e-import-fixture/planner-names?scenario=${scenario}`);
  const count=scenario==="commercial"?16:6;
  const names=Array.from({length:count},(_,i)=>`Shared long activity prefix - distinct stage ${i+1}`);
  await expect(page.locator('input[type="date"]')).toBeVisible();
  const options=page.locator('option').filter({hasText:"Shared"});
  await expect(options).toHaveCount(count*(count-1));
  const dates=await page.locator('time').allTextContents();
  const values=await page.locator('input').evaluateAll(nodes=>nodes.map(n=>({value:(n as HTMLInputElement).value,type:(n as HTMLInputElement).type})));
  await page.screenshot({path:info.outputPath(`planner-names-${scenario}-${width}.png`)});
  writeFileSync(info.outputPath(`planner-names-${scenario}-${width}.json`),JSON.stringify({width,scenario,dates,values,options:await options.allTextContents()}));
  for(const option of await options.all()){const value=Number(await option.getAttribute('value'));await expect(option).toHaveText(`${value+1}. ${names[value]}`);}
  const details=page.locator('[data-planner-full-names]');await expect(details).toHaveCount(1);
  await expect(details).not.toHaveAttribute('open');
  if(width>=1024){const summary=details.locator('summary');await expect(summary).toBeVisible();expect((await summary.boundingBox())!.height).toBeGreaterThanOrEqual(44);await summary.focus();await summary.press('Space');await expect(details).toHaveAttribute('open','');await expect(details.locator('li')).toHaveText(names);await details.screenshot({path:info.outputPath(`planner-names-open-${scenario}-${width}.png`)});expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);await summary.press('Space');await expect(details).not.toHaveAttribute('open');}else await expect(details).not.toBeVisible();
  expect(await page.locator('time').allTextContents()).toEqual(dates);expect(await page.locator('input').evaluateAll(nodes=>nodes.map(n=>({value:(n as HTMLInputElement).value,type:(n as HTMLInputElement).type})))).toEqual(values);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);expect(writes).toEqual([]);
 });
}

for (const width of [375,1440]) for (const scenario of ["domestic","commercial"]) {
 test(`closed stage identification ${scenario} ${width}`,async({page},info)=>{
  test.skip(info.project.name!=="desktop","Synthetic viewport/focus checks; not a complete touch or persistence journey.");
  await page.setViewportSize({width,height:900}); await page.emulateMedia({reducedMotion:"reduce"});
  const unexpected:string[]=[];
  await page.route("**/*",async route=>{const r=route.request();if(!["GET","HEAD"].includes(r.method())){unexpected.push(r.method());await route.abort();}else if(new URL(r.url()).hostname!=="127.0.0.1"){unexpected.push(r.url());await route.abort();}else await route.continue();});
  await page.goto(`/admin-e2e-import-fixture/planner-names?scenario=${scenario}`);
  const count=scenario==="commercial"?16:6;
  const names=Array.from({length:count},(_,i)=>`Shared long activity prefix - distinct stage ${i+1}`);
  const inputs=page.getByRole('textbox',{name:/^Stage \d+ name$/}); await expect(inputs).toHaveCount(count);
  const snapshot=async()=>({values:await page.locator('input').evaluateAll(ns=>ns.map(n=>({type:(n as HTMLInputElement).type,value:(n as HTMLInputElement).value}))),dates:await page.locator('time').allTextContents(),dependencies:await page.locator('select').evaluateAll(ns=>ns.map(n=>(n as HTMLSelectElement).value))});
  const before=await snapshot();await inputs.first().scrollIntoViewIfNeeded();
  await page.screenshot({path:info.outputPath(`closed-stage-${scenario}-${width}.png`)});
  writeFileSync(info.outputPath(`closed-stage-${scenario}-${width}.json`),JSON.stringify({width,scenario,before,unexpected}));
  const previews=page.locator('[data-planner-closed-name]');
  if(width>=1024){
   await expect(previews).toHaveCount(count);await expect(previews).toHaveText(names);
   const metrics=await previews.evaluateAll(ns=>ns.map(n=>{const range=document.createRange();range.selectNodeContents(n);const r=n.getBoundingClientRect(),t=range.getBoundingClientRect();return {name:n.textContent,box:{x:r.x,y:r.y,right:r.right,bottom:r.bottom,height:r.height},text:{x:t.x,y:t.y,right:t.right,bottom:t.bottom},rowHeight:n.closest('[data-planner-name-slot]')?.parentElement?.parentElement?.parentElement?.getBoundingClientRect().height,font:{family:getComputedStyle(n).fontFamily,size:getComputedStyle(n).fontSize,weight:getComputedStyle(n).fontWeight,lineHeight:getComputedStyle(n).lineHeight}};}));
   writeFileSync(info.outputPath(`closed-stage-${scenario}-${width}-metrics.json`),JSON.stringify(metrics));
   const barHeights=await page.locator('[data-planner-duration]').evaluateAll(ns=>ns.map(n=>n.parentElement!.getBoundingClientRect().height));expect(barHeights).toEqual(Array(count).fill(30));
   for(const m of metrics){expect(m.text.x).toBeGreaterThanOrEqual(m.box.x-1);expect(m.text.right).toBeLessThanOrEqual(m.box.right+1);expect(m.text.y).toBeGreaterThanOrEqual(m.box.y-1);expect(m.text.bottom).toBeLessThanOrEqual(m.box.bottom+1);expect(m.rowHeight).toBe(88);}
   await inputs.first().focus();await expect(previews.first()).not.toBeVisible();await expect(inputs.first()).toHaveValue(names[0]);await inputs.first().press('Tab');await expect(previews.first()).toBeVisible();
  }else{const cards=page.locator('[data-planner-phone-phase]');await expect(cards).toHaveCount(count);for(let i=0;i<count;i++){await expect(cards.nth(i)).toBeVisible();await expect(cards.nth(i)).toContainText(names[i]);await expect(cards.nth(i).locator('[data-planner-phone-phase-dates]')).toBeVisible();}for(const preview of await previews.all())await expect(preview).not.toBeVisible();}
  expect(await snapshot()).toEqual(before);expect(unexpected).toEqual([]);expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
 });
}

for(const forced of [false,true]) test(`three-line commercial stage names ${forced?"forced colours":"normal colours"}`,async({page},info)=>{
 test.skip(info.project.name!=="desktop","Desktop name fit only.");await page.setViewportSize({width:1440,height:900});await page.emulateMedia({reducedMotion:"reduce",forcedColors:forced?"active":"none"});
 const writes:string[]=[];await page.route("**/*",async route=>{const r=route.request();if(!["GET","HEAD"].includes(r.method())||new URL(r.url()).hostname!=="127.0.0.1"){writes.push(r.method());await route.abort();}else await route.continue();});
 await page.goto('/admin-e2e-import-fixture/planner-names?scenario=commercial');const names=page.locator('[data-planner-closed-name]');await expect(names).toHaveCount(16);
 const metrics=await names.evaluateAll(ns=>ns.map(n=>{const slot=n.closest('[data-planner-name-slot]')!,row=slot.parentElement!.parentElement!.parentElement!,input=slot.querySelector('input')!,range=document.createRange();range.selectNodeContents(n);const r=n.getBoundingClientRect(),t=range.getBoundingClientRect(),outer=row.getBoundingClientRect(),times=[...row.querySelectorAll('time')].map(x=>x.getBoundingClientRect());return{name:n.textContent,box:{top:r.top,bottom:r.bottom},text:{top:t.top,bottom:t.bottom},row:{top:outer.top,bottom:outer.bottom,height:outer.height},dates:times.map(x=>({top:x.top,bottom:x.bottom})),inputHeight:input.getBoundingClientRect().height,inputColor:getComputedStyle(input).color};}));
 await page.screenshot({path:info.outputPath(`three-line-${forced}.png`)});writeFileSync(info.outputPath(`three-line-${forced}.json`),JSON.stringify({metrics,writes}));
 for(const m of metrics){expect(m.text.top).toBeGreaterThanOrEqual(m.box.top-1);expect(m.text.bottom).toBeLessThanOrEqual(m.box.bottom+1);expect(m.row.height).toBe(88);expect(m.inputHeight).toBe(44);for(const d of m.dates){expect(d.top).toBeGreaterThanOrEqual(m.row.top);expect(d.bottom).toBeLessThanOrEqual(m.row.bottom);}}
 if(forced)for(const m of metrics)expect(m.inputColor).toBe('rgba(0, 0, 0, 0)');expect(writes).toEqual([]);
});
