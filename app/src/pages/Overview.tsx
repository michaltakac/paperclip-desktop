import { useMemo } from "react";
import {
  Area,
  AreaChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
} from "recharts";
import { api } from "../lib/api";
import { useAsync } from "../lib/useAsync";
import { formatCents, formatNumber, formatPercent } from "../lib/format";
import { utilizationVariant } from "../lib/status";
import { BarRow, Card, Empty, Loading, Pill, StatCard } from "../components/ui";
import { IconAlert, IconBolt } from "../components/icons";
import type { ActivityEvent, DashboardSummary } from "../types";
import { ActivityFeed } from "../components/ActivityFeed";

const AGENT_COLORS: Record<string, string> = {
  running: "#2dd4a7",
  active: "#5aa9ff",
  paused: "#f5b454",
  error: "#ff6b6b",
};
const TASK_COLORS: Record<string, string> = {
  open: "#5aa9ff",
  inProgress: "#7c5cff",
  blocked: "#ff6b6b",
  done: "#2dd4a7",
};

export function Overview({ companyId }: { companyId: string }) {
  const dash = useAsync<DashboardSummary>(() => api.dashboard(companyId), [companyId]);
  const activity = useAsync<ActivityEvent[]>(() => api.activity(companyId, 12), [companyId]);

  if (dash.loading && !dash.data) return <Loading label="Loading dashboard…" />;
  if (dash.error && !dash.data) {
    return (
      <Empty title="Couldn't load the dashboard">
        {dash.error}. The remote may not expose <span className="mono">/dashboard</span> on this
        version.
      </Empty>
    );
  }

  const d = dash.data!;
  const totalAgents = d.agents.active + d.agents.running + d.agents.paused + d.agents.error;
  const totalTasks = d.tasks.open + d.tasks.inProgress + d.tasks.blocked + d.tasks.done;
  const util = d.costs.monthUtilizationPercent ?? 0;

  const agentPie = [
    { key: "running", label: "Running", value: d.agents.running },
    { key: "active", label: "Active", value: d.agents.active },
    { key: "paused", label: "Paused", value: d.agents.paused },
    { key: "error", label: "Error", value: d.agents.error },
  ].filter((s) => s.value > 0);

  const taskBars = [
    { key: "open", label: "Open", value: d.tasks.open },
    { key: "inProgress", label: "In progress", value: d.tasks.inProgress },
    { key: "blocked", label: "Blocked", value: d.tasks.blocked },
    { key: "done", label: "Done", value: d.tasks.done },
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="grid cols-4">
        <StatCard
          label="Spend this month"
          value={formatCents(d.costs.monthSpendCents)}
          sub={
            d.costs.monthBudgetCents > 0
              ? `of ${formatCents(d.costs.monthBudgetCents)} budget`
              : "no budget set"
          }
          dotColor="#7c5cff"
        />
        <StatCard
          label="Budget utilization"
          value={formatPercent(util)}
          sub={
            <Pill variant={utilizationVariant(util)} dot>
              {util >= 100 ? "Over budget" : util >= 80 ? "Approaching limit" : "Healthy"}
            </Pill>
          }
          accent={util >= 100 ? "#ff6b6b" : util >= 80 ? "#f5b454" : undefined}
        />
        <StatCard
          label="Active workforce"
          value={formatNumber(totalAgents)}
          sub={`${d.agents.running} running · ${d.agents.error} in error`}
          dotColor="#2dd4a7"
        />
        <StatCard
          label="Work in flight"
          value={formatNumber(d.tasks.inProgress + d.tasks.open)}
          sub={`${d.tasks.blocked} blocked · ${d.tasks.done} done`}
          dotColor="#5aa9ff"
        />
      </div>

      {(d.pendingApprovals > 0 || d.budgets.pausedAgents > 0 || d.budgets.activeIncidents > 0) && (
        <Card>
          <div className="row" style={{ flexWrap: "wrap", gap: 18 }}>
            <div className="row" style={{ gap: 9 }}>
              <IconAlert className="" size={18} />
              <b style={{ fontSize: 13.5 }}>Needs attention</b>
            </div>
            {d.pendingApprovals > 0 && (
              <Pill variant="warn" dot>
                {d.pendingApprovals} pending approval{d.pendingApprovals > 1 ? "s" : ""}
              </Pill>
            )}
            {d.budgets.pausedAgents > 0 && (
              <Pill variant="bad" dot>
                {d.budgets.pausedAgents} agent{d.budgets.pausedAgents > 1 ? "s" : ""} paused on budget
              </Pill>
            )}
            {d.budgets.activeIncidents > 0 && (
              <Pill variant="bad" dot>
                {d.budgets.activeIncidents} budget incident{d.budgets.activeIncidents > 1 ? "s" : ""}
              </Pill>
            )}
            {d.budgets.pausedProjects > 0 && (
              <Pill variant="warn" dot>
                {d.budgets.pausedProjects} project{d.budgets.pausedProjects > 1 ? "s" : ""} paused
              </Pill>
            )}
          </div>
        </Card>
      )}

      <div className="grid cols-3">
        <Card title="Workforce status" hint={`${totalAgents} agents`}>
          {agentPie.length === 0 ? (
            <Empty title="No agents yet" />
          ) : (
            <div style={{ position: "relative", height: 180 }}>
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={agentPie}
                    dataKey="value"
                    nameKey="label"
                    innerRadius={58}
                    outerRadius={82}
                    paddingAngle={2}
                    stroke="none"
                  >
                    {agentPie.map((s) => (
                      <Cell key={s.key} fill={AGENT_COLORS[s.key]} />
                    ))}
                  </Pie>
                  <Tooltip content={<ChartTip />} />
                </PieChart>
              </ResponsiveContainer>
              <div className="donut-center">
                <div style={{ textAlign: "center" }}>
                  <b>{totalAgents}</b>
                  <span>agents</span>
                </div>
              </div>
            </div>
          )}
          <div className="legend" style={{ justifyContent: "center" }}>
            {agentPie.map((s) => (
              <div className="legend__item" key={s.key}>
                <span
                  className="stat__dot"
                  style={{ background: AGENT_COLORS[s.key], width: 8, height: 8 }}
                />
                {s.label} · {s.value}
              </div>
            ))}
          </div>
        </Card>

        <Card title="Task pipeline" hint={`${totalTasks} total`}>
          <div>
            {taskBars.map((t) => (
              <BarRow
                key={t.key}
                label={t.label}
                value={t.value}
                max={totalTasks}
                display={formatNumber(t.value)}
                color={TASK_COLORS[t.key]}
              />
            ))}
          </div>
        </Card>

        <BudgetGauge summary={d} />
      </div>

      <div className="grid cols-2">
        <Card title="Run activity" hint="Heartbeat outcomes over time">
          <RunActivityChart days={d.runActivity} />
        </Card>

        <Card
          title="Live activity"
          hint="Latest changes"
          action={
            activity.loading ? <span className="spinner" /> : <span className="card__hint">now</span>
          }
        >
          {activity.data && activity.data.length > 0 ? (
            <ActivityFeed events={activity.data} compact />
          ) : (
            <Empty title="No recent activity" />
          )}
        </Card>
      </div>
    </div>
  );
}

