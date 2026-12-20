import { test, expect } from '@playwright/test';
import { writeFileSync } from 'node:fs';
const expected=[
 {title:'Company',slugs:['review-brief-and-price','company-profile']},
 {title:'Brief and price',slugs:['how-saved-job-data-connects','estimate-review','scope-brief']},
 {title:'Programme',slugs:['programme-and-proposal-before-sharing','programme-review']},
 {title:'Proposal',slugs:['proposal-review']},
];
for(const width of [375,1440])test(`guides journey groups ${width}`,async({page,context},info)=>{
 test.skip(info.project.name!=='desktop','Mouse viewport content/layout check, not touch or full keyboard proof.');await page.setViewportSize({width,height:1000});await page.emulateMedia({reducedMotion:'reduce'});const writes:string[]=[];
 await context.route('**/*',route=>{const r=route.request();if(!['GET','HEAD'].includes(r.method())||new URL(r.url()).hostname!=='127.0.0.1'){writes.push(r.method());return route.abort();}return route.continue();});await page.goto('/guides');await page.evaluate(()=>document.fonts.ready);
 for(const img of await page.locator('img').all()){await expect.poll(()=>img.evaluate(n=>(n as HTMLImageElement).complete&&(n as HTMLImageElement).naturalWidth>0)).toBe(true);await img.evaluate(n=>(n as HTMLImageElement).decode());}
 for(const reveal of await page.locator('[data-reveal]').all()){await reveal.scrollIntoViewIfNeeded();await expect.poll(()=>reveal.evaluate(n=>getComputedStyle(n).opacity)).toBe('1');}
 await page.evaluate(()=>window.scrollTo(0,0));
 const list=page.locator('[aria-labelledby="guides-list-title"]');const rows=await list.locator('a[href^="/guides/"]').evaluateAll(nodes=>nodes.map(n=>({href:n.getAttribute('href'),title:n.querySelector('h3,h4')?.textContent,summary:n.querySelector('p')?.textContent,meta:n.querySelector('time')?.getAttribute('datetime'),index:n.querySelector('[aria-hidden="true"]')?.textContent})));
 const groups=await page.locator('[data-guide-group]').evaluateAll(nodes=>nodes.map(n=>({title:n.querySelector('h3')?.textContent,slugs:[...n.querySelectorAll('a[href^="/guides/"]')].map(a=>a.getAttribute('href')!.slice('/guides/'.length))})));
 const shortReads=await page.getByRole('heading',{name:/Short reads/i}).count();const metrics={width,rows,groups,shortReads,pageWidth:await page.evaluate(()=>document.documentElement.scrollWidth),writes};writeFileSync(info.outputPath(`guides-${width}.json`),JSON.stringify(metrics,null,2));await page.screenshot({path:info.outputPath(`guides-${width}.png`),fullPage:true});
 expect(rows).toHaveLength(8);expect(new Set(rows.map(r=>r.href)).size).toBe(8);expect.soft(groups).toEqual(expected);expect.soft(shortReads).toBe(1);expect(metrics.pageWidth).toBeLessThanOrEqual(width);expect(writes).toEqual([]);
});
