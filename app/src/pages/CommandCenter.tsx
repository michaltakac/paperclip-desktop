// "World domination" command center: a JARVIS-style HUD over a live 3D globe,
// wired to real Paperclip data. Panels are draggable + toggleable via the dock.

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import "../command/hud.css";
import { api } from "../lib/api";
import { useAsync } from "../lib/useAsync";
import type { ActivityEvent, Agent, Company, CostSummary, DashboardSummary } from "../types";
import { CoreGlobe, type GlobeAgent } from "../command/CoreGlobe";
import { HudPanel } from "../command/HudPanel";
import { HudDock } from "../command/HudDock";
import {
  ActivityPanel,
  AgentRosterPanel,
  BudgetPanel,
  SystemCorePanel,
  TaskPanel,
} from "../command/panels";
import { THEME_HEX, usePanelLayout, type PanelDef } from "../command/usePanelLayout";

const PANEL_DEFS: PanelDef[] = [
  { id: "system", title: "System Core", width: 252, defaultXr: 0.02, defaultYr: 0.06 },
  { id: "agents", title: "Agent Roster", width: 292, defaultXr: 0.02, defaultYr: 0.46 },
  { id: "budget", title: "Budget Reactor", width: 250, defaultXr: 0.77, defaultYr: 0.06 },
  { id: "tasks", title: "Task Pipeline", width: 250, defaultXr: 0.77, defaultYr: 0.5 },
  { id: "activity", title: "Live Telemetry", width: 384, defaultXr: 0.33, defaultYr: 0.66 },
];

export function CommandCenter({ companyId }: { companyId: string }) {
  const company = useAsync<Company>(() => api.company(companyId), [companyId]);
  const agents = useAsync<Agent[]>(() => api.agents(companyId), [companyId]);
  const dashboard = useAsync<DashboardSummary>(() => api.dashboard(companyId), [companyId]);
  const costs = useAsync<CostSummary>(() => api.costSummary(companyId), [companyId]);
  const activity = useAsync<ActivityEvent[]>(() => api.activity(companyId, 30), [companyId]);

  const { panels, theme, setPosition, toggle, reset, cycleTheme } = usePanelLayout(PANEL_DEFS);

  const stageRef = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setStage({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setStage({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  // Stable node list for the globe (only changes when an agent id/status changes).
  const agentList = agents.data ?? [];
  const globeSignature = agentList.map((a) => `${a.id}:${a.status}`).join("|");
  const globeAgents = useMemo<GlobeAgent[]>(
    () => agentList.map((a) => ({ id: a.id, status: a.status })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [globeSignature],
  );

  const runningCount = agentList.filter((a) => a.status === "running").length;
  const budgets = dashboard.data?.budgets;

  const content: Record<string, ReactNode> = {
    system: (
      <SystemCorePanel
        company={company.data}
        agentTotal={agentList.length}
        runningCount={runningCount}
        incidents={budgets?.activeIncidents ?? 0}
        approvals={dashboard.data?.pendingApprovals ?? 0}
      />
    ),
    agents: <AgentRosterPanel agents={agentList} />,
    budget: (
      <BudgetPanel
        spendCents={costs.data?.spendCents ?? 0}
        budgetCents={costs.data?.budgetCents ?? 0}
        percent={costs.data?.utilizationPercent ?? 0}
      />
    ),
    tasks: <TaskPanel tasks={dashboard.data?.tasks ?? { open: 0, inProgress: 0, blocked: 0, done: 0 }} />,
    activity: <ActivityPanel events={activity.data ?? []} />,
  };

  const booting = company.loading && !company.data;

  return (
    <div className="hud" data-theme={theme} ref={stageRef}>
      <div className="hud__bg" />
      <div className="hud__frame" />
      <div className="hud__heading">
        <span className="hud__heading-tag">SYSTEM COMMAND</span>
        <span className="hud__heading-sub">{company.data?.name ?? "Connecting…"}</span>
      </div>

      <div className="hud-core">
        <CoreGlobe agents={globeAgents} colorHex={THEME_HEX[theme]} />
        <div className="hud-core__reticle" />
      </div>

      {booting && <div className="hud-boot">INITIALIZING COMMAND GRID…</div>}

      {stage.w > 0 &&
        PANEL_DEFS.filter((def) => panels[def.id]?.visible).map((def) => {
          const state = panels[def.id];
          const x = Math.max(0, Math.min(state.xr * stage.w, stage.w - def.width));
          const y = Math.max(0, Math.min(state.yr * stage.h, stage.h - 44));
          return (
            <HudPanel
              key={def.id}
              title={def.title}
              x={x}
              y={y}
              width={def.width}
              boundsRef={stageRef}
              onClose={() => toggle(def.id)}
              onMove={(nx, ny) => setPosition(def.id, nx / stage.w, ny / stage.h)}
            >
              {content[def.id]}
            </HudPanel>
          );
        })}

      <HudDock
        defs={PANEL_DEFS}
        panels={panels}
        theme={theme}
        onToggle={toggle}
        onCycleTheme={cycleTheme}
        onReset={reset}
      />
    </div>
  );
}
