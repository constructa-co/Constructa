import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import PublicChrome from '@/components/public-chrome';
import { MarketingFooter } from '@/components/marketing/phase-one';
import { GuideArticleView } from '@/components/marketing/guide-article-view';
import {
  GUIDE_ARTICLE_ATTRIBUTION,
  GUIDE_ARTICLES,
  getAllGuideSlugs,
  getGuideArticle,
} from '@/lib/marketing-guides';
import GuidesPage from './page';
import GuideArticlePage, { generateStaticParams } from './[slug]/page';

const EXPECTED_GUIDE_SLUG_ORDER = [
  'how-saved-job-data-connects',
  'review-brief-and-price',
  'programme-and-proposal-before-sharing',
  'estimate-review',
  'programme-review',
  'company-profile',
  'scope-brief',
  'proposal-review',
] as const;

const route = vi.hoisted(() => ({ pathname: '/guides' }));
const notFoundMock = vi.hoisted(() => vi.fn(() => {
  throw new Error('NOT_FOUND');
}));

vi.mock('next/navigation', () => ({
  usePathname: () => route.pathname,
  useRouter: () => ({}),
  notFound: () => notFoundMock(),
}));

function hubMarkup() {
  route.pathname = '/guides';
  return renderToStaticMarkup(
    <PublicChrome>
      <GuidesPage />
    </PublicChrome>,
  );
}

