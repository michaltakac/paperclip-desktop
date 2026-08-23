import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { formatCents, formatPercent, initials } from "../lib/format";
import { colorForId, utilizationVariant } from "../lib/status";
import type { Company, DashboardSummary } from "../types";
import { IconExternal, IconRefresh } from "../components/icons";

interface Glance {
  company: Company;
  summary: DashboardSummary | null;
}

type Phase = "loading" | "disconnected" | "ready";

export function TrayApp() {
  const [phase, setPhase] = useState<Phase>("loading");
  const [glances, setGlances] = useState<Glance[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  async function load() {
    setRefreshing(true);
    try {
      const current = await api.current();
      if (!current) {
        setPhase("disconnected");
        return;
      }
      const sess = await api.session();
      if (!sess.session) {
        setPhase("disconnected");
        return;
      }

      const companies = await api.companies();
      const results = await Promise.all(
        companies.map(async (company) => {
          try {
            const summary = await api.dashboard(company.id);
            return { company, summary };
          } catch {
            return { company, summary: null };
          }
        }),
      );
      setGlances(results);
      setPhase("ready");
    } catch {
      setPhase("disconnected");
    } finally {
      setRefreshing(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Refresh whenever the popover regains focus.
  useEffect(() => {
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const totalSpend = glances.reduce((acc, g) => acc + (g.summary?.costs.monthSpendCents ?? 0), 0);
  const totalRunning = glances.reduce((acc, g) => acc + (g.summary?.agents.running ?? 0), 0);
  const totalAlerts = glances.reduce(
    (acc, g) =>
      acc + (g.summary ? g.summary.pendingApprovals + g.summary.budgets.pausedAgents : 0),
    0,
  );

  return (
    <div className="tray-panel">
      <header className="tray-head">
        <div className="row" style={{ gap: 9 }}>
          <div className="sidebar__logo" style={{ width: 24, height: 24, fontSize: 12, borderRadius: 7 }}>
            P
          </div>
          <div>
            <div style={{ fontSize: 13, fontWeight: 650, lineHeight: 1.1 }}>Paperclip</div>
            <div className="faint" style={{ fontSize: 10.5 }}>
              Quick glances
            </div>
          </div>
        </div>
        <div className="row" style={{ gap: 6 }}>
          <button
            className="tray-iconbtn"
            title="Refresh"
            onClick={() => void load()}
            disabled={refreshing}
          >
            {refreshing ? <span className="spinner" style={{ width: 13, height: 13 }} /> : <IconRefresh size={14} />}
          </button>
          <button
            className="tray-iconbtn"
            title="Open full dashboard"
            onClick={() => api.focusMain()}
          >
            <IconExternal size={14} />
          </button>
        </div>
      </header>

      {phase === "ready" && glances.length > 0 && (
        <div className="tray-aggregate">
          <TrayAgg label="Companies" value={String(glances.length)} />
          <TrayAgg label="Running" value={String(totalRunning)} accent="#2dd4a7" />
          <TrayAgg label="This month" value={formatCents(totalSpend)} />
          <TrayAgg label="Alerts" value={String(totalAlerts)} accent={totalAlerts > 0 ? "#f5b454" : undefined} />
        </div>
      )}

      <div className="tray-body">
        {phase === "loading" && (
          <div className="tray-center">
            <div className="spinner spinner--lg" />
          </div>
        )}

        {phase === "disconnected" && (
          <div className="tray-center" style={{ flexDirection: "column", gap: 12, padding: 24 }}>
            <div className="faint" style={{ fontSize: 13, textAlign: "center", lineHeight: 1.5 }}>
              Not connected yet. Open the dashboard to sign in to your Paperclip server.
            </div>
            <button className="btn btn--primary btn--sm" onClick={() => api.focusMain()}>
              Open Paperclip Premium
            </button>
          </div>
        )}

        {phase === "ready" &&
          (glances.length === 0 ? (
            <div className="tray-center" style={{ flexDirection: "column", gap: 12, padding: 24 }}>
              <div className="faint" style={{ fontSize: 13, textAlign: "center", lineHeight: 1.5 }}>
                No companies yet. Set one up in a short conversation.
              </div>
              <button className="btn btn--primary btn--sm" onClick={() => api.focusMain()}>
                Start setup
              </button>
            </div>
          ) : (
            glances.map((g) => <GlanceCard key={g.company.id} glance={g} />)
          ))}
      </div>

      <footer className="tray-foot">
        <button className="tray-link" onClick={() => api.focusMain()}>
          Open full dashboard →
        </button>
      </footer>
    </div>
  );
}

function TrayAgg({ label, value, accent }: { label: string; value: string; accent?: string }) {
  return (
    <div className="tray-agg">
      <div className="tray-agg__value" style={accent ? { color: accent } : undefined}>
        {value}
      </div>
      <div className="tray-agg__label">{label}</div>
    </div>
  );
}

function GlanceCard({ glance }: { glance: Glance }) {
  const { company, summary } = glance;
  const color = company.brandColor ?? colorForId(company.id);
  const util = summary?.costs.monthUtilizationPercent ?? 0;
  const variant = utilizationVariant(util);
  const utilColor = variant === "bad" ? "#ff6b6b" : variant === "warn" ? "#f5b454" : "#2dd4a7";
  const alerts = summary ? summary.pendingApprovals + summary.budgets.pausedAgents : 0;

  return (
    <button className="glance" onClick={() => api.focusMain()}>
      <div className="glance__top">
        <span className="badge-logo" style={{ background: color, width: 26, height: 26, fontSize: 12 }}>
          {initials(company.name)}
        </span>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="glance__name">{company.name}</div>
          <div className="glance__sub">
            {summary
              ? `${summary.agents.running} running · ${summary.agents.active} active`
              : company.status}
          </div>
        </div>
        {alerts > 0 && <span className="glance__alert">{alerts}</span>}
      </div>

      {summary && (
        <>
          <div className="glance__bar">
            <div
              className="glance__bar-fill"
              style={{ width: `${Math.min(100, Math.max(2, util))}%`, background: utilColor }}
            />
          </div>
          <div className="glance__meta">
            <span>
              <b>{formatCents(summary.costs.monthSpendCents)}</b>
              {summary.costs.monthBudgetCents > 0 && (
                <span className="faint"> / {formatCents(summary.costs.monthBudgetCents)}</span>
              )}
            </span>
            <span className="faint">{formatPercent(util)} used</span>
          </div>
          <div className="glance__chips">
            <Chip label="In progress" value={summary.tasks.inProgress} />
            <Chip label="Blocked" value={summary.tasks.blocked} danger={summary.tasks.blocked > 0} />
            <Chip label="Open" value={summary.tasks.open} />
            {summary.agents.error > 0 && <Chip label="Errors" value={summary.agents.error} danger />}
          </div>
        </>
      )}
    </button>
  );
}

function Chip({ label, value, danger }: { label: string; value: number; danger?: boolean }) {
  return (
    <span className={`glance__chip ${danger && value > 0 ? "glance__chip--danger" : ""}`}>
      <b>{value}</b> {label}
    </span>
  );
}
