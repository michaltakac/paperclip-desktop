import { useCallback, useEffect, useState } from "react";
import { api } from "./lib/api";
import { hasOnboardBridge } from "./lib/onboarding";
import { Connect } from "./pages/Connect";
import { Onboarding } from "./pages/Onboarding";
import { Shell } from "./components/Shell";
import { Loading } from "./components/ui";
import type { AuthSession, Company } from "./types";

type Phase = "boot" | "connect" | "ready" | "onboarding";

interface RemoteInfo {
  host: string;
  url: string;
}

/**
 * An account with no companies used to dead-end in the Shell. It now opens the
 * setup interview instead, provided the preload bridge is present.
 */
async function hasNoCompanies(): Promise<boolean> {
  if (!hasOnboardBridge()) return false;
  try {
    const companies = (await api.companies()) as Company[];
    return Array.isArray(companies) && companies.length === 0;
  } catch {
    return false;
  }
}

export function App() {
  const [phase, setPhase] = useState<Phase>("boot");
  const [session, setSession] = useState<AuthSession | null>(null);
  const [remote, setRemote] = useState<RemoteInfo | null>(null);
  const [shellNonce, setShellNonce] = useState(0);

  const resolveRemote = useCallback(async (): Promise<RemoteInfo | null> => {
    const current = await api.current();
    if (!current) return null;
    let host = current.origin;
    try {
      host = new URL(current.url).host;
    } catch {
      /* ignore */
    }
    return { host, url: current.url };
  }, []);

  // Try to restore an existing authenticated session on launch.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const current = await api.current();
        if (current) {
          const res = await api.session();
          if (!cancelled && res.session) {
            setSession(res.session);
            setRemote(await resolveRemote());
            const empty = await hasNoCompanies();
            if (!cancelled) setPhase(empty ? "onboarding" : "ready");
            return;
          }
        }
      } catch {
        /* fall through to connect */
      }
      if (!cancelled) setPhase("connect");
    })();
    return () => {
      cancelled = true;
    };
  }, [resolveRemote]);

  const handleReady = useCallback(
    async (newSession: AuthSession) => {
      setSession(newSession);
      setRemote(await resolveRemote());
      setPhase((await hasNoCompanies()) ? "onboarding" : "ready");
    },
    [resolveRemote],
  );

  // Remount the Shell after a company is created so it picks up the new list.
  const handleCompanyCreated = useCallback(() => {
    setShellNonce((n) => n + 1);
    setPhase("ready");
  }, []);

  const handleSignOut = useCallback(async () => {
    try {
      await api.signOut();
    } catch {
      /* ignore */
    }
    setSession(null);
    setPhase("connect");
  }, []);

  if (phase === "boot") {
    return (
      <div style={{ height: "100vh", display: "grid", placeItems: "center" }}>
        <Loading label="Starting Paperclip Premium…" />
      </div>
    );
  }

  if (phase === "onboarding" && session) {
    return (
      <Onboarding
        onCreated={handleCompanyCreated}
        onCancel={() => setPhase("ready")}
      />
    );
  }

  if (phase === "ready" && session && remote) {
    return (
      <Shell
        key={shellNonce}
        session={session}
        remoteHost={remote.host}
        remoteUrl={remote.url}
        onSignOut={handleSignOut}
        onNewCompany={() => setPhase("onboarding")}
      />
    );
  }

  return <Connect onReady={handleReady} />;
}
