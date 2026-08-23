// Typed wrapper around the window.pcapi bridge (preload -> main process proxy).

import type {
  ActivityEvent,
  Agent,
  AuthSession,
  Company,
  CostByAgent,
  CostByAgentModel,
  CostByProject,
  CostByProviderModel,
  CostSummary,
  CostWindowSpendRow,
  DashboardSummary,
  Issue,
  OrgNode,
  PreflightResult,
} from "../types";

interface ProxyResponse<T = unknown> {
  ok: boolean;
  status: number;
  data: T;
  error?: string;
}

interface PcApi {
  connect: (remoteUrl: string) => Promise<{
    ok: boolean;
    result?: PreflightResult;
    origin?: string;
    url?: string;
    reason?: string;
    detail?: string;
  }>;
  current: () => Promise<{ origin: string; url: string } | null>;
  session: () => Promise<{ connected: boolean; session: AuthSession | null; error?: string }>;
  signIn: (creds: { email: string; password: string }) => Promise<ProxyResponse>;
  signOut: () => Promise<ProxyResponse>;
  request: <T = unknown>(req: {
    path: string;
    method?: string;
    query?: Record<string, string | number | undefined>;
    body?: unknown;
  }) => Promise<ProxyResponse<T>>;
  openExternal: (url: string) => Promise<void>;
  focusMain: () => Promise<void>;
  hideTray: () => Promise<void>;
}

declare global {
  interface Window {
    pcapi: PcApi;
  }
}

export const bridge = (): PcApi => {
  if (!window.pcapi) {
    throw new Error("pcapi bridge unavailable (preload not loaded).");
  }
  return window.pcapi;
};

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function get<T>(
  path: string,
  query?: Record<string, string | number | undefined>,
): Promise<T> {
  const res = await bridge().request<T>({ path, method: "GET", query });
  if (!res.ok) {
    throw new ApiError(res.error ?? `Request failed (${res.status})`, res.status);
  }
  return res.data;
}

export const api = {
  // Connection + auth
  connect: (url: string) => bridge().connect(url),
  current: () => bridge().current(),
  session: () => bridge().session(),
  signIn: (creds: { email: string; password: string }) => bridge().signIn(creds),
  signOut: () => bridge().signOut(),
  openExternal: (url: string) => bridge().openExternal(url),
  focusMain: () => bridge().focusMain(),
  hideTray: () => bridge().hideTray(),

  // Companies
  companies: () => get<Company[]>("/companies"),
  company: (companyId: string) => get<Company>(`/companies/${companyId}`),

  // Dashboard
  dashboard: (companyId: string) => get<DashboardSummary>(`/companies/${companyId}/dashboard`),

  // Costs
  costSummary: (companyId: string) => get<CostSummary>(`/companies/${companyId}/costs/summary`),
  costByAgent: (companyId: string) => get<CostByAgent[]>(`/companies/${companyId}/costs/by-agent`),
  costByProject: (companyId: string) =>
    get<CostByProject[]>(`/companies/${companyId}/costs/by-project`),
  costByProvider: (companyId: string) =>
    get<CostByProviderModel[]>(`/companies/${companyId}/costs/by-provider`),
  costByAgentModel: (companyId: string) =>
    get<CostByAgentModel[]>(`/companies/${companyId}/costs/by-agent-model`),
  costWindowSpend: (companyId: string) =>
    get<CostWindowSpendRow[]>(`/companies/${companyId}/costs/window-spend`),

  // Agents + org
  agents: (companyId: string) => get<Agent[]>(`/companies/${companyId}/agents`),
  org: (companyId: string) => get<OrgNode[]>(`/companies/${companyId}/org`),

  // Issues
  issues: (companyId: string, query?: Record<string, string>) =>
    get<Issue[]>(`/companies/${companyId}/issues`, query),

  // Activity
  activity: (companyId: string, limit = 50) =>
    get<ActivityEvent[]>(`/companies/${companyId}/activity`, { limit }),
};
