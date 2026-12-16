import {expect,test} from "@playwright/test";
import {writeFileSync} from "node:fs";
for(const width of [375,1440])for(const scenario of ["domestic","commercial"])for(const kind of ["gap","sign"] as const){
 test(`rounding guidance ${scenario} ${kind} ${width}`,async({page},info)=>{
  test.skip(info.project.name!=="desktop","Synthetic viewport/message checks, not hosted publication or full keyboard/touch.");
  await page.setViewportSize({width,height:900});const unexpected:string[]=[];
  await page.route("**/*",async route=>{const r=route.request();if(!["GET","HEAD"].includes(r.method())||new URL(r.url()).hostname!=="127.0.0.1"){unexpected.push(r.method());await route.abort();}else await route.continue();});
  await page.goto(`/admin-e2e-import-fixture/proposal-optional?scenario=${scenario}&rounding=${kind}`);
  await page.getByRole('button',{name:'2. Review document',exact:true}).click();
  const note=page.locator('#presend-pdf-note');await note.scrollIntoViewIfNeeded();
  await page.screenshot({path:info.outputPath(`rounding-guidance-${scenario}-${kind}-${width}.png`)});
  writeFileSync(info.outputPath(`rounding-guidance-${scenario}-${kind}-${width}.json`),JSON.stringify({scenario,kind,width,message:await note.innerText(),unexpected}));
  await expect(note).toContainText(kind==="gap"?"Rounding gap exceeds tolerance.":"Rounding would reverse a priced item's sign.");
  await expect(note).toContainText("Review the estimate before sending.");expect(unexpected).toEqual([]);expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
 });
}
