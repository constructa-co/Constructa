import { test, expect } from '@playwright/test';
import { writeFileSync } from 'node:fs';
// Actual local /login, blank provider environment. No credentials, filling or submission.
for (const width of [375, 1440]) test(`sign-in presentation ${width}`, async ({ page, context }, info) => {
    test.skip(info.project.name !== 'desktop', 'Mouse viewport presentation only; no live auth, touch or full keyboard journey.');
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const writes: string[] = [];
    await context.route('**/*', route => {
        const request = route.request();
        if (!['GET', 'HEAD'].includes(request.method())) { writes.push(request.method()); return route.abort(); }
        if (new URL(request.url()).hostname !== '127.0.0.1') return route.abort();
        return route.continue();
    });
    const response = await page.goto('/login'); expect(response?.status()).toBe(200);
    const images = page.locator('img');
    for (let i = 0; i < await images.count(); i++) {
        const image = images.nth(i); await image.scrollIntoViewIfNeeded();
        await expect.poll(() => image.evaluate(node => { const img = node as HTMLImageElement; return img.complete && img.naturalWidth > 0; })).toBe(true);
        await image.evaluate(node => (node as HTMLImageElement).decode());
    }
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    await page.screenshot({ path: info.outputPath(`signin-presentation-${width}.png`), fullPage: true });
    const record = await page.evaluate(() => ({
        title: document.title, text: document.body.innerText, pageWidth: document.documentElement.scrollWidth,
        journey: [...document.querySelectorAll('aside ol strong')].map(node => node.textContent),
        journeyVisible: [...document.querySelectorAll('aside ol')].some(node => getComputedStyle(node).display !== 'none'),
        links: [...document.querySelectorAll('a')].map(node => ({ href: node.getAttribute('href'), label: node.textContent })),
        fields: [...document.querySelectorAll('input')].map(node => ({ id: node.id, type: node.type, value: node.value, required: node.required, autoComplete: node.autocomplete, disabled: node.disabled, placeholder: node.getAttribute('placeholder') })),
        forms: [...document.querySelectorAll('form')].map(node => ({ action: node.getAttribute('action'), method: node.method })),
        buttons: [...document.querySelectorAll('button')].map(node => ({ type: node.type, label: node.textContent, disabled: node.disabled, controls: node.getAttribute('aria-controls') })),
        images: [...document.images].map(img => ({ src: img.currentSrc, complete: img.complete, naturalWidth: img.naturalWidth })),
    }));
    writeFileSync(info.outputPath(`signin-presentation-${width}.json`), JSON.stringify({ ...record, writes }, null, 2));
    expect.soft(record.title).toBe('Sign in | Constructa');
    expect.soft(record.journey).toEqual(['Your company', 'Your work', 'Your price', 'Your programme', 'Your proposal']);
    expect.soft(record.fields.find(field => field.id === 'password')?.placeholder).toBeNull();
    expect(record.fields.every(field => field.value === '')).toBe(true);
    expect(record.links.map(link => link.href)).not.toContain('/apply');
    expect(record.text).not.toContain('Get started');
    expect(record.pageWidth).toBeLessThanOrEqual(width); expect(writes).toEqual([]);
    expect(record.journeyVisible).toBe(width === 1440);
});
