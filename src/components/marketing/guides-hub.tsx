import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { GUIDE_ARTICLES } from '@/lib/marketing-guides';
import ui from './phase-one.module.css';
import styles from './guides.module.css';

const GUIDE_GROUPS: readonly { id: string; title: string; slugs: readonly string[] }[] = [
  { id: 'company', title: 'Company', slugs: ['review-brief-and-price', 'company-profile'] },
  { id: 'brief-price', title: 'Brief and price', slugs: ['how-saved-job-data-connects', 'estimate-review', 'scope-brief'] },
  { id: 'programme', title: 'Programme', slugs: ['programme-and-proposal-before-sharing', 'programme-review'] },
  { id: 'proposal', title: 'Proposal', slugs: ['proposal-review'] },
];

export function GuidesHub() {
  let guideNumber = 0;
  return (
    <div className={`${ui.theme} ${ui.root}`}>
      <section className={ui.pageIntro} data-reveal>
        <p className={ui.eyebrow}>Guides and insights</p>
        <h1>Short reads for<br /><em>using the preview.</em></h1>
        <p>
          Practical checklists tied to the company, brief, price, programme and proposal journey.
          Written for people using an account already set up for this preview.
        </p>
      </section>
      <section className={ui.section} aria-labelledby="guides-list-title" data-reveal>
        <div className={ui.sectionIntro}>
          <p className={ui.eyebrow}>The review guide</p>
          <h2 id="guides-list-title">Find a guide for each step.</h2>
          <p>
            Each guide follows the connected job preparation steps: what to add, what you get back, and what to
            check before you move on or share a proposal.
          </p>
        </div>
        <div className={styles.hubIndex}>
          {GUIDE_GROUPS.map(group => (
            <section key={group.id} className={styles.journeyGroup} data-guide-group={group.id} aria-labelledby={`guide-group-${group.id}`}>
              <h3 id={`guide-group-${group.id}`} className={styles.journeyHeading}>{group.title}</h3>
              <ul className={styles.guideCards}>
                {GUIDE_ARTICLES.filter(article => group.slugs.includes(article.slug)).map(article => {
                  const number = ++guideNumber;
                  return <li key={article.slug}>
                    <Link href={`/guides/${article.slug}`} className={styles.card}>
                      <span className={styles.cardIndex} aria-hidden="true">{String(number).padStart(2, '0')}</span>
                      <div className={styles.cardBody}>
                        <h4>{article.title}</h4>
                        <p>{article.summary}</p>
                        <span className={styles.cardMeta}>
                          Review checklist · Updated <time dateTime={article.contentUpdatedIso}>{article.contentUpdatedDisplay}</time>
                        </span>
                        <span className={styles.cardCta}>
                          Read guide <ArrowRight size={16} aria-hidden="true" />
                        </span>
                      </div>
                    </Link>
                  </li>;
                })}
              </ul>
            </section>
          ))}
        </div>
      </section>
    </div>
  );
}
