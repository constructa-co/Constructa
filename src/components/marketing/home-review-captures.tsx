import { captures, CapturePicture } from './product-screenshots';
import ui from './phase-one.module.css';
import shots from './product-screenshots.module.css';

export function HomeReviewCaptures() {
  return (
    <section id="review-captures" aria-labelledby="review-captures-title" className={`${ui.section} ${shots.screenshots}`}>
      <div className={ui.sectionIntro}>
        <p className={ui.eyebrow}>Example components</p>
        <h2 id="review-captures-title">The interface behind the journey.</h2>
        <p>
          Two examples from the preview interface: estimate totals and programme stages, shown with sample data.
        </p>
      </div>

      <p className={shots.qualification}>
        Captured on 11 December 2026 with sample data. Offline render: these component images do not verify live accounts,
        saving, email or publication. The Saved label is seeded sample state; nothing was saved. Controls may change before release.
      </p>

      <div className={shots.figures}>
        {captures.map(capture => (
          <figure key={capture.title} className={shots.figure}>
            <CapturePicture capture={capture} />
            <figcaption>
              <div>
                <h3>{capture.title}</h3>
                <p className={shots.capturedLine}>
                  Example component · <time dateTime={capture.capturedOn}>{capture.capturedLabel}</time> ·
                  Sample data · Offline render
                </p>
              </div>
              <div>
                <p>{capture.viewNote}</p>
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
