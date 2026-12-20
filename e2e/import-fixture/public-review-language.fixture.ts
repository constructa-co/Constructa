import { test, expect } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { GUIDE_ARTICLES } from '../../src/lib/marketing-guides';
// Test assertions only: no fixture data/page, route, runner or application change.
const routes = ['/', '/landing', '/features', '/product', '/pricing', '/about', '/contact', '/apply', '/customers', '/guides', ...GUIDE_ARTICLES.map(article => `/guides/${article.slug}`)];
for (const width of [375, 1440]) test(`public preview wording ${width}`, async ({ page, context }, info) => {
    test.skip(info.project.name !== 'desktop', 'Mouse viewports and public copy only; no hosted access or forms submitted.');
    await page.setViewportSize({ width, height: 900 }); await page.emulateMedia({ reducedMotion: 'reduce' });
    const writes: string[] = []; const records = [];
    await context.route('**/*', route => {
        const request = route.request();
        if (!['GET', 'HEAD'].includes(request.method())) { writes.push(request.method()); return route.abort(); }
        if (new URL(request.url()).hostname !== '127.0.0.1') return route.abort();
        return route.continue();
    });
    for (const route of routes) {
        const response = await page.goto(route); expect(response?.status(), route).toBe(200);
        await page.locator('details').evaluateAll(nodes => nodes.forEach(node => { if (!node.closest('header,nav')) (node as HTMLDetailsElement).open = true; }));
        // Reveal the ordinary page by scrolling, without removing, hiding or restyling anything.
        await page.evaluate(async () => { for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight) { scrollTo({ top: y, behavior: 'instant' }); await new Promise<void>(resolve => requestAnimationFrame(() => resolve())); } scrollTo({ top: 0, behavior: 'instant' }); });
        const name = route === '/' ? 'home' : route.slice(1).replaceAll('/', '-');
        await page.screenshot({ path: info.outputPath(`public-language-${name}-${width}.png`), fullPage: true });
        const record = await page.evaluate(() => ({
            text: document.body.innerText,
            pageWidth: document.documentElement.scrollWidth,
            links: [...document.querySelectorAll('a')].map(node => ({ href: node.getAttribute('href'), target: node.getAttribute('target'), rel: node.getAttribute('rel'), id: node.id, label: node.textContent })),
            buttons: [...document.querySelectorAll('button')].map(node => ({ type: node.type, disabled: node.disabled, name: node.name, label: node.textContent })),
            forms: [...document.querySelectorAll('form')].map(node => ({ action: node.getAttribute('action'), method: node.method })),
            fields: [...document.querySelectorAll('input,textarea,select')].map(node => ({ tag: node.tagName, type: node.getAttribute('type'), name: node.getAttribute('name'), value: (node as HTMLInputElement).value, disabled: (node as HTMLInputElement).disabled })),
            prices: document.body.innerText.match(/£[\d,.]+/g) ?? [],
            headings: [...document.querySelectorAll('h1,h2,h3')].map(node => node.textContent),
            imageAlts: [...document.querySelectorAll('img')].map(node => node.alt),
        }));
        records.push({ route, ...record });
        writeFileSync(info.outputPath(`public-language-${width}.json`), JSON.stringify({ width, records, writes }, null, 2));
        expect.soft(record.text, route).not.toMatch(/\bphase[- ]one\b|\breview accounts?\b|synthetic journey fixture|no add-on checkout|\breview interface\b/i);
        for (const alt of record.imageAlts) expect.soft(alt, route).not.toMatch(/synthetic phase-one journey|\breview interface\b/i);
        expect(record.pageWidth, route).toBeLessThanOrEqual(width);
    }
    expect(writes).toEqual([]);
});
