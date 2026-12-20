import { test, expect } from '@playwright/test';
import { writeFileSync } from 'node:fs';
// Test assertions only: no fixture data/page, route, runner or application change.
const routes = ['/', '/pricing', '/about', '/contact', '/customers'];
for (const width of [375, 1440]) test(`preview details naming ${width}`, async ({ page, context }, info) => {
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
        if (width === 375) await page.locator('header summary').click();
        const name = route === '/' ? 'home' : route.slice(1).replaceAll('/', '-');
        await page.screenshot({ path: info.outputPath(`preview-details-${name}-${width}.png`), fullPage: true });
        const record = await page.evaluate(() => ({
            text: document.body.innerText,
            title: document.title,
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
        writeFileSync(info.outputPath(`preview-details-${width}.json`), JSON.stringify({ width, records, writes }, null, 2));
        const nav = record.links.filter(link => link.href === '/pricing' && link.label?.trim() === 'Preview details');
        expect.soft(nav.length, route).toBeGreaterThanOrEqual(2);
        expect.soft(record.links.filter(link => link.href === '/pricing').map(link => link.label?.trim()), route).not.toContain('Preview access');
        if (route === '/pricing') {
            expect.soft(record.title).toBe('Preview details | Constructa');
            expect.soft(record.text).toContain('Preview details');
            expect(record.text).toContain('Preview access remains on hold for new accounts');
        }
        expect(record.pageWidth, route).toBeLessThanOrEqual(width);
    }
    expect(writes).toEqual([]);
});
