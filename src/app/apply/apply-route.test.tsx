import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import ApplyPage from "./page";
import { MarketingHeader } from "@/components/marketing/phase-one";

const launch = vi.hoisted(() => ({ profile: "cohort" }));
vi.mock("@/lib/launch-profile", () => ({
  getLaunchProfile: () => launch.profile,
}));

afterEach(() => {
  launch.profile = "cohort";
  vi.unstubAllEnvs();
});

describe("/apply founding cohort route", () => {
  it("renders the minimal application form with collection-off notice", () => {
    const html = renderToStaticMarkup(<ApplyPage />);
    expect(html).toContain("Apply for the");
    expect(html).toContain("Founding cohort planned for January 2027, subject to readiness checks and release approval.");
    expect(html).not.toContain("7 December");
    expect(html).toContain('id="apply-name"');
    expect(html).toContain('id="apply-email"');
    expect(html).toContain('id="apply-company"');
    expect(html).toContain('id="apply-message"');
    expect(html).toContain('id="apply-consent"');
    expect(html).not.toContain('id="apply-trade"');
    expect(html).not.toContain('id="apply-team-size"');
    expect(html).toContain("are not collected yet.");
    expect(html).not.toContain("CONSTRUCTA_PUBLIC_FORM_COLLECTION_ENABLED");
    expect(html).toContain('href="/contact"');
    expect(html).toContain('id="founding-cohort-apply-storage-notice"');
    expect(html).toContain("Submission unavailable");
    expect(html).toContain('href="/login"');
    expect(html).not.toMatch(/formspree|resend|supabase/i);
  });

  it("exposes a header Apply CTA distinct from sign-in", () => {
    const html = renderToStaticMarkup(<MarketingHeader />);
    expect(html).toContain('href="/apply"');
    expect(html).toContain("Applications not open yet");
    expect(html).toContain('href="/login"');
    expect(html).toContain("Sign in");
    const applyIndex = html.indexOf('href="/apply"');
    const signInIndex = html.indexOf('href="/login"');
    expect(applyIndex).toBeGreaterThan(-1);
    expect(signInIndex).toBeGreaterThan(-1);
    expect(applyIndex).toBeLessThan(signInIndex);
  });

  it("keeps the launch date and sign-in separation under the full profile", () => {
    launch.profile = "full";
    const html = renderToStaticMarkup(<ApplyPage />);
    expect(html).toContain("Apply to the founding cohort");
    expect(html).toContain("Founding cohort planned for January 2027, subject to readiness checks and release approval.");
    expect(html).not.toContain("7 December");
    expect(html).toContain("not the same as signing in");
    expect(html).toContain('href="/login"');
    expect(html).toContain("are not collected yet.");
    expect(html).toContain('href="/contact"');
    expect(html).toContain("Submission unavailable");
  });

  it("places the collection notice before the form fields", () => {
    const html = renderToStaticMarkup(<ApplyPage />);
    const noticeIndex = html.indexOf('id="founding-cohort-apply-storage-notice"');
    const nameIndex = html.indexOf('id="apply-name"');
    expect(noticeIndex).toBeGreaterThan(-1);
    expect(nameIndex).toBeGreaterThan(noticeIndex);
  });
});
// D149/D160: January 2027 is a target (no exact day), not a promise, and a form that cannot send anything is not offered as one.
describe("/apply wording follows the existing collection readiness (D149)", () => {
  const TARGET = "Founding cohort planned for January 2027, subject to readiness checks and release approval.";
  const collectionOn = () => {
    vi.stubEnv("CONSTRUCTA_PUBLIC_FORM_COLLECTION_ENABLED", "1");
    vi.stubEnv("CONSTRUCTA_PUBLIC_APPLY_FORM_DESTINATION", "https://apply.example.invalid/intake");
  };
  const render = (profile: "cohort" | "full") => {
    launch.profile = profile;
    return renderToStaticMarkup(<ApplyPage />).replace(/&#x27;/g, "'");
  };

  it.each(["cohort", "full"] as const)("%s: states the date as a target and never as an opening", (profile) => {
    for (const html of [render(profile), (collectionOn(), render(profile))]) {
      expect(html).toContain(TARGET);
      expect(html).not.toContain("7 December");
      expect(html).not.toMatch(/opens (in )?January/i);
    }
  });

  it("cohort, collection off: says applications are not collected here yet instead of inviting use of the form", () => {
    const html = render("cohort");
    expect(html).toContain("Applications for the founding cohort are not being collected here yet, so the form below can't send anything for now.");
    expect(html).toContain("separate from signing in with an account already set up for this preview");
    expect(html).not.toContain("use this form if you want to express interest");
    expect(html).toContain("Submission unavailable");
  });

  it("full, collection off: says applications are not collected here yet instead of asking for details", () => {
    const html = render("full");
    expect(html).toContain("New to Constructa? Applications are not being collected here yet, so the form below can't send anything for now.");
    expect(html).toContain("not the same as signing in");
    expect(html).not.toContain("Share a few details below");
    expect(html).toContain("Submission unavailable");
  });

  it("cohort, collection ready: keeps the existing invitation to use the form", () => {
    collectionOn();
    const html = render("cohort");
    expect(html).toContain("Tell us who you are and the trade you run.");
    expect(html).toContain("use this form if you want to express interest in the founding cohort.");
    expect(html).not.toContain("not being collected here yet");
    expect(html).not.toContain("Submission unavailable");
  });

  it("full, collection ready: keeps the existing invitation to share details", () => {
    collectionOn();
    const html = render("full");
    expect(html).toContain("New to Constructa? Share a few details below. This is not the same as signing in.");
    expect(html).not.toContain("not being collected here yet");
    expect(html).not.toContain("Submission unavailable");
  });
});
