'use client';

import { useState } from 'react';
import { tryCreateBrowserClient } from '@/lib/supabase/lazy-browser-client';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { getLaunchLandingPath } from '@/lib/launch-profile';
import { ArrowRight, Eye, EyeOff } from 'lucide-react';
import { FirstSessionFrame, FirstSessionPanel } from '@/components/first-session-frame';
import AccountConfirmation from '@/components/account-confirmation';
import ui from '@/components/first-session.module.css';
import { platformSignupAction, type PlatformSignupErrorCode } from '@/lib/platform-signup-action';
import { PLATFORM_TERMS_CURRENT_REVISION } from '@/lib/platform-terms';
import { PLATFORM_TERMS_COMPLETION_PATH, platformTermsCompletionReturn } from '@/lib/platform-terms-completion';
import AuthCallbackNotice from '@/components/auth-callback-notice';
import { isPlatformSignupDisabled } from '@/lib/platform-signup-policy';

// A023 (Rob 15:05) — signup now runs through the server action seam
// (platform-signup-action): the server verifies explicit terms acceptance
// and the trusted technical revision before any account call, creates the
// account with the cookie-bound server client, and records consent only
// when a server session exists. While signup stays OFF the action's
// hard-coded gate answers signup-disabled and the page says so truthfully.
// Typed failures are shown as fixed copy — no raw provider/transport data.
const SIGNUP_ERROR_MESSAGES: Record<PlatformSignupErrorCode, string> = {
    "signup-disabled": "Sign-up is currently disabled.",
    "invalid-input": "Please check your email address and password and try again.",
    "terms-refused": "Please accept the platform terms of service before creating an account.",
    "unrecognized-revision": "The platform terms have been updated. Please review them and try again.",
    "signup-failed": "We couldn't create your account. Please try again.",
    "consent-not-stored": "Your account was created, but we couldn't record your terms acceptance. Please sign in to complete it.",
};

// P2-3 — sign-up UX overhaul.
// Previously "Sign up" was a button below the sign-in form that
// fired auth.signUp with whatever was in the email/password inputs
// and folded the success message into the error state — so the
// "Check your email for the confirmation link" message rendered
// inside a red error banner, which broke user trust on their very
// first interaction with the product. Now: explicit mode toggle,
// confirm-password + strength hint on sign-up, and separate
// green success / red error banners.

type Mode = "signin" | "signup";

