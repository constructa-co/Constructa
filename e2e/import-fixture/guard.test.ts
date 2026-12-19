import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, describe, expect, it } from "vitest";
import { HARNESS_ROUTE, refusal } from "./prepare.mjs";

const root = path.resolve(__dirname, "../..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const run = promisify(execFile);

// Under the 5000ms Vitest case, so a stalled Git fails with this diagnostic rather than the runner's.
// This is a budget for the check. It is not an explanation or a fix of any past timeout.
const GIT_DEADLINE_MS = 4000;
// .gitignore is tracked, so an index Git cannot see lists nothing and fails the exact match.
const HARNESS_UNTRACKED = [".gitignore"];
// Inherited core.fsmonitor (common on macOS) can block git ls-files for minutes waiting on Watchman.
// Disable it for subprocess checks only — no repo metadata changes.
const GIT_SUBPROCESS_CONFIG = ["-c", "core.fsmonitor=false", "-c", "core.untrackedCache=false"] as const;

type ExecResult = { stdout: string };

// A089 D24: elapsed time of each bounded Git subprocess, kept apart from the case's own clock
// so a slow run shows whether the time went to Git or to the rest of the case. Observation only.
const gitTimings: Array<{ subcommand: string; deadlineMs: number; elapsedMs: number; outcome: string }> = [];
afterAll(() => {
    console.info(`[A089 D24] git subprocess timings: ${JSON.stringify(gitTimings)}`);
});

function argvForGit(binary: string, subcommand: string, args: string[]): string[] {
    return binary === "git" ? [...GIT_SUBPROCESS_CONFIG, subcommand, ...args] : [subcommand, ...args];
}

async function runGit(
    binary: string,
    subcommand: string,
    args: string[],
    options: { cwd: string; deadlineMs?: number; env?: NodeJS.ProcessEnv },
): Promise<ExecResult> {
    const deadlineMs = options.deadlineMs ?? GIT_DEADLINE_MS;
    const started = performance.now();
    const record = (outcome: string) => gitTimings.push({
        subcommand,
        deadlineMs,
        elapsedMs: Math.round((performance.now() - started) * 10) / 10,
        outcome,
    });
    try {
        const result = await (run(binary, argvForGit(binary, subcommand, args), {
            cwd: options.cwd,
            env: options.env ?? process.env,
            encoding: "utf8",
            timeout: deadlineMs,
            killSignal: "SIGKILL",
        }) as Promise<ExecResult>);
        record("ok");
        return result;
    } catch (error) {
        const { code, signal } = error as NodeJS.ErrnoException & { signal?: string };
        record(signal ? `signal:${signal}` : `code:${String(code)}`);
        throw error;
    }
}

// Asynchronous so the event loop, and with it the Vitest timer, survives a child that cannot be killed.
async function trackedAmong(cwd: string, git = "git", deadlineMs = GIT_DEADLINE_MS, env: NodeJS.ProcessEnv = process.env) {
    try {
        const { stdout } = await runGit(git, "ls-files", ["--", `src/app/${HARNESS_ROUTE}`, ".gitignore"], { cwd, deadlineMs, env });
        return stdout.split("\n").filter(Boolean);
    } catch (error) {
        const { code, signal, killed, stderr } = error as NodeJS.ErrnoException & { signal?: string; killed?: boolean; stderr?: string };
        throw new Error(`git ls-files failed within ${deadlineMs}ms: ${JSON.stringify({ code, signal, killed, stderr })}`);
    }
}

async function withScratchRepo(check: (dir: string) => Promise<void>) {
    const dir = mkdtempSync(path.join(tmpdir(), "import-fixture-guard-"));
    try {
        await runGit("git", "init", ["-q"], { cwd: dir });
        writeFileSync(path.join(dir, ".gitignore"), "x\n");
        await runGit("git", "add", [".gitignore"], { cwd: dir });
        await check(dir);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

function sources(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const full = path.join(dir, name);
        if (statSync(full).isDirectory()) return name === HARNESS_ROUTE ? [] : sources(full);
        return /\.(ts|tsx|mjs)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
    });
}

describe("website-import fixture harness", () => {
    it("is not part of the application: nothing under src/app uses test fixtures or names the harness", () => {
        for (const file of sources(path.join(root, "src/app"))) {
            const text = readFileSync(file, "utf8");
            expect(text, file).not.toContain("__fixtures__");
            expect(text, file).not.toContain(HARNESS_ROUTE);
            expect(text, file).not.toContain("CONSTRUCTA_IMPORT_FIXTURE");
        }
    });

    it("is kept out of Git where it is copied to, and is not tracked there", async () => {
        expect(read(".gitignore")).toContain(`/src/app/${HARNESS_ROUTE}/`);
        expect(await trackedAmong(root)).toEqual(HARNESS_UNTRACKED);
    });

    it("the Git check sees a tracked harness file", async () => {
        await withScratchRepo(async (dir) => {
            expect(await trackedAmong(dir)).toEqual(HARNESS_UNTRACKED);
            const file = `src/app/${HARNESS_ROUTE}/page.tsx`;
            mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
            writeFileSync(path.join(dir, file), "x\n");
            await runGit("git", "add", [file], { cwd: dir });
            expect(await trackedAmong(dir)).not.toEqual(HARNESS_UNTRACKED);
        });
    });

    it("the Git check cannot pass when Git cannot see the index", async () => {
        await withScratchRepo(async (dir) => {
            rmSync(path.join(dir, ".git/index"));
            expect(await trackedAmong(dir)).not.toEqual(HARNESS_UNTRACKED);
        });
    });

    it("the Git check fails with Git's own error outside a repository", async () => {
        const dir = mkdtempSync(path.join(tmpdir(), "import-fixture-guard-"));
        try {
            const env = { ...process.env, GIT_CEILING_DIRECTORIES: path.dirname(dir) };
            await expect(trackedAmong(dir, "git", GIT_DEADLINE_MS, env)).rejects.toThrow(/not a git repository/i);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it("the Git check fails at its deadline when the command stalls and ignores SIGTERM", async () => {
        const dir = mkdtempSync(path.join(tmpdir(), "import-fixture-guard-"));
        try {
            const stalled = path.join(dir, "stalled-git");
            writeFileSync(stalled, "#!/bin/sh\ntrap '' TERM\nexec /bin/sleep 30\n", { mode: 0o755 });
            const started = performance.now();
            await expect(trackedAmong(dir, stalled, 200)).rejects.toThrow(/"signal":"SIGKILL"/);
            expect(performance.now() - started).toBeLessThan(GIT_DEADLINE_MS);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it("distinguishes a synthetic command failure from a deadline", async () => {
        const dir = mkdtempSync(path.join(tmpdir(), "import-fixture-diagnostic-"));
        try {
            const failed = path.join(dir, "failed-git");
            writeFileSync(failed, "#!/bin/sh\nprintf 'synthetic-index-failure' >&2\nexit 23\n", { mode: 0o755 });
            await expect(trackedAmong(dir, failed)).rejects.toThrow(/"code":23.*"signal":null.*synthetic-index-failure/);
            await expect(trackedAmong(dir, path.join(dir, "missing-git"))).rejects.toThrow(/ENOENT/);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it("refuses to work unless explicitly switched on, at every entry point", () => {
        for (const file of ["programme-cost-steps/page.tsx", "boq-rate-basis/page.tsx", "phone-programme/page.tsx", "quote-check/page.tsx", "estimate-layout/page.tsx", "page.tsx", "actions.ts", "state/route.ts", "interview/page.tsx", "interview/actions.ts", "interview/state/route.ts", "case-study/page.tsx", "case-study/actions.ts", "case-study/state/route.ts", "profile/page.tsx", "profile/actions.ts", "profile/state/route.ts", "case-library/actions.ts", "case-library/[run]/page.tsx", "case-library/[run]/study/[id]/page.tsx", "case-library/[run]/study/[id]/guided/page.tsx", "case-library/[run]/review/page.tsx", "case-library/[run]/state/route.ts"]) {
            expect(read(`e2e/import-fixture/app/${file}`), file).toContain('process.env.CONSTRUCTA_IMPORT_FIXTURE !== "1"');
        }
        const actions = read("e2e/import-fixture/app/actions.ts");
        const exported = Array.from(actions.matchAll(/export async function (\w+)\([^)]*\)[^{]*\{\n\s+(\w+)\(\);/g));
        expect(exported.map((match) => match[1]).sort()).toEqual(["fixtureApply", "fixtureDraft", "fixturePreview", "fixtureState"]);
        expect(exported.every((match) => match[2] === "guard")).toBe(true);

        const interview = read("e2e/import-fixture/app/interview/actions.ts");
        const interviewExports = Array.from(interview.matchAll(/export async function (\w+)\([^)]*\)[^{]*\{\n\s+(\w+)\(\);/g));
        expect(interviewExports.map((match) => match[1]).sort()).toEqual(["fixtureAiOffered", "fixtureApprove", "fixtureBuild", "fixtureControl", "fixtureInterview", "fixtureReword", "fixtureSave"]);
        expect(interviewExports.every((match) => match[2] === "guard")).toBe(true);
        expect(Array.from(interview.matchAll(/export async function/g))).toHaveLength(7);
        const caseStudy = read("e2e/import-fixture/app/case-study/actions.ts");
        const caseStudyExports = Array.from(caseStudy.matchAll(/export async function (\w+)\([^)]*\)[^{]*\{\n\s+(\w+)\(\);/g));
        expect(caseStudyExports.map((match) => match[1]).sort()).toEqual(["fixtureCaseStudies", "fixtureCaseStudyControl", "fixtureEnhance", "fixtureSaveCaseStudies"]);
        expect(caseStudyExports.every((match) => match[2] === "guard")).toBe(true);
        expect(Array.from(caseStudy.matchAll(/export async function/g))).toHaveLength(4);
        // The case-study harness uses a canned generator and an in-memory budget, and can show the feature switched off as shipped.
        expect(caseStudy).toContain('cohortRig({ enabled: !run.startsWith("off-") })');
        expect(caseStudy).not.toMatch(/createAdminClient|@\/lib\/supabase|from ["']openai["']/);

        const profile = read("e2e/import-fixture/app/profile/actions.ts");
        const profileExports = Array.from(profile.matchAll(/export async function (\w+)\([^)]*\)[^{]*\{\n\s+(\w+)\(\);/g));
        expect(profileExports.map((match) => match[1]).sort()).toEqual(["fixtureProfile", "fixtureProfileControl", "fixtureSaveProfile"]);
        expect(profileExports.every((match) => match[2] === "guard")).toBe(true);
        expect(Array.from(profile.matchAll(/export async function/g))).toHaveLength(3);
        // The profile harness saves through the application's own payload builder, to memory only.
        expect(profile).toContain("profileUpdateFromForm(String(state.row.id), formData)");
        expect(profile).not.toMatch(/createAdminClient|@\/lib\/supabase|from ["']openai["']/);

        const library = read("e2e/import-fixture/app/case-library/actions.ts");
        const libraryExports = Array.from(library.matchAll(/export async function (\w+)\([^)]*\)[^{]*\{\n\s+(\w+)\(\);/g));
        expect(libraryExports.map((match) => match[1]).sort()).toEqual([
            "fixtureApprove", "fixtureArchiveDiscipline", "fixtureArchiveStudy", "fixtureCheck", "fixtureCreate", "fixtureLibrary", "fixtureLibraryControl", "fixturePublish",
            "fixtureReview", "fixtureSave", "fixtureSaveDiscipline", "fixtureSaveDraft", "fixtureStartFromOlder", "fixtureStudy",
        ]);
        expect(libraryExports.every((match) => match[2] === "guard")).toBe(true);
        expect(Array.from(library.matchAll(/export async function/g))).toHaveLength(14);
        // The library harness runs the real service over an in-memory library. It has no database, sign-in or privileged client, and says it is not hosted proof.
        expect(library).toContain("fakeLibrary(");
        expect(library).toContain("NOT evidence of an authenticated");
        expect(library).not.toMatch(/createAdminClient|@\/lib\/supabase|requireAuth|from ["']openai["']/);

        // AI wording is off in the harness unless a run asks for it by name; the harness cannot change the application's setting.
        expect(interview).toContain('wordingRig({ enabled: run.startsWith("ai-") })');
    });

    it("will not be installed on a deployment, or anywhere a database or provider is configured", () => {
        expect(refusal({})).toMatch(/CONSTRUCTA_IMPORT_FIXTURE/);
        expect(refusal({ CONSTRUCTA_IMPORT_FIXTURE: "1" })).toBeNull();
        for (const name of ["VERCEL", "VERCEL_ENV", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "OPENAI_API_KEY", "RESEND_API_KEY"]) {
            expect(refusal({ CONSTRUCTA_IMPORT_FIXTURE: "1", [name]: "x" }), name).toContain(name);
        }
    });

    it("the install script itself exits without copying when refused", () => {
        let status = 0;
        try {
            execFileSync("node", ["e2e/import-fixture/prepare.mjs"], { cwd: root, env: { PATH: process.env.PATH ?? "", VERCEL: "1", CONSTRUCTA_IMPORT_FIXTURE: "1" } as unknown as NodeJS.ProcessEnv, stdio: "pipe" });
        } catch (error) {
            status = (error as { status?: number }).status ?? -1;
        }
        expect(status).toBe(2);
        expect(existsSync(path.join(root, "src/app", HARNESS_ROUTE))).toBe(false);
    });
});
