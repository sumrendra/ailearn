"use client";

import { Suspense, useState } from "react";
import { signIn } from "next-auth/react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { afterAuthUrl } from "@/lib/safe-redirect";
import styles from "../auth.module.css";

export default function SignupPage() {
  return (
    <Suspense fallback={null}>
      <SignupForm />
    </Suspense>
  );
}

function strengthLabel(pw: string): string {
  if (!pw) return "";
  if (pw.length < 8) return "Too short";
  if (pw.length < 12) return "OK";
  if (pw.length < 16) return "Good";
  return "Strong";
}

function SignupForm() {
  const searchParams = useSearchParams();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    const res = await fetch("/api/auth/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, password }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setLoading(false);
      setError(data.error ?? "Something went wrong");
      return;
    }
    // Sign in straight away, then go back to where the person came from (normally TCF Canada).
    const login = await signIn("credentials", { email, password, redirect: false });
    setLoading(false);
    if (login?.ok) window.location.assign(afterAuthUrl(searchParams.get("callbackUrl")));
    else window.location.assign("/login");
  }

  const strength = strengthLabel(password);

  return (
    <div className={styles.card}>
      <Link href="/" className={styles.brand}>AILearn</Link>
      <h1>Create an account</h1>
      <p className={styles.sub}>One account for AILearn and TCF Canada.</p>
      {error ? <p className={styles.error} id="signup-error" role="alert">{error}</p> : null}
      <form onSubmit={handleSubmit} noValidate>
        <label className={styles.field}>
          Name (optional)
          <input type="text" name="name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className={styles.field}>
          Email
          <input type="email" name="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} aria-describedby={error ? "signup-error" : undefined} />
        </label>
        <label className={styles.field}>
          Password
          <span className={styles.pw}>
            <input type={showPw ? "text" : "password"} name="password" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} aria-describedby="signup-strength" />
            <button type="button" className={styles.show} onClick={() => setShowPw((v) => !v)} aria-label={showPw ? "Hide password" : "Show password"}>
              {showPw ? "hide" : "show"}
            </button>
          </span>
          <span className={styles.hint} id="signup-strength" aria-live="polite">{strength ? `Strength: ${strength}` : "At least 8 characters"}</span>
        </label>
        <button type="submit" className={`btn primary big ${styles.submit}`} disabled={loading || !email || password.length < 8}>
          {loading ? "Creating account…" : "Create account"}
        </button>
      </form>
      <p className={styles.alt}>
        Already have an account? <Link href="/login">Sign in</Link>
      </p>
    </div>
  );
}
