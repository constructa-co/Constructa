/**
 * D155: story film media aborts in the read-only marketing audit.
 *
 * The home and landing pages render `StoryFilmHero`
 * (src/components/marketing/story-film-hero.tsx): a muted, looping
 * `<video preload="metadata">` that the page starts with `play()`. Chromium
 * fetches media with byte-range requests and routinely cancels its own
 * in-flight range request when it switches from the metadata fetch to playback
 * buffering. Playwright reports that cancellation as `requestfailed` with
 * `net::ERR_ABORTED`, even though the asset itself is healthy (D154: 200,
 * video/mp4, full bytes, Accept-Ranges: bytes).
 *
 * This module lets the audit record that one expected abort as ignored, and
 * only when the page affirmatively shows the film loaded: the `<video>` playing
 * that exact asset has metadata (readyState >= HAVE_METADATA), a finite
 * duration and no media error. Any other failure, asset, error text, resource
 * type or origin, or a film without metadata or with a media error, still
 * counts as a failure. Nothing here is ever treated as a pass on its own.
 */

/**
 * The ONE asset D154/D155 saw abort: StoryFilmHero's 720p `<source>` (the one
 * selected at the audit's 390px width; kept in sync by a unit test). The 1080p
 * source and every other media request are deliberately NOT covered: their
 * aborts still count as failures.
 */
export const STORY_FILM_ABORT_PATH = "/marketing/story-film/constructa-story-720p.mp4";

export const STORY_FILM_ABORT_ID = "story-film-ranged-media-abort";

/** HTMLMediaElement.HAVE_METADATA */
const HAVE_METADATA = 1;

/**
 * True only for a `net::ERR_ABORTED` media request for the exact 720p story
 * film asset on the audited page's own origin (no query or hash).
 */
export function isStoryFilmAbortCandidate({ url, errorText, resourceType, pageUrl }) {
  if (errorText !== "net::ERR_ABORTED") return false;
  if (resourceType !== "media") return false;
  let request;
  let page;
  try {
    request = new URL(url);
    page = new URL(pageUrl);
  } catch {
    return false;
  }
  if (request.origin !== page.origin) return false;
  if (request.search || request.hash) return false;
  return request.pathname === STORY_FILM_ABORT_PATH;
}

/**
 * Decide one candidate abort against the page's `<video>` readiness snapshot.
 * @param {{ url: string }} candidate
 * @param {Array<{ currentSrc: string, readyState: number, errorCode: number | null, duration: number | null }>} videos
 * @returns {{ ignore: true, id: string, reason: string, evidence: object } | { ignore: false, reason: string }}
 */
export function classifyStoryFilmAbort(candidate, videos) {
  const video = (videos ?? []).find((v) => v.currentSrc === candidate.url);
  if (!video) {
    return { ignore: false, reason: "no story film <video> is playing this asset" };
  }
  if (video.errorCode != null) {
    return { ignore: false, reason: `story film media error code ${video.errorCode}` };
  }
  if (!(video.readyState >= HAVE_METADATA)) {
    return { ignore: false, reason: `story film metadata not ready (readyState ${video.readyState})` };
  }
  if (!(typeof video.duration === "number" && Number.isFinite(video.duration) && video.duration > 0)) {
    return { ignore: false, reason: `story film has no finite duration (${video.duration})` };
  }
  return {
    ignore: true,
    id: STORY_FILM_ABORT_ID,
    reason:
      "Expected Chromium cancellation of a ranged media request for the story film; the film's <video> has metadata, a finite duration and no media error.",
    evidence: {
      currentSrc: video.currentSrc,
      readyState: video.readyState,
      duration: video.duration,
    },
  };
}

/**
 * Wait (bounded) for every `<video>` playing the 720p film to reach metadata or
 * a media error, then snapshot every `<video>` on the page. A timeout is not an
 * error here: the snapshot then shows the unready state and classification fails.
 */
export async function readStoryFilmReadiness(page, { timeoutMs = 15_000 } = {}) {
  await page
    .waitForFunction(
      (filmPath) => {
        const films = [...document.querySelectorAll("video")].filter(
          (v) => v.currentSrc && new URL(v.currentSrc).pathname === filmPath,
        );
        return films.length > 0 && films.every((v) => v.error || v.readyState >= 1);
      },
      STORY_FILM_ABORT_PATH,
      { timeout: timeoutMs },
    )
    .catch(() => undefined);
  return page.evaluate(() =>
    [...document.querySelectorAll("video")].map((v) => ({
      currentSrc: v.currentSrc,
      readyState: v.readyState,
      errorCode: v.error ? v.error.code : null,
      duration: Number.isFinite(v.duration) ? v.duration : null,
    })),
  );
}
