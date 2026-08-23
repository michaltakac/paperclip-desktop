// Content for each HUD panel. Presentational only — data is loaded by the page.

import { useEffect, useState } from "react";
import { ActivityFeed } from "../components/ActivityFeed";
import { formatCents, formatCompact, titleCase } from "../lib/format";
import { agentStatusColor } from "../lib/status";
import type { ActivityEvent, Agent, Company, DashboardSummary } from "../types";

/* ------------------------------- primitives ------------------------------- */

function Readout({ label, value, accent }: { label: string; value: string; accent?: string }) {
  return (
    <div className="ro">
      <span className="ro__k">{label}</span>
      <span className="ro__v" style={accent ? { color: accent } : undefined}>
        {value}
      </span>
    </div>
  );
}

function StatBar({ label, value, max, color }: { label: string; value: number; max: number; color: string }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className="sb">
      <div className="sb__head">
        <span>{label}</span>
        <b>{value}</b>
      </div>
      <div className="sb__track">
        <span className="sb__fill" style={{ width: `${pct}%`, background: color }} />
      </div>
    </div>
  );
}

function RingGauge({ percent, label, sub }: { percent: number; label: string; sub: string }) {
  const r = 46;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, percent));
  const stroke = percent >= 100 ? "var(--hud-bad)" : percent >= 80 ? "var(--hud-warn)" : "var(--hud)";
  return (
    <div className="ring">
      <svg viewBox="0 0 120 120" width="120" height="120">
        <circle cx="60" cy="60" r={r} className="ring__bg" />
        <circle
          cx="60"
          cy="60"
          r={r}
          className="ring__fg"
          stroke={stroke}
          strokeDasharray={c}
          strokeDashoffset={c - (clamped / 100) * c}
          transform="rotate(-90 60 60)"
        />
      </svg>
      <div className="ring__center">
        <strong style={{ color: stroke }}>{Math.round(percent)}%</strong>
        <span>{label}</span>
      </div>
      <div className="ring__sub">{sub}</div>
    </div>
  );
}

/* --------------------------------- panels --------------------------------- */

export function SystemCorePanel({
  company,
  agentTotal,
  runningCount,
  incidents,
  approvals,
}: {
  company: Company | null;
  agentTotal: number;
  runningCount: number;
  incidents: number;
  approvals: number;
}) {
  const [clock, setClock] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  const alert = incidents + approvals > 0;
  return (
    <div className="panel-stack">
      <div className="sys-status">
        <span className={`sys-dot ${alert ? "warn" : "ok"}`} />
        {alert ? "ATTENTION REQUIRED" : "ALL SYSTEMS NOMINAL"}
      </div>
      <Readout label="ENTITY" value={company?.name ?? "—"} />
      <Readout label="STATUS" value={titleCase(company?.status ?? "unknown")} />
      <Readout label="LOCAL TIME" value={clock.toLocaleTimeString()} accent="var(--hud)" />
      <div className="ro-grid">
        <Readout label="AGENTS" value={String(agentTotal)} />
        <Readout label="RUNNING" value={String(runningCount)} accent="var(--hud-ok)" />
        <Readout label="INCIDENTS" value={String(incidents)} accent={incidents ? "var(--hud-bad)" : undefined} />
        <Readout label="APPROVALS" value={String(approvals)} accent={approvals ? "var(--hud-warn)" : undefined} />
      </div>
    </div>
  );
}

export function AgentRosterPanel({ agents }: { agents: Agent[] }) {
  if (agents.length === 0) return <div className="panel-empty">No agents deployed.</div>;
  const top = [...agents].sort((a, b) => b.spentMonthlyCents - a.spentMonthlyCents);
  return (
    <div className="roster">
      {top.map((a) => (
        <div className="roster__row" key={a.id}>
          <span className="roster__dot" style={{ background: agentStatusColor(a.status) }} />
          <div className="roster__id">
            <b>{a.name}</b>
            <span>{a.title ?? titleCase(a.role)}</span>
          </div>
          <span className="roster__spend">{formatCents(a.spentMonthlyCents)}</span>
        </div>
      ))}
    </div>
  );
}

export function BudgetPanel({ spendCents, budgetCents, percent }: { spendCents: number; budgetCents: number; percent: number }) {
  return (
    <div className="panel-stack">
      <RingGauge
        percent={percent}
        label="OF BUDGET"
        sub={`${formatCents(spendCents)} / ${formatCents(budgetCents)}`}
      />
      <Readout label="SPENT" value={formatCents(spendCents)} accent="var(--hud)" />
      <Readout label="REMAINING" value={formatCents(Math.max(0, budgetCents - spendCents))} accent="var(--hud-ok)" />
    </div>
  );
}

export function TaskPanel({ tasks }: { tasks: DashboardSummary["tasks"] }) {
  const total = tasks.open + tasks.inProgress + tasks.blocked + tasks.done;
  return (
    <div className="panel-stack">
      <div className="task-total">
        <strong>{formatCompact(total)}</strong>
        <span>TOTAL TASKS</span>
      </div>
      <StatBar label="In progress" value={tasks.inProgress} max={total} color="var(--hud)" />
      <StatBar label="Open" value={tasks.open} max={total} color="var(--hud-warn)" />
      <StatBar label="Blocked" value={tasks.blocked} max={total} color="var(--hud-bad)" />
      <StatBar label="Done" value={tasks.done} max={total} color="var(--hud-ok)" />
    </div>
  );
}

export function ActivityPanel({ events }: { events: ActivityEvent[] }) {
  if (events.length === 0) return <div className="panel-empty">No recent activity.</div>;
  return (
    <div className="activity-scroll">
      <ActivityFeed events={events.slice(0, 14)} compact />
    </div>
  );
}