function BudgetGauge({ summary }: { summary: DashboardSummary }) {
  const util = Math.min(100, summary.costs.monthUtilizationPercent ?? 0);
  const variant = utilizationVariant(summary.costs.monthUtilizationPercent ?? 0);
  const color = variant === "bad" ? "#ff6b6b" : variant === "warn" ? "#f5b454" : "#2dd4a7";
  const remaining = Math.max(
    0,
    (summary.costs.monthBudgetCents ?? 0) - (summary.costs.monthSpendCents ?? 0),
  );

  return (
    <Card title="Monthly budget" hint="Spend vs. limit">
      <div style={{ display: "flex", flexDirection: "column", gap: 16, paddingTop: 4 }}>
        <div>
          <div className="spread" style={{ marginBottom: 8 }}>
            <span className="muted" style={{ fontSize: 12.5 }}>
              {formatCents(summary.costs.monthSpendCents)} spent
            </span>
            <span className="faint" style={{ fontSize: 12.5 }}>
              {formatCents(summary.costs.monthBudgetCents)}
            </span>
          </div>
          <div className="progress" style={{ height: 12 }}>
            <div
              className="progress__fill"
              style={{ width: `${Math.max(2, util)}%`, background: color }}
            />
          </div>
        </div>
        <div className="grid cols-2" style={{ gap: 10 }}>
          <MiniStat label="Utilization" value={formatPercent(summary.costs.monthUtilizationPercent)} color={color} />
          <MiniStat label="Remaining" value={formatCents(remaining)} />
        </div>
        <div className="row faint" style={{ fontSize: 12, gap: 7 }}>
          <IconBolt size={14} />
          Agents auto-pause at 100% of budget.
        </div>
      </div>
    </Card>
  );
}

