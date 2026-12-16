import {expect,test} from "@playwright/test";
import {writeFileSync} from "node:fs";
for(const scenario of ["domestic","commercial"])for(const width of [375,1440]){
 test(`programme removal Undo ${scenario} ${width}`,async({page},info)=>{
  test.skip(info.project.name!=="desktop","Mouse/Space on explicit viewport only; successful write queue covered by component units.");
  await page.setViewportSize({width,height:900});await page.emulateMedia({reducedMotion:"reduce"});
  const blockedPosts:{path:string;action:boolean}[]=[];const unexpected:string[]=[];
  await page.route("**/*",async route=>{
   const request=route.request(),url=new URL(request.url());
   if(request.method()==="POST"){
    const known=url.hostname==="127.0.0.1"&&url.pathname==="/admin-e2e-import-fixture/programme-controls"&&!!request.headers()["next-action"];
    if(known)blockedPosts.push({path:url.pathname,action:true});else unexpected.push(`${request.method()} ${url.hostname}${url.pathname}`);
    await route.abort();return;
   }
   if(!["GET","HEAD"].includes(request.method())||url.hostname!=="127.0.0.1"){unexpected.push(`${request.method()} ${url.hostname}${url.pathname}`);await route.abort();return;}
   await route.continue();
  });
  await page.goto(`/admin-e2e-import-fixture/programme-controls?scenario=${scenario}`);
  const inputs=()=>page.locator('input').evaluateAll(nodes=>nodes.map(n=>({type:(n as HTMLInputElement).type,value:(n as HTMLInputElement).value})));
  const dependencies=()=>page.locator('select').evaluateAll(nodes=>nodes.map(n=>(n as HTMLSelectElement).value));
  const before={inputs:await inputs(),dependencies:await dependencies()};
  await page.screenshot({path:info.outputPath(`undo-${scenario}-${width}-initial.png`),fullPage:true});
  page.once('dialog',async dialog=>{expect(dialog.type()).toBe('confirm');await dialog.dismiss();});
  await page.getByRole('button',{name:'Remove stage 2: TEST DATA Stage 2',exact:true}).click();
  expect(await inputs()).toEqual(before.inputs);expect(await dependencies()).toEqual(before.dependencies);
  await expect(page.getByRole('button',{name:'Undo removal of TEST DATA Stage 2',exact:true})).toHaveCount(0);
  page.once('dialog',async dialog=>{expect(dialog.type()).toBe('confirm');expect(dialog.message()).toContain('Remove stage 2: TEST DATA Stage 2?');expect(dialog.message()).toContain('auto-saves');await dialog.accept();});
  await page.getByRole('button',{name:'Remove stage 2: TEST DATA Stage 2',exact:true}).click();
  await expect(page.getByRole('button',{name:'Remove stage 2: TEST DATA Stage 2',exact:true})).toHaveCount(0);
  await expect(page.locator('[data-programme-save-state]')).toHaveAttribute('data-programme-save-state',/error|uncertain/);
  await page.screenshot({path:info.outputPath(`undo-${scenario}-${width}-removed.png`),fullPage:true});
  writeFileSync(info.outputPath(`undo-${scenario}-${width}-removed.json`),JSON.stringify({scenario,width,before,removed:{inputs:await inputs(),dependencies:await dependencies()},blockedPosts,unexpected}));
  const undo=page.getByRole('button',{name:'Undo removal of TEST DATA Stage 2',exact:true});
  await expect(undo).toBeVisible();expect((await undo.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await undo.focus();await undo.press('Space');
  await expect(page.getByRole('button',{name:'Remove stage 2: TEST DATA Stage 2',exact:true})).toBeFocused();
  expect(await inputs()).toEqual(before.inputs);expect(await dependencies()).toEqual(before.dependencies);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  expect(blockedPosts.length).toBeGreaterThanOrEqual(1);expect(unexpected).toEqual([]);
  await page.screenshot({path:info.outputPath(`undo-${scenario}-${width}-restored.png`),fullPage:true});
  writeFileSync(info.outputPath(`undo-${scenario}-${width}-restored.json`),JSON.stringify({scenario,width,before,restored:{inputs:await inputs(),dependencies:await dependencies()},blockedPosts,unexpected}));
 });
}
