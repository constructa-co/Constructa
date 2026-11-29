import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PLATFORM_TERMS_CURRENT_REVISION, PLATFORM_TERMS_DOCUMENT_ID, PLATFORM_TERMS_RECOGNIZED_REVISIONS } from "./platform-terms";

/**
 * A023 offline source check (static text of the unapplied migration; NOT Postgres, NOT a QA database).
 * Pins what a sign-up records and the shape any approved new wording must change.
 * Written 8 Nov 2026 (2060916e, never run there); first executed in D131 on 29 Nov 2026.
 * The per-version draft's own text (ordering, one transaction, no grant change) is pinned in
 * platform-terms-gate.test.ts; this file pins the table as the migrations define it in order.
 */
const MIGRATIONS = join(process.cwd(), "supabase/migrations");
const BASE = "20261024122500_platform_terms_acceptance.sql";
const PER_VERSION = "20261114032000_platform_terms_per_version_acceptance.sql";
const withoutComments = (sql: string) => sql.split("\n").filter(line => !line.trimStart().startsWith("--")).join("\n");
const SQL = readFileSync(join(MIGRATIONS, BASE), "utf8");
const code = withoutComments(SQL);
const perVersion = withoutComments(readFileSync(join(MIGRATIONS, PER_VERSION), "utf8"));

describe("A023 platform terms acceptance: source shape of what is recorded", () => {
    it("the migration's revision CHECK lists exactly the application's recognised revisions", () => {
        const match = /accepted_revision IN \(([^)]*)\)/.exec(code);
        expect(match).not.toBeNull();
        const listed = [...match![1].matchAll(/'([^']+)'/g)].map(item => item[1]);
        expect(listed).toEqual([...PLATFORM_TERMS_RECOGNIZED_REVISIONS]);
        expect(listed).toContain(PLATFORM_TERMS_CURRENT_REVISION);
    });

    it("the migration's document CHECK matches the application's document id", () => {
        expect(code).toContain(`terms_document = '${PLATFORM_TERMS_DOCUMENT_ID}'`);
    });

    it("stores only user, document, revision and a database-stamped time: no wording, hash, address, agent, locale or source", () => {
        const table = /CREATE TABLE public\.platform_terms_acceptances \(([\s\S]*?)\n\);/.exec(code)![1];
        const columns = table.split("\n").map(line => line.trim()).filter(line => /^[a-z_]+ (uuid|text|timestamptz)/.test(line)).map(line => line.split(" ")[0]);
        expect(columns).toEqual(["id", "user_id", "terms_document", "accepted_revision", "accepted_at"]);
        expect(code).toMatch(/accepted_at timestamptz NOT NULL DEFAULT now\(\)/);
    });

    it("clients may insert only the three named columns and may never update or delete (so a record is immutable from the app)", () => {
        expect(code).toContain("GRANT INSERT (user_id, terms_document, accepted_revision)");
        expect(code).not.toMatch(/GRANT\s+(UPDATE|DELETE)/i);
        expect(code).not.toMatch(/service_role/);
    });

    it("only the base migration and the per-version draft define this table, so any later change to it must update this file", () => {
        const touching = readdirSync(MIGRATIONS).filter(name => name.endsWith(".sql"))
            .filter(name => withoutComments(readFileSync(join(MIGRATIONS, name), "utf8")).includes("platform_terms_acceptances"))
            .sort();
        expect(touching).toEqual([BASE, PER_VERSION]);
    });

    it("the 8 Nov one-row-per-(user, document) gap is closed in source by the per-version draft, which is held and not applied", () => {
        // The base keeps its original key and is deliberately not edited.
        expect(code).toMatch(/platform_terms_acceptances_one_current_record UNIQUE \(user_id, terms_document\)/);
        // Read in order, the draft swaps it for one row per user per revision, so a later revision adds a row.
        expect(perVersion).toMatch(/platform_terms_acceptances_one_record_per_revision\s+UNIQUE \(user_id, terms_document, accepted_revision\)/);
        expect(perVersion).toContain("DROP CONSTRAINT platform_terms_acceptances_one_current_record");
        // It does not add a revision: a new one still needs its own later migration with the extended allow-list.
        expect(perVersion).not.toMatch(/accepted_revision IN/);
        expect(PLATFORM_TERMS_RECOGNIZED_REVISIONS).toHaveLength(1);
    });
});