function MiniStat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div
      style={{
        background: "var(--panel-2)",
        borderRadius: 10,
        padding: "11px 13px",
      }}
    >
      <div className="faint" style={{ fontSize: 11 }}>
        {label}
      </div>
      <div style={{ fontSize: 18, fontWeight: 680, marginTop: 3, color: color ?? "var(--text)" }}>
        {value}
      </div>
    </div>
  );
}

function RunActivityChart({ days }: { days: DashboardSummary["runActivity"] }) {
  const data = useMemo(
    () =>
      (days ?? []).map((day) => ({
        date: day.date?.slice(5) ?? "",
        succeeded: day.succeeded,
        failed: day.failed,
      })),
    [days],
  );

  if (data.length === 0) return <Empty title="No run history yet" />;

  return (
    <div style={{ height: 200 }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 6, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id="ok" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#2dd4a7" stopOpacity={0.5} />
              <stop offset="100%" stopColor="#2dd4a7" stopOpacity={0} />
            </linearGradient>
            <linearGradient id="bad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ff6b6b" stopOpacity={0.45} />
              <stop offset="100%" stopColor="#ff6b6b" stopOpacity={0} />
            </linearGradient>
          </defs>
          <XAxis
            dataKey="date"
            tick={{ fill: "#62626f", fontSize: 11 }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip content={<ChartTip />} />
          <Area
            type="monotone"
            dataKey="succeeded"
            stroke="#2dd4a7"
            strokeWidth={2}
            fill="url(#ok)"
          />
          <Area type="monotone" dataKey="failed" stroke="#ff6b6b" strokeWidth={2} fill="url(#bad)" />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

// Shared tooltip
interface TipPayload {
  name?: string;
  value?: number | string;
  color?: string;
}
export function ChartTip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: TipPayload[];
  label?: string | number;
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div
      style={{
        background: "var(--panel-2)",
        border: "1px solid var(--border)",
        borderRadius: 10,
        padding: "9px 11px",
        fontSize: 12,
        boxShadow: "var(--shadow)",
      }}
    >
      {label !== undefined && (
        <div className="faint" style={{ marginBottom: 4 }}>
          {label}
        </div>
      )}
      {payload.map((p, i) => (
        <div key={i} className="row" style={{ gap: 7 }}>
          <span
            className="stat__dot"
            style={{ background: p.color, width: 8, height: 8 }}
          />
          <span className="muted" style={{ textTransform: "capitalize" }}>
            {p.name}
          </span>
          <b style={{ marginLeft: "auto" }}>{p.value}</b>
        </div>
      ))}
    </div>
  );
}
