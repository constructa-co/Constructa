import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PhaseOneHome, PhaseOneFeatures, PhaseOnePricing, MarketingFooter } from './phase-one';
import { PhaseOneAbout } from './cohort-about';
import { FullAboutPage } from './full-about';
import { PhaseOneContact } from './cohort-contact';
import { GuidesHub } from './guides-hub';
import { GuideArticleView } from './guide-article-view';
import { PhaseOneFoundingCohortApply } from './founding-cohort-apply-page';
import { GUIDE_ARTICLES } from '@/lib/marketing-guides';
import { aboutCaptures } from './about-image-provenance';
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({}) }));
afterEach(() => vi.unstubAllEnvs());
const oldCopy = /\bphase[- ]one\b|\breview accounts?\b|synthetic journey fixture|no add-on checkout|\breview interface\b/i;
function visible(html: string) { return html.replace(/<script\b[\s\S]*?<\/script>/gi, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' '); }
describe('D263 public contractor copy', () => {
    it.each([['home', PhaseOneHome], ['features', PhaseOneFeatures], ['preview', PhaseOnePricing], ['cohort About', PhaseOneAbout], ['full About', FullAboutPage], ['contact', PhaseOneContact], ['guides', GuidesHub], ['apply', PhaseOneFoundingCohortApply], ['footer', MarketingFooter]] as const)('%s uses visitor wording without changing internal identifiers', (_name, Component) => {
        vi.stubEnv('NEXT_PUBLIC_CONSTRUCTA_LAUNCH_PROFILE', 'cohort');
        expect(visible(renderToStaticMarkup(<Component />))).not.toMatch(oldCopy);
    });
    it.each(GUIDE_ARTICLES)('$slug keeps guide access and disclaimers in plain language', article => {
        expect(visible(renderToStaticMarkup(<GuideArticleView article={article} />))).not.toMatch(oldCopy);
        expect(article.preparation).toBe('AI-assisted draft guidance');
    });
    it.each(Object.values(aboutCaptures))('keeps sample-data, date and simulated-save qualifications', capture => {
        expect(capture.alt).not.toMatch(oldCopy); expect(capture.caption).not.toMatch(oldCopy);
        expect(capture.caption).toContain('15 November 2026');
        expect(capture.caption).toContain('made-up job data'); expect(capture.caption).toContain('simulated saves');
    });
    it('keeps preview restrictions and unchanged section destinations', () => {
        const html = renderToStaticMarkup(<PhaseOnePricing />);
        expect(visible(html)).toContain('No purchases here.');
        expect(html).toContain('href="/#phase-one"'); expect(html).toContain('href="/login"');
        expect(html).toContain('no subscription, free trial or payment is offered here');
        expect(html).toContain('not ready for live customer work');
    });
});
