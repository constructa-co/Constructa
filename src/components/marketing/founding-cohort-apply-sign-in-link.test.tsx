import React from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import ApplyPage from "@/app/apply/page";
import { PhaseOneFoundingCohortApply } from "./founding-cohort-apply-page";

const launch = vi.hoisted(() => ({ profile: "cohort" }));
vi.mock("@/lib/launch-profile", () => ({
  getLaunchProfile: () => launch.profile,
}));

afterEach(() => {
  launch.profile = "cohort";
});

const css = readFileSync(new URL("./founding-cohort-apply.module.css", import.meta.url), "utf8");

/** Declarations of every rule whose selector list targets `.signInNote a` (any state). */
function signInLinkRules(): { selector: string; body: string }[] {
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map(([, selector, body]) => ({ selector: selector.trim(), body }))
    .filter(({ selector }) => /\.signInNote\s+a\b/.test(selector));
}

describe("/apply sign-in link is distinguishable from its paragraph (D150 link-in-text-block)", () => {
  it("underlines the sign-in link persistently, not only on hover", () => {
    const base = signInLinkRules().find(({ selector }) => selector === ".signInNote a");
    expect(base, "base .signInNote a rule").toBeDefined();
    expect(base!.body).toMatch(/text-decoration:\s*underline/);
    expect(base!.body).not.toMatch(/text-decoration:\s*none/);
  });

  it("no .signInNote link state removes the underline", () => {
    for (const { selector, body } of signInLinkRules()) {
      expect(body, selector).not.toMatch(/text-decoration(-line)?:\s*none/);
    }
  });

  it("keeps the shared keyboard focus outline for links", () => {
    expect(css).toMatch(/\.theme :is\(a, button, input, select, textarea\):focus-visible\s*\{\s*outline: 3px solid var\(--accent\);/);
  });

  it.each([
    ["cohort", () => <PhaseOneFoundingCohortApply />, "Sign in with your existing account"],
    ["full", () => <ApplyPage />, "Sign in here"],
  ] as const)("%s /apply renders the sign-in link inside the .signInNote paragraph", (profile, view, label) => {
    launch.profile = profile;
    const html = renderToStaticMarkup(view());
    const note = html.match(/<p class="[^"]*signInNote[^"]*">([\s\S]*?)<\/p>/);
    expect(note, "signInNote paragraph").not.toBeNull();
    expect(note![1]).toContain(`<a href="/login">${label}</a>`);
  });
});
