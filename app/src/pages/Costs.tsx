import { Fragment, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import { api } from "../lib/api";
import { useAsync } from "../lib/useAsync";
import { formatCents, formatCompact, formatNumber, formatPercent } from "../lib/format";
import { agentStatusColor, colorForId } from "../lib/status";
import { analyzeBilling, rollupWindows, type UsageRow } from "../lib/costAnalysis";
import { Avatar, Card, Empty, Loading, Pill, StatCard } from "../components/ui";
import { IconBolt, IconChevron } from "../components/icons";
import type {
  CostByAgent,
  CostByAgentModel,
  CostByProject,
  CostByProviderModel,
  CostSummary,
  CostWindowSpendRow,
} from "../types";

type GroupBy = "agent" | "model" | "provider";

const C_UNCACHED = "#7c5cff";
const C_CACHED = "#00d3a7";
const C_OUTPUT = "#5aa9ff";
const C_API = "#f5b454";
const C_SUB = "#2dd4a7";

export function Costs({ companyId }: { companyId: string }) {
  const summary = useAsync<CostSummary>(() => api.costSummary(companyId), [companyId]);
  const byAgent = useAsync<CostByAgent[]>(() => api.costByAgent(companyId), [companyId]);
  const byProject = useAsync<CostByProject[]>(() => api.costByProject(companyId), [companyId]);
  // Optional endpoints — degrade gracefully if a server version lacks them.
  const byProvider = useAsync<CostByProviderModel[]>(
    () => api.costByProvider(companyId).catch(() => []),
    [companyId],
  );
  const byAgentModel = useAsync<CostByAgentModel[]>(
    () => api.costByAgentModel(companyId).catch(() => []),
    [companyId],
  );
  const windowSpend = useAsync<CostWindowSpendRow[]>(
    () => api.costWindowSpend(companyId).catch(() => []),
    [companyId],
  );

  const [groupBy, setGroupBy] = useState<GroupBy>("agent");
  const [expanded, setExpanded] = useState<string | null>(null);

  const agents = useMemo(
    () => (byAgent.data ?? []).slice().sort((a, b) => b.costCents - a.costCents),
    [byAgent.data],
  );
  const projects = useMemo(
    () => (byProject.data ?? []).slice().sort((a, b) => b.costCents - a.costCents),
    [byProject.data],
  );

  // Source rows for the billing-leverage analysis: prefer provider-level rows
  // (real billingType split per model), fall back to per-agent-model rows.
  const usageRows: UsageRow[] = useMemo(() => {
    const provider = byProvider.data ?? [];
    if (provider.length > 0) {
      return provider.map((r) => ({
        model: r.model,
        billingType: r.billingType,
        costCents: r.costCents,
        inputTokens: r.inputTokens,
        cachedInputTokens: r.cachedInputTokens,
        outputTokens: r.outputTokens,
      }));
    }
    return (byAgentModel.data ?? []).map((r) => ({
      model: r.model,
      billingType: r.billingType,
      costCents: r.costCents,
      inputTokens: r.inputTokens,
      cachedInputTokens: r.cachedInputTokens,
      outputTokens: r.outputTokens,
    }));
  }, [byProvider.data, byAgentModel.data]);

  const billing = useMemo(() => analyzeBilling(usageRows), [usageRows]);
  const windows = useMemo(() => rollupWindows(windowSpend.data ?? []), [windowSpend.data]);

  const agentModelsById = useMemo(() => {
    const map = new Map<string, CostByAgentModel[]>();
    for (const row of byAgentModel.data ?? []) {
      const list = map.get(row.agentId) ?? [];
      list.push(row);
      map.set(row.agentId, list);
    }
    return map;
  }, [byAgentModel.data]);

  const composition = useMemo(
    () => buildComposition(groupBy, agents, usageRows),
    [groupBy, agents, usageRows],
  );

  const scatter = useMemo(
    () =>
      agents
        .filter((a) => a.inputTokens + a.outputTokens > 0 || a.costCents > 0)
        .map((a) => ({
          name: a.agentName ?? a.agentId.slice(0, 6),
          tokens: a.inputTokens + a.outputTokens,
          cost: a.costCents / 100,
          runs: (a.apiRunCount ?? 0) + (a.subscriptionRunCount ?? 0),
          status: a.agentStatus ?? "idle",
          subShare:
            a.inputTokens + a.outputTokens > 0
              ? ((a.subscriptionInputTokens ?? 0) + (a.subscriptionOutputTokens ?? 0)) /
                (a.inputTokens + a.outputTokens)
              : 0,
          id: a.agentId,
        })),
    [agents],
  );

  if (summary.loading && !summary.data && byAgent.loading) {
    return <Loading label="Loading cost intelligence…" />;
  }

  const s = summary.data;
  const util = s?.utilizationPercent ?? 0;
  const cacheRatio =
    billing.totalInputTokens > 0 ? (billing.cachedInputTokens / billing.totalInputTokens) * 100 : 0;
  const totalTokens = billing.apiTokens + billing.subscriptionTokens;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* Headline value cards */}
      <div className="grid cols-4">
        <StatCard
          label="Total value delivered"
          value={formatCents(billing.totalValueCents)}
          sub="paid + subscription (est.)"
          dotColor="#7c5cff"
        />
        <StatCard
          label="Paid via API"
          value={formatCents(billing.paidApiCents)}
          sub={s?.budgetCents ? `of ${formatCents(s.budgetCents)} budget` : "metered spend"}
          accent={util >= 100 ? "#ff6b6b" : util >= 80 ? "#f5b454" : undefined}
          dotColor={C_API}
        />
        <StatCard
          label="Saved via subscription"
          value={formatCents(billing.subscriptionValueCents)}
          sub={
            <Pill variant="good" dot>
              {formatPercent(billing.savingsPercent)} of value
            </Pill>
          }
          dotColor={C_SUB}
        />
        <StatCard
          label="Cache savings (est.)"
          value={formatCents(billing.cacheSavingsCents)}
          sub={`${formatPercent(cacheRatio)} of input cached`}
          dotColor="#00d3a7"
        />
      </div>

      {/* Subscription leverage hero */}
      <div className="grid" style={{ gridTemplateColumns: "1.8fr 1fr" }}>
        <Card
          title="Subscription leverage"
          hint="What you'd pay on metered API vs. what you actually pay"
          className="card--pad-lg"
        >
          <LeverageBar billing={billing} />
        </Card>
        <Card title="Token mix" hint={`${formatCompact(totalTokens)} tokens`}>
          <TokenMix
            apiTokens={billing.apiTokens}
            subTokens={billing.subscriptionTokens}
            cacheRatio={cacheRatio}
          />
        </Card>
      </div>

      {/* Rolling spend velocity */}
      {windows.length > 0 && (
        <Card title="Spend velocity" hint="Rolling-window metered API spend">
          <div className="grid" style={{ gridTemplateColumns: `repeat(${windows.length}, 1fr)` }}>
            {windows.map((w) => (
              <div key={w.label} style={{ background: "var(--panel-2)", borderRadius: 10, padding: "13px 15px" }}>
                <div className="faint" style={{ fontSize: 11 }}>
                  last {w.label}
                </div>
                <div style={{ fontSize: 20, fontWeight: 680, marginTop: 4 }}>
                  {formatCents(w.costCents)}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Token composition explorer */}
      <Card
        title="Token & spend explorer"
        hint="Input (uncached) · cached · output"
        action={
          <div className="tabbar">
            {(["agent", "model", "provider"] as GroupBy[]).map((g) => (
              <button
                key={g}
                className={`tabbar__tab ${groupBy === g ? "active" : ""}`}
                onClick={() => setGroupBy(g)}
              >
                {g === "agent" ? "By agent" : g === "model" ? "By model" : "By provider"}
              </button>
            ))}
          </div>
        }
      >
        {composition.length === 0 ? (
          <Empty title="No token usage yet">Usage appears here once agents run heartbeats.</Empty>
        ) : (
          <div style={{ height: Math.max(240, composition.length * 34 + 60) }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                layout="vertical"
                data={composition}
                margin={{ top: 4, right: 18, bottom: 0, left: 8 }}
                barCategoryGap={10}
              >
                <CartesianGrid horizontal={false} stroke="#1a1a26" />
                <XAxis
                  type="number"
                  tick={{ fill: "#62626f", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => formatCompact(v as number)}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={130}
                  tick={{ fill: "#9a9aae", fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip cursor={{ fill: "rgba(255,255,255,0.03)" }} content={<TokenTip />} />
                <Legend
                  iconType="circle"
                  wrapperStyle={{ fontSize: 12, color: "#9a9aae" }}
                  formatter={(v) => <span style={{ color: "#9a9aae" }}>{v}</span>}
                />
                <Bar dataKey="uncached" stackId="t" name="Input" fill={C_UNCACHED} radius={[4, 0, 0, 4]} maxBarSize={26} />
                <Bar dataKey="cached" stackId="t" name="Cached" fill={C_CACHED} maxBarSize={26} />
                <Bar dataKey="output" stackId="t" name="Output" fill={C_OUTPUT} radius={[0, 4, 4, 0]} maxBarSize={26} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </Card>

      {/* Efficiency scatter */}
      <div className="grid cols-2">
        <Card title="Agent efficiency" hint="Tokens vs. spend — bubble size = heartbeat runs">
          {scatter.length === 0 ? (
            <Empty title="No data" />
          ) : (
            <div style={{ height: 300 }}>
              <ResponsiveContainer width="100%" height="100%">
                <ScatterChart margin={{ top: 12, right: 18, bottom: 18, left: 4 }}>
                  <CartesianGrid stroke="#1a1a26" />
                  <XAxis
                    type="number"
                    dataKey="tokens"
                    name="Tokens"
                    tick={{ fill: "#62626f", fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => formatCompact(v as number)}
                  >
                  </XAxis>
                  <YAxis
                    type="number"
                    dataKey="cost"
                    name="Cost"
                    tick={{ fill: "#62626f", fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => `$${v}`}
                    width={46}
                  />
                  <ZAxis type="number" dataKey="runs" range={[60, 520]} name="Runs" />
                  <Tooltip cursor={{ strokeDasharray: "3 3" }} content={<ScatterTip />} />
                  <Scatter data={scatter}>
                    {scatter.map((d) => (
                      <Cell
                        key={d.id}
                        fill={d.subShare > 0.5 ? C_SUB : agentStatusColor(d.status)}
                        fillOpacity={0.7}
                      />
                    ))}
                  </Scatter>
                </ScatterChart>
              </ResponsiveContainer>
            </div>
          )}
          <div className="legend">
            <div className="legend__item">
              <span className="stat__dot" style={{ background: C_SUB, width: 9, height: 9 }} />
              Mostly subscription
            </div>
            <div className="legend__item">
              <span className="stat__dot" style={{ background: "#5aa9ff", width: 9, height: 9 }} />
              Mostly metered API
            </div>
          </div>
        </Card>

        <Card title="Cost by project" hint={`${projects.length} projects`}>
          {projects.length === 0 ? (
            <Empty title="No project spend" />
          ) : (
            <div style={{ height: 300, overflowY: "auto" }}>
              {projects.slice(0, 12).map((p) => {
                const max = projects[0]?.costCents || 1;
                const pct = Math.max(2, Math.round((p.costCents / max) * 100));
                return (
                  <div key={p.projectId ?? "none"} className="barrow">
                    <div className="barrow__label">{p.projectName ?? "Unassigned"}</div>
                    <div className="barrow__track">
                      <div className="barrow__fill" style={{ width: `${pct}%` }} />
                    </div>
                    <div className="barrow__value">{formatCents(p.costCents)}</div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>

      {/* Detailed, drill-down table */}
      <Card title="Agent spend detail" hint="Click a row to break down by model">
        {agents.length === 0 ? (
          <Empty title="No data" />
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="table">
              <thead>
                <tr>
                  <th>Agent</th>
                  <th>Status</th>
                  <th className="num">Paid</th>
                  <th className="num">Sub. share</th>
                  <th className="num">Cache</th>
                  <th className="num">Tokens</th>
                  <th className="num">Runs</th>
                  <th style={{ width: 24 }} />
                </tr>
              </thead>
              <tbody>
                {agents.map((a) => {
                  const tokens = a.inputTokens + a.outputTokens;
                  const subTokens =
                    (a.subscriptionInputTokens ?? 0) + (a.subscriptionOutputTokens ?? 0);
                  const subShare = tokens > 0 ? (subTokens / tokens) * 100 : 0;
                  const cachePct =
                    a.inputTokens > 0 ? (a.cachedInputTokens / a.inputTokens) * 100 : 0;
                  const runs = (a.apiRunCount ?? 0) + (a.subscriptionRunCount ?? 0);
                  const isOpen = expanded === a.agentId;
                  const models = agentModelsById.get(a.agentId) ?? [];
                  return (
                    <Fragment key={a.agentId}>
                      <tr
                        style={{ cursor: models.length ? "pointer" : "default" }}
                        onClick={() => models.length && setExpanded(isOpen ? null : a.agentId)}
                      >
                        <td>
                          <div className="row" style={{ gap: 9 }}>
                            <Avatar name={a.agentName ?? "?"} color={colorForId(a.agentId)} size={22} />
                            {a.agentName ?? a.agentId.slice(0, 8)}
                          </div>
                        </td>
                        <td>
                          <span className="pill pill--muted" style={{ color: agentStatusColor(a.agentStatus ?? "idle") }}>
                            {a.agentStatus ?? "—"}
                          </span>
                        </td>
                        <td className="num">{formatCents(a.costCents)}</td>
                        <td className="num">
                          <SubBar pct={subShare} />
                        </td>
                        <td className="num">{formatPercent(cachePct)}</td>
                        <td className="num">{formatCompact(tokens)}</td>
                        <td className="num">{formatNumber(runs)}</td>
                        <td className="num">
                          {models.length > 0 && (
                            <IconChevron
                              size={15}
                              className=""
                            />
                          )}
                        </td>
                      </tr>
                      {isOpen &&
                        models
                          .slice()
                          .sort((m1, m2) => m2.costCents - m1.costCents)
                          .map((m, i) => (
                            <tr key={`${a.agentId}-${i}`} style={{ background: "var(--bg-elev)" }}>
                              <td style={{ paddingLeft: 42 }} className="faint">
                                {m.model}
                              </td>
                              <td>
                                <span className={`pill ${m.billingType === "subscription" ? "pill--good" : "pill--warn"}`}>
                                  {m.billingType}
                                </span>
                              </td>
                              <td className="num">{formatCents(m.costCents)}</td>
                              <td className="num faint">{m.provider}</td>
                              <td className="num faint">{formatPercent(m.inputTokens > 0 ? (m.cachedInputTokens / m.inputTokens) * 100 : 0)}</td>
                              <td className="num">{formatCompact(m.inputTokens + m.outputTokens)}</td>
                              <td className="num">—</td>
                              <td />
                            </tr>
                          ))}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {billing.hasEstimatedPricing && (
        <div className="row faint" style={{ fontSize: 11.5, gap: 7, padding: "0 2px" }}>
          <IconBolt size={13} />
          Subscription value and cache savings are estimates based on public list prices; models
          without a known price fall back to your instance's blended API rate.
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function LeverageBar({ billing }: { billing: ReturnType<typeof analyzeBilling> }) {
  const total = billing.totalValueCents || 1;
  const paidPct = (billing.paidApiCents / total) * 100;
  const savedPct = (billing.subscriptionValueCents / total) * 100;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, paddingTop: 6 }}>
      <div className="spread" style={{ alignItems: "flex-end" }}>
        <div>
          <div className="faint" style={{ fontSize: 12 }}>
            You actually pay
          </div>
          <div style={{ fontSize: 30, fontWeight: 700, letterSpacing: "-0.03em" }}>
            {formatCents(billing.paidApiCents)}
          </div>
        </div>
        <div style={{ textAlign: "right" }}>
          <div className="faint" style={{ fontSize: 12 }}>
            API-equivalent value
          </div>
          <div style={{ fontSize: 20, fontWeight: 650, color: "var(--text-dim)" }}>
            {formatCents(billing.totalValueCents)}
          </div>
        </div>
      </div>

      <div>
        <div
          style={{
            display: "flex",
            height: 30,
            borderRadius: 9,
            overflow: "hidden",
            border: "1px solid var(--border)",
          }}
        >
          <div
            style={{ width: `${Math.max(2, paidPct)}%`, background: C_API }}
            title={`Paid via API: ${formatCents(billing.paidApiCents)}`}
          />
          <div
            style={{ width: `${Math.max(2, savedPct)}%`, background: C_SUB }}
            title={`Saved via subscription: ${formatCents(billing.subscriptionValueCents)}`}
          />
        </div>
        <div className="spread" style={{ marginTop: 9 }}>
          <span className="legend__item" style={{ fontSize: 12 }}>
            <span className="stat__dot" style={{ background: C_API, width: 9, height: 9 }} />
            Paid API · {formatPercent(paidPct)}
          </span>
          <span className="legend__item" style={{ fontSize: 12 }}>
            <span className="stat__dot" style={{ background: C_SUB, width: 9, height: 9 }} />
            Subscription · {formatPercent(savedPct)}
          </span>
        </div>
      </div>

      <div
        style={{
          background: "rgba(45,212,167,0.08)",
          border: "1px solid rgba(45,212,167,0.2)",
          borderRadius: 10,
          padding: "11px 13px",
          display: "flex",
          alignItems: "center",
          gap: 10,
        }}
      >
        <IconBolt size={16} className="" />
        <span style={{ fontSize: 13 }}>
          Subscriptions absorbed{" "}
          <b style={{ color: C_SUB }}>{formatCents(billing.subscriptionValueCents)}</b> of
          metered-equivalent usage — a <b>{formatPercent(billing.savingsPercent)}</b> effective
          discount.
        </span>
      </div>
    </div>
  );
}

function TokenMix({
  apiTokens,
  subTokens,
  cacheRatio,
}: {
  apiTokens: number;
  subTokens: number;
  cacheRatio: number;
}) {
  const total = apiTokens + subTokens || 1;
  const subPct = (subTokens / total) * 100;
  const apiPct = (apiTokens / total) * 100;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, paddingTop: 2 }}>
      <Ring subPct={subPct} />
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <MixRow color={C_SUB} label="Subscription tokens" value={formatCompact(subTokens)} pct={subPct} />
        <MixRow color={C_API} label="Metered API tokens" value={formatCompact(apiTokens)} pct={apiPct} />
      </div>
      <div className="row faint" style={{ fontSize: 12, gap: 7 }}>
        <span className="stat__dot" style={{ background: C_CACHED, width: 8, height: 8 }} />
        {formatPercent(cacheRatio)} of input served from cache
      </div>
    </div>
  );
}

function Ring({ subPct }: { subPct: number }) {
  const r = 52;
  const circ = 2 * Math.PI * r;
  const sub = (subPct / 100) * circ;
  return (
    <div style={{ position: "relative", height: 132, display: "grid", placeItems: "center" }}>
      <svg width="132" height="132" viewBox="0 0 132 132">
        <circle cx="66" cy="66" r={r} fill="none" stroke={C_API} strokeWidth="14" />
        <circle
          cx="66"
          cy="66"
          r={r}
          fill="none"
          stroke={C_SUB}
          strokeWidth="14"
          strokeDasharray={`${sub} ${circ - sub}`}
          strokeDashoffset={circ / 4}
          transform="rotate(-90 66 66)"
          strokeLinecap="round"
        />
      </svg>
      <div className="donut-center">
        <div style={{ textAlign: "center" }}>
          <b>{formatPercent(subPct)}</b>
          <span>subscription</span>
        </div>
      </div>
    </div>
  );
}

function MixRow({ color, label, value, pct }: { color: string; label: string; value: string; pct: number }) {
  return (
    <div className="spread">
      <span className="legend__item" style={{ fontSize: 12.5 }}>
        <span className="stat__dot" style={{ background: color, width: 9, height: 9 }} />
        {label}
      </span>
      <span style={{ fontSize: 12.5, fontVariantNumeric: "tabular-nums" }}>
        {value} <span className="faint">· {formatPercent(pct)}</span>
      </span>
    </div>
  );
}

function SubBar({ pct }: { pct: number }) {
  return (
    <div className="row" style={{ gap: 8, justifyContent: "flex-end" }}>
      <div style={{ width: 56, height: 6, borderRadius: 999, background: "var(--panel-2)", overflow: "hidden" }}>
        <div style={{ width: `${Math.min(100, pct)}%`, height: "100%", background: C_SUB }} />
      </div>
      <span style={{ fontVariantNumeric: "tabular-nums", minWidth: 34 }}>{formatPercent(pct)}</span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Helpers + tooltips
// ---------------------------------------------------------------------------

interface CompositionRow {
  name: string;
  uncached: number;
  cached: number;
  output: number;
  id: string;
}

function buildComposition(groupBy: GroupBy, agents: CostByAgent[], usageRows: UsageRow[]): CompositionRow[] {
  if (groupBy === "agent") {
    return agents
      .filter((a) => a.inputTokens + a.outputTokens > 0)
      .slice(0, 12)
      .map((a) => ({
        name: a.agentName ?? a.agentId.slice(0, 6),
        uncached: Math.max(0, a.inputTokens - a.cachedInputTokens),
        cached: a.cachedInputTokens,
        output: a.outputTokens,
        id: a.agentId,
      }));
  }

  const key = (r: UsageRow) => (groupBy === "model" ? r.model : r.model.split("/")[0] || r.model);
  // For provider grouping we don't have provider on UsageRow, approximate via model prefix;
  // model grouping uses the model name directly.
  const map = new Map<string, CompositionRow>();
  for (const r of usageRows) {
    const name = groupBy === "model" ? r.model : key(r);
    const row = map.get(name) ?? { name, uncached: 0, cached: 0, output: 0, id: name };
    row.uncached += Math.max(0, r.inputTokens - r.cachedInputTokens);
    row.cached += r.cachedInputTokens;
    row.output += r.outputTokens;
    map.set(name, row);
  }
  return Array.from(map.values())
    .sort((a, b) => b.uncached + b.cached + b.output - (a.uncached + a.cached + a.output))
    .slice(0, 12);
}

interface BarTipPayload {
  name?: string;
  value?: number;
  color?: string;
  payload?: CompositionRow;
}
function TokenTip({ active, payload, label }: { active?: boolean; payload?: BarTipPayload[]; label?: string }) {
  if (!active || !payload || payload.length === 0) return null;
  const total = payload.reduce((acc, p) => acc + (p.value ?? 0), 0);
  return (
    <div
      style={{
        background: "var(--panel-2)",
        border: "1px solid var(--border)",
        borderRadius: 10,
        padding: "10px 12px",
        fontSize: 12,
        boxShadow: "var(--shadow)",
      }}
    >
      <div style={{ fontWeight: 650, marginBottom: 6 }}>{label}</div>
      {payload.map((p, i) => (
        <div key={i} className="row" style={{ gap: 7 }}>
          <span className="stat__dot" style={{ background: p.color, width: 8, height: 8 }} />
          <span className="muted">{p.name}</span>
          <b style={{ marginLeft: "auto" }}>{formatCompact(p.value ?? 0)}</b>
        </div>
      ))}
      <div className="row" style={{ gap: 7, marginTop: 6, paddingTop: 6, borderTop: "1px solid var(--border)" }}>
        <span className="faint">Total</span>
        <b style={{ marginLeft: "auto" }}>{formatCompact(total)}</b>
      </div>
    </div>
  );
}

interface ScatterDatum {
  name: string;
  tokens: number;
  cost: number;
  runs: number;
  subShare: number;
}
function ScatterTip({ active, payload }: { active?: boolean; payload?: { payload?: ScatterDatum }[] }) {
  if (!active || !payload || payload.length === 0) return null;
  const d = payload[0].payload;
  if (!d) return null;
  return (
    <div
      style={{
        background: "var(--panel-2)",
        border: "1px solid var(--border)",
        borderRadius: 10,
        padding: "10px 12px",
        fontSize: 12,
        boxShadow: "var(--shadow)",
      }}
    >
      <div style={{ fontWeight: 650, marginBottom: 5 }}>{d.name}</div>
      <Line label="Tokens" value={formatCompact(d.tokens)} />
      <Line label="Cost" value={formatCents(d.cost * 100)} />
      <Line label="Runs" value={formatNumber(d.runs)} />
      <Line label="Subscription" value={formatPercent(d.subShare * 100)} />
    </div>
  );
}
function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="row" style={{ gap: 12 }}>
      <span className="muted">{label}</span>
      <b style={{ marginLeft: "auto" }}>{value}</b>
    </div>
  );
}
