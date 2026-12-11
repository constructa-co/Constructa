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
