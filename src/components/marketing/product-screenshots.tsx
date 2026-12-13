/// <reference types="next/image-types/global" />
import { getImageProps } from 'next/image';
import estimateCapture from '../../../docs/evidence/marketing-styled-captures-20261211/estimate-domestic-1440.png';
import estimatePhoneCapture from '../../../docs/evidence/marketing-styled-captures-20261211/estimate-domestic-375.png';
import programmeCapture from '../../../docs/evidence/marketing-styled-captures-20261211/programme-domestic-1440.png';
import programmePhoneCapture from '../../../docs/evidence/marketing-styled-captures-20261211/programme-domestic-375.png';
import ui from './phase-one.module.css';
import shots from './product-screenshots.module.css';

export const captures = [
  {
    src: estimateCapture, phoneSrc: estimatePhoneCapture,
    desktopSize: { width: 3354, height: 1518 }, phoneSize: { width: 981, height: 1710 },
    alt: 'Constructa estimate running total with sample data. Price lines, preliminaries, overhead, risk and profit lead to a total before VAT, a separate VAT amount and a prominent total including VAT.',
    title: 'Estimate totals and VAT',
    description: 'Read price lines and allowances, then check the total before VAT, VAT and total including VAT.',
    sample: 'All figures are made up for this example. They are not market prices, typical margins or a quote.',
    viewNote: 'Full component image. The controls in this picture are not interactive.',
    capturedOn: '2026-12-11', capturedLabel: '11 December 2026',
  },
  {
    src: programmeCapture, phoneSrc: programmePhoneCapture,
    desktopSize: { width: 3642, height: 1116 }, phoneSize: { width: 1053, height: 1566 },
    alt: 'Constructa programme with six sample stages, from Prepare site through Groundworks, Build structure, Roof and windows and First fix to Finishes. Each stage shows its working-day length and dates.',
    title: 'Programme stages and dates',
    description: 'See the order of work and stage dates in a desktop planner or a compact list on a phone.',
    sample: 'Stage names, lengths and dates are made-up examples, not a standard programme or a promise of how long any job takes.',
    viewNote: 'Full component image. The controls in this picture are not interactive.',
    capturedOn: '2026-12-11', capturedLabel: '11 December 2026',
  },
] as const;

export function CapturePicture({ capture }: { capture: (typeof captures)[number] }) {
  const { alt, src, phoneSrc, desktopSize, phoneSize } = capture;
  const { props: { srcSet: phoneSrcSet } } = getImageProps({ src: phoneSrc, alt, ...phoneSize, sizes: '(max-width: 440px) 88vw, 390px' });
  const { props: desktop } = getImageProps({ src, alt, ...desktopSize, sizes: '(max-width: 1422px) 100vw, 1280px' });
  return <picture>
    <source media="(max-width: 800px)" srcSet={phoneSrcSet} sizes="(max-width: 440px) 88vw, 390px" width={phoneSize.width} height={phoneSize.height} />
    <img {...desktop} alt={alt} />
  </picture>;
}

export function ProductScreenshots() {
  return <section id="product-screenshots" aria-labelledby="product-screenshots-title" className={`${ui.section} ${shots.screenshots}`} data-reveal>
    <div className={`${ui.sectionIntro} ${shots.introTight}`}>
      <p className={ui.eyebrow}>Example screens</p>
      <h2 id="product-screenshots-title">Two example screens.<br />From the styled review interface.</h2>
      <p>A closer look at estimate totals and programme stages, shown with sample data.</p>
    </div>
    <p className={shots.qualification}>
      Captured on 11 December 2026 with sample data. Offline render: these component images do not verify live accounts, saving, email or publication. The Saved label is seeded sample state; nothing was saved. Controls may change before release.
    </p>
    <div className={shots.figures}>{captures.map(capture => <figure key={capture.title} className={shots.figure}>
      <div className={shots.frame}>
        <div className={shots.frameBar} aria-hidden="true"><i /><i /><i /><span className={shots.frameTitle}>Constructa review interface</span></div>
        <div className={shots.viewport}><CapturePicture capture={capture} /></div>
      </div>
      <figcaption>
        <div><h3>{capture.title}</h3><p className={shots.capturedLine}>Example component · <time dateTime={capture.capturedOn}>{capture.capturedLabel}</time> · Sample data · Offline render</p><p className={shots.zoomNote}>{capture.viewNote}</p></div>
        <div><p>{capture.description}</p><p>{capture.sample}</p></div>
      </figcaption>
    </figure>)}</div>
  </section>;
}
