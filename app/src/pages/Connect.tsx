import { useState } from "react";
import { api } from "../lib/api";
import type { AuthSession, PreflightResult } from "../types";

type Step = "url" | "login";

const DEFAULT_REMOTE = "https://0h.michaltakac.com/";

export function Connect({ onReady }: { onReady: (session: AuthSession) => void }) {
  const [step, setStep] = useState<Step>("url");
  const [url, setUrl] = useState(DEFAULT_REMOTE);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [preflight, setPreflight] = useState<PreflightResult | null>(null);

  async function handleConnect() {
    setBusy(true);
    setError(null);
    setWarning(null);
    try {
      const res = await api.connect(url);
      if (!res.ok || !res.result) {
        setError(res.detail ?? res.result?.detail ?? "Could not verify this Paperclip remote.");
        return;
      }
      const result = res.result;
      setPreflight(result);
      if (result.warning) setWarning(result.warning);

      if (result.sessionState === "signed_in") {
        const session = await loadSession();
        if (session) {
          onReady(session);
          return;
        }
      }
      setStep("login");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function loadSession(): Promise<AuthSession | null> {
    const res = await api.session();
    return (res.session as AuthSession | null) ?? null;
  }

  async function handleLogin() {
    setBusy(true);
    setError(null);
    try {
      const res = await api.signIn({ email: email.trim(), password });
      if (!res.ok) {
        setError(res.error ?? "Sign-in failed. Check your email and password.");
        return;
      }
      const session = await loadSession();
      if (!session) {
        setError("Signed in, but the session could not be loaded.");
        return;
      }
      onReady(session);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="connect">
      <div className="connect__card">
        <div className="connect__brand">
          <div className="sidebar__logo">P</div>
          <div>
            <div className="sidebar__title" style={{ fontSize: 16 }}>
              Paperclip
              <small>Premium Operations</small>
            </div>
          </div>
        </div>

        {step === "url" && (
          <>
            <h2>Connect to your instance</h2>
            <p className="sub">
              Point this dashboard at your Paperclip server. Your data stays on your server — this
              app only reads it through the official API.
            </p>
            <div className="field">
              <label>Remote URL</label>
              <input
                className="input"
                value={url}
                spellCheck={false}
                autoFocus
                onChange={(e) => setUrl(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleConnect()}
                placeholder="https://your-paperclip.example.com"
              />
            </div>
            {warning && <div className="connect__warn">{warning}</div>}
            {error && <div className="connect__error">{error}</div>}
            <button
              className="btn btn--primary"
              style={{ width: "100%", marginTop: 18 }}
              disabled={busy}
              onClick={handleConnect}
            >
              {busy ? <span className="spinner" /> : "Verify & continue"}
            </button>
            <div className="connect__foot">
              Verifies <span className="mono">/api/health</span> before connecting. The official
              Paperclip UI keeps working unchanged.
            </div>
          </>
        )}

        {step === "login" && (
          <>
            <h2>Sign in</h2>
            <p className="sub">
              Authenticate as a board operator on{" "}
              <b>{preflight ? new URL(preflight.origin).host : "your remote"}</b>.
            </p>
            <div className="field">
              <label>Email</label>
              <input
                className="input"
                type="email"
                value={email}
                autoFocus
                spellCheck={false}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />
            </div>
            <div className="field">
              <label>Password</label>
              <input
                className="input"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleLogin()}
                placeholder="••••••••"
              />
            </div>
            {error && <div className="connect__error">{error}</div>}
            <button
              className="btn btn--primary"
              style={{ width: "100%", marginTop: 18 }}
              disabled={busy || !email || !password}
              onClick={handleLogin}
            >
              {busy ? <span className="spinner" /> : "Sign in"}
            </button>
            <button
              className="btn btn--ghost"
              style={{ width: "100%", marginTop: 8 }}
              disabled={busy}
              onClick={() => {
                setStep("url");
                setError(null);
              }}
            >
              Use a different server
            </button>
          </>
        )}
      </div>
    </div>
  );
}