export default function LoginPage() {
    const [mode, setMode] = useState<Mode>("signin");
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [loading, setLoading] = useState(false);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [successMessage, setSuccessMessage] = useState<string | null>(null);
    const [termsAccepted, setTermsAccepted] = useState(false);
    // The typed success the server returned, so the page never guesses it from the message.
    const [successOutcome, setSuccessOutcome] = useState<"confirmation-required" | "created-and-recorded" | null>(null);
    // Lets a contractor check what they typed, most useful on a phone. Hidden again on every visit.
    const [showPassword, setShowPassword] = useState(false);
    const router = useRouter();

    const signupDisabled = isPlatformSignupDisabled();

    const switchMode = (next: Mode) => {
        if (signupDisabled && next === "signup") return;
        if (next !== mode) setTermsAccepted(false);
        setMode(next);
        setErrorMessage(null);
        setSuccessMessage(null);
        setSuccessOutcome(null);
        setConfirmPassword("");
    };

    const handleSignIn = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        setErrorMessage(null);
        setSuccessMessage(null);
        setSuccessOutcome(null);

        try {
            const supabase = tryCreateBrowserClient();
            if (!supabase) {
                setErrorMessage("We couldn't confirm sign-in. Check your details and try again.");
                return;
            }
            const { error } = await supabase.auth.signInWithPassword({
                email,
                password,
            });

            if (error) {
                setErrorMessage("We couldn't confirm sign-in. Check your details and try again.");
                return;
            }

            // Only the exact platform terms completion page is honoured as a return.
            router.push(platformTermsCompletionReturn(globalThis.location?.search) ?? getLaunchLandingPath());
            router.refresh();
        } catch {
            setErrorMessage("We couldn't confirm sign-in. Check your details and try again.");
        } finally {
            setLoading(false);
        }
    };

    const handleSignUp = async (e: React.FormEvent) => {
        e.preventDefault();
        setErrorMessage(null);
        setSuccessMessage(null);
        setSuccessOutcome(null);

        // Client-side validation
        if (password.length < 8) {
            setErrorMessage("Password must be at least 8 characters.");
            return;
        }
        if (password !== confirmPassword) {
            setErrorMessage("Passwords don't match.");
            return;
        }
        if (!termsAccepted) {
            setErrorMessage("Please accept the platform terms of service before creating an account.");
            return;
        }

        setLoading(true);
        try {
            const result = await platformSignupAction({
                email,
                password,
                acceptance: termsAccepted,
                revision: PLATFORM_TERMS_CURRENT_REVISION,
            });

            if (!result.ok) {
                setErrorMessage(SIGNUP_ERROR_MESSAGES[result.code]);
                return;
            }

            setSuccessMessage(result.outcome === "confirmation-required"
                ? "Account created. Check your email for the confirmation link — once confirmed, sign in to get started."
                : "Account created and your acceptance of the platform terms is recorded. Sign in to get started.");
            setSuccessOutcome(result.outcome);
        } catch {
            // Transport-level rejection OUTSIDE the action's typed errors
            // (Rob 18:15 gap). The request may have died after the account
            // was created, so neither failure nor success may be claimed.
            // Fixed redacted copy advises checking by signing in, and never
            // retries automatically. Draft inputs, checkbox and mode are
            // deliberately left untouched.
            setErrorMessage("We couldn't confirm whether your account was created. Please try signing in before creating another account.");
        } finally {
            setLoading(false);
        }
    };

    const isSignUp = !signupDisabled && mode === "signup";
    // The checkbox is invalid only while its own refusal is shown and it is still unchecked.
    const termsRefused = isSignUp && !termsAccepted
        && errorMessage === "Please accept the platform terms of service before creating an account.";
    // A refused sign-in does not say which detail was wrong, so both fields point at the message.
    const signInRefused = !isSignUp && errorMessage !== null;

    return (
        <FirstSessionFrame>
            <FirstSessionPanel step={isSignUp ? 0 : undefined} includeProgramme={!isSignUp}>
                <p className={ui.eyebrow}>{isSignUp ? "Your next chapter starts here" : "Good to see you again"}</p>
                <h1 className={ui.heading}>
                    {successMessage ? (successOutcome === "created-and-recorded" ? "Account created." : "Check your inbox.") : isSignUp ? <>Get started.<br />Make it yours.</> : <>Welcome back.<br />Let&apos;s get to work.</>}
                </h1>
                <p className={ui.lede}>
                    {successMessage ? (successOutcome === "created-and-recorded" ? "Sign in with your email and password to get started." : "Confirm your email, then sign in to get started.") : isSignUp ? "A few simple steps. Then shape your company profile and your first job." : "Pick up where you left off."}
                </p>

                {successMessage ? (
                    <AccountConfirmation
                        message={successMessage}
                        onSignIn={() => switchMode("signin")}
                        footnote={successOutcome === "created-and-recorded" ? "Sign in with the email and password you used here." : undefined}
                    />
                ) : (
                    <>
                    {/* Shown only after the auth callback reports a link it could not confirm. */}
                    <AuthCallbackNotice />
                    {!signupDisabled && (
                    <div className={ui.modeToggle} role="group" aria-label="Account mode">
                        <button type="button" disabled={loading} aria-pressed={isSignUp} onClick={() => switchMode("signup")}>Get started</button>
                        <button type="button" disabled={loading} aria-pressed={!isSignUp} onClick={() => switchMode("signin")}>Sign in</button>
                    </div>
                    )}
                    <form
                        onSubmit={isSignUp ? handleSignUp : handleSignIn}
                        className={isSignUp ? ui.journeyStepForm : undefined}
                        aria-busy={loading}
                    >
                        <div className={ui.field}>
                            <label htmlFor="email" className={ui.label}>Email address</label>
                            <input
                                id="email"
                                type="email"
                                inputMode="email"
                                required
                                autoComplete="email"
                                autoCapitalize="none"
                                autoCorrect="off"
                                spellCheck={false}
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                disabled={loading}
                                aria-invalid={signInRefused || undefined}
                                aria-describedby={signInRefused ? "login-error" : undefined}
                                className={ui.input}
                                placeholder="you@example.com"
                            />
                        </div>

                        <div className={ui.field}>
                            <div className={ui.fieldHeading}>
                                <label htmlFor="password" className={ui.label}>Password</label>
                                {!isSignUp && (
                                    <Link
                                        href="/auth/forgot-password"
                                        className={ui.textButton}
                                    >
                                        Forgot password?
                                    </Link>
                                )}
                            </div>
                            <input
                                id="password"
                                type={showPassword ? "text" : "password"}
                                required
                                autoComplete={isSignUp ? "new-password" : "current-password"}
                                autoCapitalize="none"
                                autoCorrect="off"
                                spellCheck={false}
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                disabled={loading}
                                aria-invalid={signInRefused || undefined}
                                aria-describedby={isSignUp ? "password-help" : signInRefused ? "login-error" : undefined}
                                className={ui.input}
                                placeholder={isSignUp ? "••••••••" : undefined}
                            />
                            {isSignUp && (
                                <p id="password-help" className={ui.help}>At least 8 characters.</p>
                            )}
                            <button
                                type="button"
                                aria-pressed={showPassword}
                                aria-controls={isSignUp ? "password confirm" : "password"}
                                onClick={() => setShowPassword(!showPassword)}
                                className={ui.textButton}
                            >
                                {showPassword ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
                                {showPassword ? "Hide password" : "Show password"}
                            </button>
                        </div>

                        {isSignUp && (
                            <div className={ui.field}>
                                <label htmlFor="confirm" className={ui.label}>Confirm password</label>
                                <input
                                    id="confirm"
                                    type={showPassword ? "text" : "password"}
                                    required
                                    autoComplete="new-password"
                                    autoCapitalize="none"
                                    autoCorrect="off"
                                    spellCheck={false}
                                    value={confirmPassword}
                                    onChange={(e) => setConfirmPassword(e.target.value)}
                                    disabled={loading}
                                    className={ui.input}
                                    placeholder="••••••••"
                                />
                            </div>
                        )}

                        {isSignUp && (
                            <div className={ui.field}>
                                <label htmlFor="platform-terms" className={`${ui.label} flex min-h-11 items-start gap-3`}>
                                    <input
                                        id="platform-terms"
                                        type="checkbox"
                                        required
                                        checked={termsAccepted}
                                        onChange={(e) => setTermsAccepted(e.target.checked)}
                                        disabled={loading}
                                        aria-describedby={termsRefused ? "login-error platform-terms-link" : "platform-terms-link"}
                                        aria-invalid={termsRefused || undefined}
                                        className="mt-1 h-4 w-4 shrink-0"
                                    />
                                    <span>I accept Constructa&apos;s platform terms of service.</span>
                                </label>
                                <Link id="platform-terms-link" href="/terms-of-service" target="_blank" rel="noopener noreferrer" className={ui.textButton}>
                                    Read the full platform terms (opens in a new tab)
                                </Link>
                            </div>
                        )}

                        {errorMessage && (
                            <div id="login-error" role="alert" className={ui.error}>
                                {errorMessage}
                            </div>
                        )}
                        {errorMessage === SIGNUP_ERROR_MESSAGES["consent-not-stored"] && (
                            <Link href={PLATFORM_TERMS_COMPLETION_PATH} className={ui.textButton}>
                                Complete platform terms acceptance
                            </Link>
                        )}

                        <button
                            type="submit"
                            disabled={loading}
                            className={`${ui.primary} ${ui.block}`}
                        >
                            {loading
                                ? 'Processing...'
                                : isSignUp
                                    ? 'Create account'
                                    : 'Sign in'}
                            <ArrowRight size={18} aria-hidden="true" />
                        </button>

                        <div className={ui.footnote}>
                            {isSignUp ? (
                                <>
                                    <span className="text-gray-400">Already have an account? </span>
                                    <button type="button" disabled={loading} onClick={() => switchMode("signin")} className={`${ui.textButton} ml-2`}>
                                        Sign in
                                    </button>
                                </>
                            ) : !signupDisabled ? (
                                <>
                                    <span className="text-gray-400">Don&apos;t have an account? </span>
                                    <button type="button" disabled={loading} onClick={() => switchMode("signup")} className={`${ui.textButton} ml-2`}>
                                        Get started
                                    </button>
                                </>
                            ) : null}
                        </div>
                    </form>
                    </>
                )}
            </FirstSessionPanel>
        </FirstSessionFrame>
    );
}
