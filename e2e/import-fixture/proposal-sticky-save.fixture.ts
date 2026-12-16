import {expect,test} from "@playwright/test";
import {writeFileSync} from "node:fs";
for(const scenario of ["domestic","commercial"])for(const width of [375,1440]){
 test(`proposal sticky Save ${scenario} ${width}`,async({page,context},info)=>{
  test.skip(info.project.name!=="desktop","Explicit viewport and Space activation only; not full touch/keyboard/auth proof.");
  await page.setViewportSize({width,height:900});await page.emulateMedia({reducedMotion:"reduce"});
  const unexpected:string[]=[];
  await context.route("**/*",async route=>{const r=route.request(),u=new URL(r.url());if(u.hostname!=="127.0.0.1"||!["GET","HEAD"].includes(r.method())){unexpected.push(`${r.method()} ${u.hostname}${u.pathname}`);await route.abort();return;}if(u.pathname.startsWith("/dashboard/")){await route.abort();return;}await route.continue();});
  await page.goto(`/admin-e2e-import-fixture/proposal-optional?scenario=${scenario}&shell=dashboard`);
  const save=page.locator('[data-save-draft]');await expect(save).toHaveCount(1);
  const money=page.locator('[data-review-totals] dd'),beforeMoney=await money.allTextContents();
  const opening=page.getByRole('textbox',{name:'Opening message',exact:true});await opening.fill('Synthetic retained sticky opening');
  const closing=page.getByRole('textbox',{name:'Closing message',exact:true});
  await closing.fill('Synthetic retained bottom edit');await closing.evaluate(el=>el.scrollIntoView({block:'center'}));await closing.focus();
  const geometry=()=>save.evaluate(el=>{const b=el as HTMLButtonElement,r=b.getBoundingClientRect();let parent=b.parentElement;while(parent&&!/(auto|scroll)/.test(getComputedStyle(parent).overflowY))parent=parent.parentElement;return {top:r.top,bottom:r.bottom,height:r.height,formId:b.form?.id??null,formAttribute:b.getAttribute('form'),scroller:parent?.tagName,scrollTop:parent?.scrollTop??null,position:parent?getComputedStyle(parent).overflowY:null};});
  const before=await geometry();
  await page.screenshot({path:info.outputPath(`sticky-save-${scenario}-${width}-bottom.png`)});
  writeFileSync(info.outputPath(`sticky-save-${scenario}-${width}-bottom.json`),JSON.stringify({scenario,width,geometry:before,money:beforeMoney,unexpected}));
  expect(before.scroller).toBe('MAIN');expect(before.scrollTop).toBeGreaterThan(1000);
  expect(before.top).toBeGreaterThanOrEqual(width<768?56:0);expect(before.bottom).toBeLessThanOrEqual(900);expect(before.height).toBeGreaterThanOrEqual(44);
  expect(before.formId).toBeTruthy();expect(before.formAttribute).toBe(before.formId);
  await save.focus();await save.press('Space');const error=page.locator('[data-review-save-error]');await expect(error).toBeVisible();await expect(error).toBeInViewport();
  const bar=page.locator('[data-proposal-draft-save-bar]');const barBox=await bar.boundingBox(),errorBox=await error.boundingBox();
  expect(barBox).toBeTruthy();expect(errorBox!.y).toBeGreaterThanOrEqual(barBox!.y+barBox!.height);
  await expect(opening).toHaveValue('Synthetic retained sticky opening');await expect(closing).toHaveValue('Synthetic retained bottom edit');
  expect(await money.allTextContents()).toEqual(beforeMoney);expect(unexpected).toEqual([]);
  await page.screenshot({path:info.outputPath(`sticky-save-${scenario}-${width}-refused.png`)});
  const validity=page.getByRole('textbox',{name:'How many days the price is valid for',exact:true});await validity.fill('0');await save.click();await expect(validity).toHaveAttribute('aria-invalid','true');await validity.evaluate(el=>el.scrollIntoView({block:'start'}));await validity.focus();
  const field=await validity.boundingBox(),currentBar=await bar.boundingBox();expect(field!.y).toBeGreaterThanOrEqual(currentBar!.y+currentBar!.height);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);await expect(save).toHaveCount(1);
  await page.screenshot({path:info.outputPath(`sticky-save-${scenario}-${width}-field.png`)});
  writeFileSync(info.outputPath(`sticky-save-${scenario}-${width}-after.json`),JSON.stringify({scenario,width,geometry:await geometry(),bar:currentBar,error:errorBox,field,unexpected,money:await money.allTextContents(),retainedOpening:await opening.inputValue(),retainedClosing:await closing.inputValue()}));
 });
}
