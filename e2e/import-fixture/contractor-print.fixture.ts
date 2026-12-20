import { test, expect } from '@playwright/test';
import { writeFileSync } from 'node:fs';
for (const scenario of ['domestic','commercial']) for (const screen of ['estimate','programme','proposal','client']) test(`contractor print ${screen} ${scenario}`,async({page,context},info)=>{
 test.skip(info.project.name!=='desktop','Print-media snapshot, not physical printer or browser compatibility proof.');
 await page.setViewportSize({width:794,height:1123});const writes:string[]=[];
 await context.route('**/*',route=>{const r=route.request();if(!['GET','HEAD'].includes(r.method())||new URL(r.url()).hostname!=='127.0.0.1'){writes.push(r.method());return route.abort();}return route.continue();});
 const path=screen==='estimate'?`estimate-layout?scenario=${scenario}&basis=1&sellingEdit=1`:screen==='programme'?`phone-programme?scenario=${scenario}`:screen==='proposal'?`proposal-optional?scenario=${scenario}&shell=dashboard`:'print-client';
 await page.goto('/admin-e2e-import-fixture/'+path);let edited='';
 if(screen==='estimate') {await page.locator('[data-price-line="same-1"]').getByRole('button',{name:/^Change /}).click();const field=page.locator('[data-price-line="same-1"]').getByRole('textbox',{name:'Rate (£)',exact:true});await field.fill('123.4567');edited='123.4567';}
 if(screen==='proposal') {edited='Synthetic unsaved preparation wording across several lines.\nSecond line retained for print.';await page.getByRole('textbox',{name:'Opening message',exact:true}).fill(edited);}
 const fields=()=>page.locator('input,textarea,select').evaluateAll(nodes=>nodes.map(n=>({tag:n.tagName,value:(n as HTMLInputElement).value})));
 const focused=await page.evaluate(()=>document.activeElement?.id??'');const before=await fields();const clientBefore=screen==='client'?await page.locator('[data-document-reader]').evaluate(e=>e.outerHTML):null;
 await page.screenshot({path:info.outputPath(`print-${screen}-${scenario}-screen.png`),fullPage:true});
 await page.emulateMedia({media:'print',reducedMotion:'reduce'});await page.evaluate(()=>document.fonts.ready);
 for(const img of await page.locator('img:visible').all()){await expect.poll(()=>img.evaluate(n=>(n as HTMLImageElement).complete&&(n as HTMLImageElement).naturalWidth>0)).toBe(true);await img.evaluate(n=>(n as HTMLImageElement).decode());}
 // beforeprint is synchronous in a real print dialog; also exercise that path in this media render.
 await page.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));
 const capture={screen,scenario,focusedBefore:focused,focusedAfter:await page.evaluate(()=>document.activeElement?.id??''),before,after:await fields(),text:await page.locator('body').innerText(),mirrors:await page.locator('[data-contractor-print-value]').allTextContents(),pageWidth:await page.evaluate(()=>document.documentElement.scrollWidth),clientHTML:screen==='client'?await page.locator('[data-document-reader]').evaluate(e=>e.outerHTML):null};
 writeFileSync(info.outputPath(`print-${screen}-${scenario}.json`),JSON.stringify(capture,null,2));await page.screenshot({path:info.outputPath(`print-${screen}-${scenario}-print.png`),fullPage:true});
 expect(capture.focusedAfter).toBe(focused);expect(capture.after).toEqual(before);expect(writes).toEqual([]);
 if(screen==='client'){expect(capture.clientHTML).toEqual(clientBefore);expect(capture.mirrors).toEqual([]);}
 else {
  await expect(page.locator('button:visible')).toHaveCount(0);await expect(page.locator('[data-contractor-print] a[href^="/"]:visible,[data-contractor-print] a[href^="#"]:visible')).toHaveCount(0);expect(capture.pageWidth).toBeLessThanOrEqual(794);
  if(edited)expect(capture.mirrors.join('\n')).toContain(edited);
  if(screen==='estimate'){await expect(page.locator('[data-price-basis]')).toBeVisible();await expect(page.locator('#price-line-table caption')).toContainText('Totals may include changes not yet confirmed.');}
  if(screen==='programme'){await expect(page.locator('[data-planner-editing-table-scroll] [data-planner-phone-phase]')).toHaveCount(scenario==='commercial'?16:6);for(const control of await page.locator('[data-contractor-print-controls]').all())await expect(control).toBeHidden();}
  if(screen==='proposal'){await expect(page.locator('[data-proposal-draft-save-bar]')).toBeVisible();await expect(page.locator('label[for="review-photo-file"]')).toBeHidden();}
 }
 await page.emulateMedia({media:'screen'});await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));expect(await fields()).toEqual(before);expect(await page.locator('[data-contractor-print-value]').count()).toBe(0);
});

for(const scenario of ['domestic','commercial'])test(`print programme without dated summaries ${scenario}`,async({page},info)=>{
 test.skip(info.project.name!=='desktop','Synthetic current view with one zero-day review stage; no persistence proof.');await page.setViewportSize({width:794,height:1123});const writes:string[]=[];
 await page.route('**/*',route=>{const r=route.request();if(!['GET','HEAD'].includes(r.method())||new URL(r.url()).hostname!=='127.0.0.1'){writes.push(r.method());return route.abort();}return route.continue();});
 await page.goto(`/admin-e2e-import-fixture/phone-programme?scenario=${scenario}&printReview=1`);const names=page.locator('input[aria-label^="Stage "][aria-label$=" name"]');const before=await names.evaluateAll(nodes=>nodes.map(n=>(n as HTMLInputElement).value));await expect(page.locator('[data-planner-review-notice]')).toBeVisible();await expect(page.locator('[data-planner-phone-phase]')).toHaveCount(0);
 await page.emulateMedia({media:'print'});await page.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));const mirrors=await page.locator('[data-contractor-print-value]').allTextContents();await page.screenshot({path:info.outputPath(`print-programme-review-${scenario}.png`),fullPage:true});writeFileSync(info.outputPath(`print-programme-review-${scenario}.json`),JSON.stringify({before,mirrors,writes}));
 for(const name of before)expect(mirrors).toContain(name);await expect(page.locator('[data-planner-review-notice]')).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(794);expect(await names.evaluateAll(nodes=>nodes.map(n=>(n as HTMLInputElement).value))).toEqual(before);expect(writes).toEqual([]);
});
