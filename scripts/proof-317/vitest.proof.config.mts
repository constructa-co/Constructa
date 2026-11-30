// D147 #317 proof only: runs app-invariance.proof.ts against rows exported by proof.sh.
// Separate from vitest.config.mts, so the unit suite never picks this file up.
import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
    test: {
        include: ["scripts/proof-317/app-invariance.proof.ts"],
        environment: "node",
        globals: false,
    },
    resolve: {
        alias: { "@": path.resolve(import.meta.dirname, "../../src") },
    },
});
