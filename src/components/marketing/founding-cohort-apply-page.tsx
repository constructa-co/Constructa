import Link from "next/link";
import { isPublicApplyFormCollectionReady } from "@/lib/marketing/public-form-collection";
import { FoundingCohortApplyForm } from "./founding-cohort-apply-form";
import { FoundingCohortApplyStorageNotice } from "./founding-cohort-apply-storage-notice";
import styles from "./founding-cohort-apply.module.css";

/**
 * January 2027 is the target, not a promise (no exact day): the cohort opens only after its readiness checks
 * and release approval. Shared by both /apply variants.
 */
export const FOUNDING_COHORT_TARGET_NOTE =
  "Founding cohort planned for January 2027, subject to readiness checks and release approval.";

/**
 * The opening paragraph of /apply. While the existing readiness check says applications are
 * not collected, it says so instead of inviting people to use a form that cannot send anything.
 * Once collection is ready, the wording is exactly what each variant said before.
 */
export function foundingCohortApplyLede(variant: "phase-one" | "full", collectionReady: boolean): string {
  if (variant === "full") {
    return collectionReady
      ? "New to Constructa? Share a few details below. This is not the same as signing in."
      : "New to Constructa? Applications are not being collected here yet, so the form below can't send anything for now. This is not the same as signing in.";
  }
  return collectionReady
    ? "Tell us who you are and the trade you run. This is separate from signing in with an account already set up for this preview — use this form if you want to express interest in the founding cohort."
    : "Applications for the founding cohort are not being collected here yet, so the form below can't send anything for now. This is separate from signing in with an account already set up for this preview.";
}

export function PhaseOneFoundingCohortApply() {
  const collectionReady = isPublicApplyFormCollectionReady();
  return (
    <div className={`${styles.theme} ${styles.root}`}>
      <section className={styles.pageIntro}>
        <p className={styles.eyebrow}>
          <span className={styles.dot} aria-hidden="true" />
          Founding cohort
        </p>
        <h1>
          Apply for the <em>founding cohort.</em>
        </h1>
        <p className={styles.openingNote}>{FOUNDING_COHORT_TARGET_NOTE}</p>
        <p className={styles.lede}>{foundingCohortApplyLede("phase-one", collectionReady)}</p>
        <p className={styles.signInNote}>
          Already have preview access?{" "}
          <Link href="/login">Sign in with your existing account</Link>.
        </p>
      </section>
      <section className={styles.formSection} aria-labelledby="apply-form-heading">
        <div className={styles.formPanel}>
          <h2
            id="apply-form-heading"
            style={{
              fontSize: "clamp(22px, 2vw, 28px)",
              fontWeight: 500,
              margin: "0 0 18px",
              letterSpacing: "-.03em",
            }}
          >
            Application
          </h2>
          <FoundingCohortApplyStorageNotice />
          <FoundingCohortApplyForm collectionReady={collectionReady} />
        </div>
      </section>
    </div>
  );
}
