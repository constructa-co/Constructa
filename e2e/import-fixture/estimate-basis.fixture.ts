import {test,expect} from '@playwright/test';
import {writeFileSync} from 'node:fs';
import cases from './app/estimate-layout/basis-cases.json';
for(const width of [375,1440])for(const scenario of ['domestic','commercial'] as const)test(`estimate basis ${scenario} ${width}`,async({page},info)=>{
 test.skip(info.project.name!=='desktop','Synthetic pointer viewport evidence only.');await page.setViewportSize({width,height:1000});const unexpected:string[]=[];
 await page.route('**/*',async route=>{const r=route.request();if(!['GET','HEAD'].includes(r.method())||new URL(r.url()).hostname!=='127.0.0.1'){unexpected.push(r.method());await route.abort();}else await route.continue();});
 await page.goto(`/admin-e2e-import-fixture/estimate-layout?scenario=${scenario}&basis=1`);const c=cases[scenario],total=page.locator('[data-price-total]');
 const money=(s:string)=>Number(s.replace(/[^0-9.-]/g,''));await expect(page.locator('[data-price-line]')).toHaveCount(c.expected.lines.length);
 for(const l of c.expected.lines)expect(money(await page.locator(`[data-price-line="${l.id}"] [data-label="Price"]`).innerText())).toBe(l.amount);
 expect(money(await total.locator('[data-contract-sum]').innerText())).toBe(c.expected.amounts[0]);expect(money(await total.locator('[data-total-inc-vat] dd').innerText())).toBe(c.expected.amounts[2]);
 const adjust=page.getByRole('button',{name:/Price adjustments/});await expect(adjust).toHaveAttribute('aria-expanded','false');await total.scrollIntoViewIfNeeded();
 await page.screenshot({path:info.outputPath(`basis-${scenario}-${width}.png`)});writeFileSync(info.outputPath(`basis-${scenario}-${width}.json`),JSON.stringify({width,scenario,total:await total.innerText(),unexpected}));
 await expect(page.locator('[data-price-basis]')).toBeVisible();await expect(page.locator('[data-price-basis]')).toContainText('Base costs before overhead, risk, profit and discount.');await expect(page.locator('[data-price-basis]')).toContainText('Prime cost and provisional sums stay at face value.');
 await expect(total.locator('[data-prelims-basis]')).toBeVisible();await expect(total.locator('[data-prelims-basis]')).toHaveText('Base allowance before overhead, risk, profit and discount.');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);expect(unexpected).toEqual([]);
});
test('basis labels with a long phone description',async({page},info)=>{
 test.skip(info.project.name!=='desktop','Synthetic phone width only.');await page.setViewportSize({width:375,height:1000});await page.route('**/*',async route=>{const r=route.request();if(!['GET','HEAD'].includes(r.method())||new URL(r.url()).hostname!=='127.0.0.1')await route.abort();else await route.continue();});await page.goto('/admin-e2e-import-fixture/estimate-layout?scenario=domestic&basis=1&long=1');await expect(page.locator('[data-price-line="same-1"]')).toContainText('long synthetic description');await expect(page.locator('[data-price-basis]')).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});
