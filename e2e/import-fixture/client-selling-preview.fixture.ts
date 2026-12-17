import {test,expect} from '@playwright/test';
import {writeFileSync} from 'node:fs';
import cases from './app/estimate-layout/basis-cases.json';
for(const width of [375,1440])for(const scenario of ['domestic','commercial'] as const)test(`client selling preview ${scenario} ${width}`,async({page},info)=>{
 test.skip(info.project.name!=='desktop','Pointer viewport plus native disclosure keyboard only.');await page.setViewportSize({width,height:1000});const unexpected:string[]=[];
 await page.route('**/*',async route=>{const r=route.request();if(!['GET','HEAD'].includes(r.method())||new URL(r.url()).hostname!=='127.0.0.1'){unexpected.push(r.method());await route.abort();}else await route.continue();});
 await page.goto(`/admin-e2e-import-fixture/estimate-layout?scenario=${scenario}&basis=1`);await page.getByRole('heading',{name:'Price lines',exact:true}).scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath(`selling-${scenario}-${width}-before.png`)});
 const details=page.locator('details[data-client-selling-preview]');await expect(details).toHaveCount(1);await expect(details).not.toHaveAttribute('open');const summary=details.locator('summary');await summary.focus();await summary.press('Enter');await expect(details).toHaveAttribute('open','');
 const c=cases[scenario];for(const row of c.expected.clientRows){const item=details.locator('[data-selling-row]').filter({hasText:row.description});await expect(item).toHaveCount(1);await expect(item.locator('[data-selling-amount]')).toHaveText(row.amount_ex_vat.toLocaleString('en-GB',{style:'currency',currency:'GBP'}));}
 for(const amount of c.expected.amounts)await expect(details).toContainText(amount.toLocaleString('en-GB',{minimumFractionDigits:2,maximumFractionDigits:2}));
 await expect(details).not.toContainText('PRIVATE_RESOURCE_SENTINEL');expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);await details.screenshot({path:info.outputPath(`selling-${scenario}-${width}-open.png`)});writeFileSync(info.outputPath(`selling-${scenario}-${width}.json`),JSON.stringify({text:await details.innerText(),unexpected}));await summary.focus();await summary.press('Space');await expect(details).not.toHaveAttribute('open');expect(unexpected).toEqual([]);
});
