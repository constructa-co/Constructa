import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
    STORY_FILM_ABORT_ID,
    STORY_FILM_ABORT_PATH,
    classifyStoryFilmAbort,
    isStoryFilmAbortCandidate,
    readStoryFilmReadiness,
} from "./story-film-media.mjs";

const root = process.cwd();
const PAGE = "https://constructa-nu.vercel.app/";
const FILM_720 = "https://constructa-nu.vercel.app/marketing/story-film/constructa-story-720p.mp4";
const FILM_1080 = "https://constructa-nu.vercel.app/marketing/story-film/constructa-story-1080p.mp4";

const abort = (overrides: Partial<{ url: string; errorText: string; resourceType: string; pageUrl: string }> = {}) => ({
    url: FILM_720,
    errorText: "net::ERR_ABORTED",
    resourceType: "media",
    pageUrl: PAGE,
    ...overrides,
});

const loadedFilm = { currentSrc: FILM_720, readyState: 4, errorCode: null, duration: 40.04 };

describe("story film path", () => {
    it("keeps the retained 720p-only audit boundary while the closed hero loads neither film", () => {
        const hero = readFileSync(path.join(root, "src/components/marketing/story-film-hero.tsx"), "utf8");
        expect(hero).not.toMatch(/<video|<source|constructa-story-poster\.webp/);
        expect(hero).toContain('Applications are not open yet.');
        expect(STORY_FILM_ABORT_PATH).toBe("/marketing/story-film/constructa-story-720p.mp4");
        expect(existsSync(path.join(root, "public", STORY_FILM_ABORT_PATH))).toBe(true);
        const src1080 = new URL(FILM_1080).pathname;
        expect(existsSync(path.join(root, 'public', src1080))).toBe(true);
        expect(src1080).not.toBe(STORY_FILM_ABORT_PATH);
    });
});

describe("isStoryFilmAbortCandidate", () => {
    it("accepts only net::ERR_ABORTED media requests for the exact 720p film asset on the audited origin", () => {
        expect(isStoryFilmAbortCandidate(abort())).toBe(true);
    });

    it.each([
        ["1080p film source", { url: FILM_1080 }],
        ["other error text", { errorText: "net::ERR_FAILED" }],
        ["connection reset", { errorText: "net::ERR_CONNECTION_RESET" }],
        ["missing error text", { errorText: "" }],
        ["non-media request", { resourceType: "fetch" }],
        ["document request", { resourceType: "document" }],
        ["poster image", { url: "https://constructa-nu.vercel.app/marketing/story-film/constructa-story-poster.webp", resourceType: "image" }],
        ["other video on the site", { url: "https://constructa-nu.vercel.app/marketing/other.mp4" }],
        ["lookalike path", { url: `${FILM_720}.bak` }],
        ["query string", { url: `${FILM_720}?v=2` }],
        ["other origin", { url: "https://cdn.example.com/marketing/story-film/constructa-story-720p.mp4" }],
        ["unparseable URL", { url: "not a url" }],
    ])("rejects %s", (_label, overrides) => {
        expect(isStoryFilmAbortCandidate(abort(overrides))).toBe(false);
    });
});

describe("classifyStoryFilmAbort", () => {
    it("ignores the abort only with affirmative readiness evidence, recorded with the decision", () => {
        const decision = classifyStoryFilmAbort({ url: FILM_720 }, [loadedFilm]);
        expect(decision).toMatchObject({
            ignore: true,
            id: STORY_FILM_ABORT_ID,
            evidence: { currentSrc: FILM_720, readyState: 4, duration: 40.04 },
        });
    });

    it("accepts metadata-only readiness (HAVE_METADATA)", () => {
        expect(classifyStoryFilmAbort({ url: FILM_720 }, [{ ...loadedFilm, readyState: 1 }]).ignore).toBe(true);
    });

    it.each([
        ["missing asset / media error", [{ ...loadedFilm, readyState: 0, errorCode: 4, duration: null }], /media error code 4/],
        ["decode media error with metadata", [{ ...loadedFilm, errorCode: 3 }], /media error code 3/],
        ["missing metadata", [{ ...loadedFilm, readyState: 0, duration: null }], /metadata not ready/],
        ["no finite duration", [{ ...loadedFilm, duration: null }], /no finite duration/],
        ["zero duration", [{ ...loadedFilm, duration: 0 }], /no finite duration/],
        ["film playing the 1080p asset instead", [{ ...loadedFilm, currentSrc: FILM_1080 }], /no story film <video>/],
        ["no video on the page", [], /no story film <video>/],
    ])("counts the abort as a failure: %s", (_label, videos, reason) => {
        const decision = classifyStoryFilmAbort({ url: FILM_720 }, videos);
        expect(decision.ignore).toBe(false);
        expect(decision.reason).toMatch(reason);
    });
});

describe("1080p abort stays a failure end to end", () => {
    it("is never a candidate, even when a loaded 1080p film is on the page", () => {
        const loaded1080 = { ...loadedFilm, currentSrc: FILM_1080 };
        expect(isStoryFilmAbortCandidate(abort({ url: FILM_1080 }))).toBe(false);
        // Even if it reached classification, the 720p-only rule gives it no 720p video to match.
        expect(classifyStoryFilmAbort({ url: FILM_720 }, [loaded1080]).ignore).toBe(false);
    });
});

describe("readStoryFilmReadiness", () => {
    it("returns the snapshot even when the bounded metadata wait times out", async () => {
        const snapshot = [{ ...loadedFilm, readyState: 0, duration: null }];
        const page = {
            waitForFunction: async () => {
                throw new Error("Timeout 15000ms exceeded");
            },
            evaluate: async () => snapshot,
        };
        await expect(readStoryFilmReadiness(page, { timeoutMs: 1 })).resolves.toBe(snapshot);
        expect(classifyStoryFilmAbort({ url: FILM_720 }, snapshot).ignore).toBe(false);
    });
});

describe("production audit wiring", () => {
    const audit = readFileSync(
        path.join(root, "e2e/readonly-marketing-audit/run-production-marketing-audit.mjs"),
        "utf8",
    );

    it("routes only story film candidates to classification and counts every rejected one", () => {
        expect(audit).toContain('from "./story-film-media.mjs"');
        expect(audit).toMatch(/if \(\s*isStoryFilmAbortCandidate\(/);
        expect(audit).toContain("requestFailures.push({ url: abort.url, error: `${abort.error} (${decision.reason})` });");
        expect(audit).toContain('requestFailures.push({ url: req.url(), error: failure?.errorText ?? "failed" });');
    });
});
