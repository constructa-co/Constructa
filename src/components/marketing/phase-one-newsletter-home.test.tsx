import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PhaseOneHome } from "./phase-one";

afterEach(() => vi.unstubAllEnvs());

describe("PhaseOneHome newsletter gate on the cohort home", () => {
    it("embeds the enabled ConvertKit signup section in the real home composition", () => {
        vi.stubEnv("CONSTRUCTA_NEWSLETTER_SIGNUP_ENABLED", "1");
        vi.stubEnv("CONSTRUCTA_REVIEW_ONLY", "0");
        vi.stubEnv("VERCEL_ENV", "production");
        const html = renderToStaticMarkup(<PhaseOneHome />);
        expect(html).toContain("data-newsletter-signup-form");
        expect(html).toContain("app.convertkit.com/forms/7919715/subscriptions");
        expect(html).toContain("Subscribe to updates");
        expect(html).toMatch(/type="submit"/);
        expect(html).toMatch(/class="[^"]*submit[^"]*"/);
    });

    it("renders no signup form on preview deployments when the feature flag is enabled", () => {
        vi.stubEnv("CONSTRUCTA_NEWSLETTER_SIGNUP_ENABLED", "1");
        vi.stubEnv("CONSTRUCTA_REVIEW_ONLY", "0");
        vi.stubEnv("VERCEL_ENV", "preview");
        const html = renderToStaticMarkup(<PhaseOneHome />);
        expect(html).not.toContain("data-newsletter-signup-form");
        expect(html).not.toContain("convertkit.com");
        expect(html).not.toMatch(/<form\b/);
    });
});