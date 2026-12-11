/// <reference types="next/image-types/global" />
import { getImageProps } from 'next/image';
import estimateCapture from '../../../docs/evidence/marketing-product-screenshots-2026-11-15/01-estimate-price-adjustments-1440x900.jpg';
import estimatePhoneCapture from '../../../docs/evidence/marketing-product-screenshots-2026-11-15/01-estimate-price-adjustments-390x844.jpg';
import programmeCapture from '../../../docs/evidence/marketing-product-screenshots-2026-11-15/02-programme-saved-stages-1440x900.jpg';
import programmePhoneCapture from '../../../docs/evidence/marketing-product-screenshots-2026-11-15/02-programme-saved-stages-390x844.jpg';
import ui from './phase-one.module.css';
import shots from './product-screenshots.module.css';

export const captures = [
  {
    src: estimateCapture,
    phoneSrc: estimatePhoneCapture,
    desktopSize: { width: 1440, height: 2367 },
    phoneSize: { width: 1960, height: 4782 },
    alt: 'Constructa estimating screen from a sample phase-one job. It shows the Price adjustments panel with percentage fields for overhead, risk and profit, an optional discount reason, and a grey control reading No changes to save when nothing has changed.',
    title: 'Price percentages on an estimate',
    description: 'Adjust overhead, risk, profit and discount on a priced estimate. The control stays inactive while nothing has changed.',
    sample: 'All figures are sample data from a demo roof repair job. They are not prices, typical margins or a quote.',
    zoomNote: 'The full capture is shown at every screen size, without zooming or cropping.',
    capturedOn: '2026-11-15',
    capturedLabel: '15 November 2026',
  },
  {
    src: programmeCapture,
    phoneSrc: programmePhoneCapture,
    desktopSize: { width: 1440, height: 2126 },
    phoneSize: { width: 1960, height: 4248 },
    alt: 'Constructa programme screen from a sample phase-one job. It shows saved stages named Strip out and First fix, each with stage lengths and dates in the proposal preview.',
    title: 'Saved programme stages',
    description: 'Name stages in your own words, set lengths, and preview how they read on the proposal before continuing.',
    sample: 'Stage names, lengths and dates are sample entries. They are not a standard programme or a promise of how long any job takes.',
    zoomNote: 'The full capture is shown at every screen size, without zooming or cropping.',
    capturedOn: '2026-11-15',
    capturedLabel: '15 November 2026',
  },
] as const;

export function CapturePicture({ capture }: { capture: (typeof captures)[number] }) {
  const { alt, src, phoneSrc, desktopSize, phoneSize } = capture;
  const { props: { srcSet: phoneSrcSet } } = getImageProps({ src: phoneSrc, alt, ...phoneSize, sizes: '88vw' });
  const { props: desktop } = getImageProps({ src, alt, ...desktopSize, sizes: '(max-width: 1422px) 100vw, 1440px' });
  return (
    <picture>
      <source media="(max-width: 600px)" srcSet={phoneSrcSet} sizes="88vw" width={phoneSize.width} height={phoneSize.height} />
      <img {...desktop} alt={alt} />
    </picture>
  );
}

export function ProductScreenshots() {
  return (
    <section id="product-screenshots" aria-labelledby="product-screenshots-title" className={`${ui.section} ${shots.screenshots}`} data-reveal>
      <div className={`${ui.sectionIntro} ${shots.introTight}`}>
        <p className={ui.eyebrow}>Example screens</p>
        <h2 id="product-screenshots-title">Two example screens.<br />From the current review interface.</h2>
        <p>A closer look at two steps in the guide above: setting price percentages on an estimate, and saving a programme ready for proposal review.</p>
      </div>

      <p className={shots.qualification}>
        These screens show the product with sample data from a synthetic journey fixture, captured on 15 November 2026 with simulated saving. Live signup, email and production saving require separate verification. Controls may change before release.
      </p>

      <div className={shots.figures}>
        {captures.map(capture => (
          <figure key={capture.title} className={shots.figure}>
            <div className={shots.frame}>
              <div className={shots.frameBar} aria-hidden="true">
                <i /><i /><i />
                <span className={shots.frameTitle}>Constructa review interface</span>
              </div>
              <div className={shots.viewport}>
                <CapturePicture capture={capture} />
              </div>
            </div>
            <figcaption>
              <div>
                <h3>{capture.title}</h3>
                <p className={shots.capturedLine}>Example screen · <time dateTime={capture.capturedOn}>{capture.capturedLabel}</time> · Sample data · Simulated saving</p>
                <p className={shots.zoomNote}>{capture.zoomNote}</p>
              </div>
              <div>
                <p>{capture.description}</p>
                <p>{capture.sample}</p>
              </div>
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}
