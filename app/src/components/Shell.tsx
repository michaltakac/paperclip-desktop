import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { useAsync } from "../lib/useAsync";
import { initials } from "../lib/format";
import { colorForId } from "../lib/status";
import type { AuthSession, Company } from "../types";
import { Empty, Loading } from "./ui";
import {
  IconActivity,
  IconChevron,
  IconCoins,
  IconExternal,
  IconFlow,
  IconGlobe,
  IconGrid,
  IconLogout,
  IconRefresh,
} from "./icons";
import { Overview } from "../pages/Overview";
import { Costs } from "../pages/Costs";
import { Workflow } from "../pages/Workflow";
import { Activity } from "../pages/Activity";
import { CommandCenter } from "../pages/CommandCenter";

type PageId = "command" | "overview" | "costs" | "workflow" | "activity";

const NAV: { id: PageId; label: string; icon: React.ReactNode }[] = [
  { id: "command", label: "Command Center", icon: <IconGlobe className="ico" /> },
  { id: "overview", label: "Overview", icon: <IconGrid className="ico" /> },
  { id: "costs", label: "Cost Intelligence", icon: <IconCoins className="ico" /> },
  { id: "workflow", label: "Agentic Workflow", icon: <IconFlow className="ico" /> },
  { id: "activity", label: "Activity", icon: <IconActivity className="ico" /> },
];

const PAGE_META: Record<PageId, { title: string; sub: string }> = {
  command: { title: "Command Center", sub: "Mission control for your AI workforce" },
  overview: { title: "Overview", sub: "Operational health at a glance" },
  costs: { title: "Cost Intelligence", sub: "Where the money goes" },
  workflow: { title: "Agentic Workflow", sub: "Org chart & live agent state" },
  activity: { title: "Activity", sub: "Audit trail of every change" },
};

export function Shell({
  session,
  remoteHost,
  remoteUrl,
  onSignOut,
  onNewCompany,
}: {
  session: AuthSession;
  remoteHost: string;
  remoteUrl: string;
  onSignOut: () => void;
  onNewCompany?: () => void;
}) {
  const companies = useAsync<Company[]>(() => api.companies(), []);
  const [page, setPage] = useState<PageId>("command");
  const [companyId, setCompanyId] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  useEffect(() => {
    if (!companyId && companies.data && companies.data.length > 0) {
      setCompanyId(companies.data[0].id);
    }
  }, [companies.data, companyId]);

  const activeCompany = companies.data?.find((c) => c.id === companyId) ?? null;
  const meta = PAGE_META[page];

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="sidebar__brand">
          <div className="sidebar__logo">P</div>
          <div className="sidebar__title">
            Paperclip
            <small>Premium</small>
          </div>
        </div>

        <div className="sidebar__section">Insights</div>
        <nav className="nav">
          {NAV.map((item) => (
            <button
              key={item.id}
              className={`nav__item ${page === item.id ? "active" : ""}`}
              onClick={() => setPage(item.id)}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </nav>

        <div className="sidebar__foot">
          <button
            className="nav__item"
            onClick={() => api.openExternal(remoteUrl)}
            title="Open the official Paperclip UI"
          >
            <IconExternal className="ico" />
            Official UI
          </button>
          <button className="nav__item" onClick={onSignOut}>
            <IconLogout className="ico" />
            Sign out
          </button>
          <div className="userchip" style={{ marginTop: 8 }}>
            <div className="userchip__avatar">
              {initials(session.user.name ?? session.user.email)}
            </div>
            <div className="userchip__meta">
              <div className="userchip__name">
                {session.user.name ?? session.user.email ?? "Operator"}
              </div>
              <div className="userchip__sub">{remoteHost}</div>
            </div>
          </div>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="topbar__left">
            <h1>{meta.title}</h1>
            <span className="topbar__sub">{meta.sub}</span>
          </div>
          <div className="topbar__right">
            <CompanySwitcher
              companies={companies.data ?? []}
              activeCompany={activeCompany}
              onSelect={setCompanyId}
              onNewCompany={onNewCompany}
            />
            <button
              className="icon-btn"
              title="Refresh"
              onClick={() => {
                companies.reload();
                setRefreshNonce((n) => n + 1);
              }}
            >
              <IconRefresh />
            </button>
          </div>
        </header>

        <div className={page === "command" ? "stage-host" : "scroll"}>
          {companies.loading && !companies.data ? (
            <Loading label="Loading companies…" />
          ) : companies.error ? (
            <Empty title="Couldn't load companies">{companies.error}</Empty>
          ) : !activeCompany ? (
            <Empty title="No companies yet">
              <span style={{ display: "block", marginBottom: 14 }}>
                Talk it through and we'll assemble the org, the instructions and the skills for
                you.
              </span>
              {onNewCompany && (
                <button className="btn btn--primary" onClick={onNewCompany}>
                  Start setup
                </button>
              )}
            </Empty>
          ) : (
            <PageHost key={`${page}-${activeCompany.id}-${refreshNonce}`} page={page} companyId={activeCompany.id} />
          )}
        </div>
      </main>
    </div>
  );
}

function PageHost({ page, companyId }: { page: PageId; companyId: string }) {
  switch (page) {
    case "command":
      return <CommandCenter companyId={companyId} />;
    case "overview":
      return <Overview companyId={companyId} />;
    case "costs":
      return <Costs companyId={companyId} />;
    case "workflow":
      return <Workflow companyId={companyId} />;
    case "activity":
      return <Activity companyId={companyId} />;
    default:
      return null;
  }
}

function CompanySwitcher({
  companies,
  activeCompany,
  onSelect,
  onNewCompany,
}: {
  companies: Company[];
  activeCompany: Company | null;
  onSelect: (id: string) => void;
  onNewCompany?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  if (!activeCompany) return null;

  return (
    <div className="company-switch" ref={ref}>
      <button className="company-switch__btn" onClick={() => setOpen((o) => !o)}>
        <span
          className="badge-logo"
          style={{ background: activeCompany.brandColor ?? colorForId(activeCompany.id) }}
        >
          {initials(activeCompany.name)}
        </span>
        {activeCompany.name}
        <IconChevron size={15} />
      </button>
      {open && (
        <div className="company-switch__menu">
          {companies.map((c) => (
            <button
              key={c.id}
              className={`company-switch__opt ${c.id === activeCompany.id ? "active" : ""}`}
              onClick={() => {
                onSelect(c.id);
                setOpen(false);
              }}
            >
              <span
                className="badge-logo"
                style={{ background: c.brandColor ?? colorForId(c.id) }}
              >
                {initials(c.name)}
              </span>
              {c.name}
            </button>
          ))}
          {onNewCompany && (
            <button
              className="company-switch__opt company-switch__opt--new"
              onClick={() => {
                setOpen(false);
                onNewCompany();
              }}
            >
              <span className="badge-logo badge-logo--ghost">+</span>
              New company
            </button>
          )}
        </div>
      )}
    </div>
  );
}
