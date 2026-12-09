"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import UserMenu from "../components/user-menu";
import { useAuth } from "../components/auth-context";

export default function LoginPage() {
  const [registering, setRegistering] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { user, refresh } = useAuth();
  const router = useRouter();
  const destination = useCallback(() => {
    const requested = new URLSearchParams(window.location.search).get("next");
    return requested?.startsWith("/") && !requested.startsWith("//") ? requested : "/";
  }, []);
  useEffect(() => { if (user) router.replace(destination()); }, [user, router, destination]);

  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const response = await fetch(`/api/auth/${registering ? "register" : "login"}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, password }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not sign in.");
      await refresh();
      router.replace(destination());
    } catch (submitError) { setError(submitError instanceof Error ? submitError.message : "Could not sign in."); }
    finally { setBusy(false); }
  }

  return <div className="app-shell">
    <header className="topbar"><Link className="brand" href="/"><span className="brand-mark">T</span><span>TaxFlow Studio</span></Link><div className="topbar-actions"><UserMenu /></div></header>
    <main className="auth-main">
      <form className="auth-card" onSubmit={(event) => void submit(event)}>
        <span className="eyebrow">YOUR WORKSPACE</span>
        <h1>{registering ? "Create your account" : "Sign in to TaxFlow"}</h1>
        <p>{registering ? "Create an account to manage your own client workspace." : "Sign in to access your clients and run automations."}</p>
        {registering && <label className="form-field"><span>NAME</span><input required minLength={2} autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} /></label>}
        <label className="form-field"><span>EMAIL</span><input type="email" required autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <label className="form-field"><span>PASSWORD</span><input type="password" required minLength={registering ? 8 : undefined} autoComplete={registering ? "new-password" : "current-password"} value={password} onChange={(event) => setPassword(event.target.value)} /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="button button-primary auth-submit" disabled={busy}>{busy ? "Please wait…" : registering ? "Create account" : "Sign in"}</button>
        <p className="auth-toggle">{registering ? "Already have an account?" : "New to TaxFlow Studio?"} <button type="button" onClick={() => { setRegistering((value) => !value); setError(""); }}> {registering ? "Sign in" : "Create an account"}</button></p>
      </form>
    </main>
    <footer className="page-footer"><Link href="/">Back to TaxFlow Studio</Link></footer>
  </div>;
}
