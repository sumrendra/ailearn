"use client";

import { Suspense, useState } from "react";
import { signIn } from "next-auth/react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { afterAuthUrl } from "@/lib/safe-redirect";
import styles from "../auth.module.css";

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}

function LoginForm() {
  const searchParams = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const code = searchParams.get("error");
  const urlError = !code ? "" : code === "CredentialsSignin" ? "Invalid email or password"
    : code === "MissingCSRF" ? "Sign-in could not start securely. Refresh the page and try again."
    : "Sign-in failed. Please try again.";
  const shownError = error || urlError;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    const res = await signIn("credentials", { email: email.trim(), password, redirect: false });
    setLoading(false);
    if (res?.error === "CredentialsSignin") return setError("Invalid email or password");
    if (res?.error) return setError("Sign-in failed. Please try again.");
    if (res?.ok) {
      // Full navigation so the next request carries the new session cookie.
      window.location.assign(afterAuthUrl(searchParams.get("callbackUrl")));
      return;
    }
    setError("Invalid email or password");
  }

  const signupHref = searchParams.get("callbackUrl") ? `/signup?callbackUrl=${encodeURIComponent(searchParams.get("callbackUrl") ?? "")}` : "/signup";

  return (
    <div className={styles.card}>
      <Link href="/" className={styles.brand}>AILearn</Link>
      <h1>Sign in</h1>
      <p className={styles.sub}>One account for AILearn and TCF Canada.</p>
      {shownError ? <p className={styles.error} id="login-error" role="alert">{shownError}</p> : null}
      <form onSubmit={handleSubmit} noValidate>
        <label className={styles.field}>
          Email
          <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} aria-describedby={shownError ? "login-error" : undefined} />
        </label>
        <label className={styles.field}>
          Password
          <span className={styles.pw}>
            <input type={showPw ? "text" : "password"} autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            <button type="button" className={styles.show} onClick={() => setShowPw((v) => !v)} aria-label={showPw ? "Hide password" : "Show password"}>
              {showPw ? "hide" : "show"}
            </button>
          </span>
        </label>
        <button type="submit" className={`btn primary big ${styles.submit}`} disabled={loading || !email || !password}>
          {loading ? "Signing in…" : "Sign in"}
        </button>
      </form>
      <p className={styles.alt}>
        No account yet? <Link href={signupHref}>Create one</Link>
      </p>
    </div>
  );
}
