import styles from './story-film-hero.module.css';

/**
 * The previous film and poster contain an application invitation. Keep those
 * assets out of the public page until revised media has its own release review.
 * This text story does not open collection or announce an opening date.
 */
export function StoryFilmHero({ className }: { className?: string }) {
  return (
    <figure className={`${styles.figure} ${className ?? ''}`.trim()} aria-label="Constructa story">
      <div className={styles.closedStory}>
        <p className={styles.storyEyebrow}>Constructa</p>
        <p className={styles.storyHeadline}>Good work. Clearly priced. Better presented.</p>
        <p className={styles.storyCopy}>Bring your brief, estimate, programme and proposal together.</p>
      </div>
      <figcaption className={styles.caption}>Applications are not open yet.</figcaption>
    </figure>
  );
}
