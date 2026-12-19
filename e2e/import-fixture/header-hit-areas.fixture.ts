import { test, expect } from '@playwright/test';
import { writeFileSync } from 'node:fs';
for (const width of [375, 800, 801, 1440]) test(`header hit areas ${width}`, async ({ page, context }, info) => {
    test.skip(info.project.name !== 'desktop', 'Computed mouse viewport targets; not a touch or full keyboard journey.');
    await page.setViewportSize({ width, height: 900 }); await page.emulateMedia({ reducedMotion: 'reduce' });
    const writes: string[] = [];
    await context.route('**/*', route => {
        const req = route.request();
        if (!['GET', 'HEAD'].includes(req.method())) { writes.push(req.method()); return route.abort(); }
        if (new URL(req.url()).hostname !== '127.0.0.1') return route.abort();
        return route.continue();
    });
    const response = await page.goto('/'); expect(response?.status()).toBe(200);
    const header = page.locator('header').first();
    for (let i = 0; i < await header.locator('img').count(); i++) {
        const img = header.locator('img').nth(i); await img.scrollIntoViewIfNeeded();
        await expect.poll(() => img.evaluate(node => { const el = node as HTMLImageElement; return el.complete && el.naturalWidth > 0; })).toBe(true);
        await img.evaluate(node => (node as HTMLImageElement).decode());
    }
    const measure = () => header.evaluate(root => {
        const box = (el: Element) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; };
        const all = [...root.querySelectorAll('a,summary')];
        return { header: box(root), targets: all.filter(el => (!el.closest('details:not([open])') || el.tagName === 'SUMMARY') && el.getClientRects().length && el.getBoundingClientRect().width > 0).map(el => {
            const rect = el.getBoundingClientRect(); const texts = []; const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            while (walk.nextNode()) { const node = walk.currentNode; if (!node.textContent?.trim()) continue; const range = document.createRange(); range.selectNodeContents(node); const r = range.getBoundingClientRect(); texts.push({ text: node.textContent, x: r.x, y: r.y, width: r.width, height: r.height }); }
            const hit = (x: number, y: number) => document.elementFromPoint(x,y)?.closest('a,summary') === el;
            return { tag: el.tagName, href: el.getAttribute('href'), label: el.getAttribute('aria-label') || el.textContent, box: box(el), texts,
                edgeTopHit: hit(rect.left+rect.width/2,rect.top+1), edgeBottomHit: hit(rect.left+rect.width/2,rect.bottom-1) };
        }), allLinks: [...root.querySelectorAll('a')].map(el => ({ href: el.getAttribute('href'), text: el.textContent, label: el.getAttribute('aria-label') })),
        heading: document.querySelector('h1') ? box(document.querySelector('h1')!) : null, pageWidth: document.documentElement.scrollWidth,
        images: [...root.querySelectorAll('img')].map(img => ({ complete: img.complete, naturalWidth: img.naturalWidth })) };
    });
    const closed = await measure();
    await header.screenshot({ path: info.outputPath(`header-hit-${width}-closed.png`) });
    let open = null;
    if (width <= 800) {
        await header.locator('summary').click(); open = await measure();
        await header.screenshot({ path: info.outputPath(`header-hit-${width}-open.png`) });
        await page.keyboard.press('Escape'); await expect(header.locator('details')).not.toHaveAttribute('open');
    }
    writeFileSync(info.outputPath(`header-hit-${width}.json`), JSON.stringify({ width, closed, open, writes }, null, 2));
    for (const state of [closed, ...(open ? [open] : [])]) {
        for (const t of state.targets) {
            expect.soft(t.box.height, `${width} ${t.label} height`).toBeGreaterThanOrEqual(44);
            expect.soft(t.box.width, `${width} ${t.label} width`).toBeGreaterThanOrEqual(44);
            expect.soft(t.edgeTopHit, `${width} ${t.label} top hit`).toBe(true);
            expect.soft(t.edgeBottomHit, `${width} ${t.label} bottom hit`).toBe(true);
        }
        for (let a = 0; a < state.targets.length; a++) for (let b = a+1; b < state.targets.length; b++) {
            const x = state.targets[a].box, y = state.targets[b].box;
            const overlapX = Math.min(x.x+x.width,y.x+y.width)-Math.max(x.x,y.x);
            const overlapY = Math.min(x.y+x.height,y.y+y.height)-Math.max(x.y,y.y);
            expect.soft(overlapX > 0.5 && overlapY > 0.5, `${width} targets overlap`).toBe(false);
        }
        expect(state.pageWidth).toBeLessThanOrEqual(width);
    }
    expect(writes).toEqual([]);
});