describe('guides hub and articles', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_CONSTRUCTA_LAUNCH_PROFILE', 'cohort');
    notFoundMock.mockClear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('exposes one main landmark and links hub cards to real articles', () => {
    const markup = hubMarkup();
    expect((markup.match(/<main\b/g) ?? []).length).toBe(1);
    expect(markup).not.toMatch(/<main[\s\S]*<main/);
    expect(markup).toContain('href="/guides/review-brief-and-price"');
    expect(markup).toContain('href="/guides/programme-and-proposal-before-sharing"');
    expect(markup).toContain('account already set up for this preview');
    expect(markup).not.toContain('<form');
    expect(markup).not.toMatch(/Plausible|Formspree|Google Analytics|<iframe/i);
  });

  it('groups all eight guides once by starting journey step without changing articles', () => {
    const markup = hubMarkup();
    const expected = [
      ['company', ['review-brief-and-price', 'company-profile']],
      ['brief-price', ['how-saved-job-data-connects', 'estimate-review', 'scope-brief']],
      ['programme', ['programme-and-proposal-before-sharing', 'programme-review']],
      ['proposal', ['proposal-review']],
    ];
    const groups = [...markup.matchAll(/<section[^>]*data-guide-group="([^"]+)"[^>]*>([\s\S]*?)<\/section>/g)];
    expect(groups.map(group => group[1])).toEqual(expected.map(group => group[0]));
    for (const [index, group] of groups.entries()) {
      expect([...group[2].matchAll(/href="\/guides\/([^"]+)"/g)].map(link => link[1])).toEqual(expected[index][1]);
    }
    for (const article of GUIDE_ARTICLES) expect(markup.split(`href="/guides/${article.slug}"`).length - 1).toBe(1);
    expect([...markup.matchAll(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/g)].filter(heading => /Short reads/i.test(heading[1]))).toHaveLength(1);
  });

  it('presents the hub as an editorial index with numbered entries and updated dates', () => {
    const markup = hubMarkup();
    expect(markup).toContain('The review guide');
    expect(markup.match(/aria-hidden="true">0[1-9]</g)).toHaveLength(8);
    expect(markup.match(/Review checklist · Updated/g)).toHaveLength(8);
    for (const article of GUIDE_ARTICLES) {
      expect(markup).toMatch(
        new RegExp(`<time dateTime="${article.contentUpdatedIso}">${article.contentUpdatedDisplay}</time>`, 'i'),
      );
    }
    const headings = [...markup.matchAll(/<h([1-6])\b/g)].map(match => Number(match[1]));
    expect(headings).toEqual([1,2,3,4,4,3,4,4,4,3,4,4,3,4]);
  });

  it('renders each article with navigation, qualifications and preview-access handoff', async () => {
    for (const slug of getAllGuideSlugs()) {
      route.pathname = `/guides/${slug}`;
      const markup = renderToStaticMarkup(
        <PublicChrome>
          {await GuideArticlePage({ params: Promise.resolve({ slug }) })}
        </PublicChrome>,
      );
      expect((markup.match(/<main\b/g) ?? []).length).toBe(1);
      expect(markup).toContain('href="/guides"');
      expect(markup).toContain('Back to guides');
      expect(markup).toContain('href="/features#product-review-guide"');
      expect(markup).toContain('Product review guide');
      expect(markup).toContain('href="/pricing"');
      expect(markup).toContain('How preview access works');
      expect(markup).toContain('held back from this preview');
      expect(markup).not.toContain('<form');
      if (slug === 'programme-and-proposal-before-sharing') {
        expect(markup).toContain('Downloading it sends nothing');
        expect(markup).toContain('non-binding intention to proceed');
      }
      if (slug === 'review-brief-and-price') {
        expect(markup).toContain('One-price items, quantities and rates');
      }
    }
  });

  it('calls notFound for an unknown slug', async () => {
    await expect(
      GuideArticlePage({ params: Promise.resolve({ slug: 'not-a-real-guide' }) }),
    ).rejects.toThrow('NOT_FOUND');
    expect(notFoundMock).toHaveBeenCalledTimes(1);
  });

  it('generateStaticParams lists every authored slug once', () => {
    expect(GUIDE_ARTICLES.map(article => article.slug)).toEqual([...EXPECTED_GUIDE_SLUG_ORDER]);
    expect(getAllGuideSlugs()).toEqual([...EXPECTED_GUIDE_SLUG_ORDER]);
    expect(generateStaticParams()).toEqual(EXPECTED_GUIDE_SLUG_ORDER.map(slug => ({ slug })));
  });

  it('binds step section aria-labelledby to one whitespace-free heading id and names recovery in the held note', () => {
    for (const slug of getAllGuideSlugs()) {
      const article = getGuideArticle(slug);
      expect(article).toBeTruthy();
      const markup = renderToStaticMarkup(<GuideArticleView article={article!} />);
      expect(markup).toContain('complete photo, consent and recovery journeys');
      const labelledSections = [...markup.matchAll(/<section[^>]*\saria-labelledby="([^"]+)"/g)];
      expect(labelledSections.length).toBeGreaterThan(0);
      for (const [, labelId] of labelledSections) {
        expect(labelId).not.toMatch(/\s/);
        const escaped = labelId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const idMatches = markup.match(new RegExp(`\\bid="${escaped}"`, 'g'));
        expect(idMatches?.length).toBe(1);
      }
    }
  });

  it('records transparent attribution and content updated metadata on every article', () => {
    expect(getAllGuideSlugs()).toHaveLength(8);
    expect(getGuideArticle('how-saved-job-data-connects')).toMatchObject({
      contentUpdatedIso: '2026-11-24',
      contentUpdatedDisplay: '24 November 2026',
    });
    expect(getGuideArticle('scope-brief')).toMatchObject({
      contentUpdatedIso: '2026-11-23',
      contentUpdatedDisplay: '23 November 2026',
    });
    for (const slug of getAllGuideSlugs()) {
      const article = getGuideArticle(slug);
      expect(article).toMatchObject({
        author: GUIDE_ARTICLE_ATTRIBUTION.author,
        preparation: GUIDE_ARTICLE_ATTRIBUTION.preparation,
      });
      const markup = renderToStaticMarkup(<GuideArticleView article={article!} />);
      expect(markup).toContain('Constructa');
      expect(markup).toContain('AI-assisted draft guidance');
      expect(markup).toContain('Not human-expert reviewed');
      expect(markup).toContain('Content updated date:');
      expect(markup).toMatch(new RegExp(`<time datetime="${article!.contentUpdatedIso}">${article!.contentUpdatedDisplay}</time>`, 'i'));
      expect(markup).not.toMatch(/reviewed by|expert approval|Rob approved/i);
    }
  });

  it('adds a discoverable Guides link in the phase-one footer only', () => {
    const footerHtml = renderToStaticMarkup(<MarketingFooter />);
    expect(footerHtml).toContain('href="/guides">Guides</a>');
    expect(footerHtml).toContain('href="/features">The product</a>');
    expect(footerHtml).toContain('href="/contact">Get in touch</a>');
  });
});
