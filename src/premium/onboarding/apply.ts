// Turn the emitted Agent Companies package into a live Paperclip company.
//
// The CEO-safe package routes (`/api/companies/:id/imports/apply`) are
// company-scoped, so they cannot bootstrap an account that has zero companies -
// which is exactly the state this onboarding replaces. We therefore create the
// entities directly and carry each agent's AGENTS.md across as its managed
// instructions bundle. The markdown package remains the portable artifact.
//
// Only this module talks to Paperclip. The setup graph never does, which is
// what keeps the interviewer out of the org it just designed.

export interface PlannedAgent {
  slug: string;
  name: string;
  role: string;
  title: string;
  reportsTo: string | null;
  capabilities: string;
  skills: string[];
  instructions: string;
}

export interface PlannedTask {
  slug: string;
  title: string;
  summary: string;
  assignee: string;
  priority: "critical" | "high" | "medium" | "low";
}

export interface CompanyPlan {
  companyName: string;
  slug: string;
  description: string;
  teamSlug: string;
  teamName: string;
  projectSlug: string;
  projectName: string;
  projectSummary: string;
  agents: PlannedAgent[];
  tasks: PlannedTask[];
}

export interface CompanyPackage {
  plan: CompanyPlan;
  files: Record<string, string>;
  skills: Array<{ key: string; name: string; installs: number; why: string }>;
}

export interface ProxyResponse<T = unknown> {
  ok: boolean;
  status: number;
  data: T;
  error?: string;
}

export type ApiCall = <T = unknown>(req: {
  path: string;
  method?: string;
  body?: unknown;
}) => Promise<ProxyResponse<T>>;

export interface ApplyResult {
  ok: boolean;
  companyId?: string;
  agentIds: string[];
  warnings: string[];
  error?: string;
}

interface Identified {
  id?: string;
  agent?: { id?: string };
  company?: { id?: string };
  project?: { id?: string };
  issue?: { id?: string };
}

/** Paperclip routes vary in whether they wrap the created entity. */
function idOf(data: unknown): string | undefined {
  if (!data || typeof data !== "object") return undefined;
  const d = data as Identified;
  return d.id ?? d.agent?.id ?? d.company?.id ?? d.project?.id ?? d.issue?.id;
}

/** Any role that smells like the interviewer is dropped before it can be hired. */
const FORBIDDEN_ROLE = /(^|[^a-z])(setup|onboard\w*|interviewer|wizard|langgraph)([^a-z]|$)/i;

// Mirrors the server's agent role enum. Kept here rather than imported because
// this module is the only boundary that has to satisfy the Paperclip contract,
// and an unrecognised role fails the whole create with a validation error.
const PAPERCLIP_ROLES = new Set([
  "ceo",
  "cto",
  "cmo",
  "cfo",
  "security",
  "engineer",
  "designer",
  "pm",
  "qa",
  "devops",
  "researcher",
  "general",
]);

function safeRole(role: string): string {
  const normalized = role.trim().toLowerCase();
  return PAPERCLIP_ROLES.has(normalized) ? normalized : "general";
}

export async function applyPackage(
  call: ApiCall,
  pkg: CompanyPackage,
): Promise<ApplyResult> {
  const warnings: string[] = [];
  const agentIds: string[] = [];
  const plan = pkg.plan;

  const agents = plan.agents.filter(
    (agent) => !FORBIDDEN_ROLE.test(`${agent.role} ${agent.name} ${agent.title}`),
  );
  if (agents.length !== plan.agents.length) {
    warnings.push("Dropped a role that looked like the setup agent.");
  }

  const created = await call<unknown>({
    path: "/companies",
    method: "POST",
    body: { name: plan.companyName, description: plan.description },
  });
  const companyId = idOf(created.data);
  if (!created.ok || !companyId) {
    return {
      ok: false,
      agentIds,
      warnings,
      error: created.error ?? "Could not create the company.",
    };
  }

  // Skills first, so `desiredSkills` on each agent resolves against a populated
  // company library.
  for (const skill of pkg.skills) {
    const res = await call({
      path: `/companies/${companyId}/skills/import`,
      method: "POST",
      body: { source: `https://skills.sh/${skill.key}` },
    });
    if (!res.ok) warnings.push(`Skill ${skill.key} did not install: ${res.error ?? res.status}`);
  }

  // Managers before reports, so `reportsTo` can reference a real agent id.
  const idBySlug = new Map<string, string>();
  const ordered = [...agents].sort((a, b) =>
    a.reportsTo === null ? -1 : b.reportsTo === null ? 1 : 0,
  );

  for (const agent of ordered) {
    const instructionsFile = pkg.files[`agents/${agent.slug}/AGENTS.md`] ?? agent.instructions;
    const managerId = agent.reportsTo ? idBySlug.get(agent.reportsTo) : undefined;

    const res = await call<unknown>({
      path: `/companies/${companyId}/agents`,
      method: "POST",
      body: {
        name: agent.name,
        role: safeRole(agent.role),
        title: agent.title,
        capabilities: agent.capabilities,
        ...(managerId ? { reportsTo: managerId } : {}),
        ...(agent.skills.length ? { desiredSkills: agent.skills } : {}),
        instructionsBundle: { files: { "AGENTS.md": instructionsFile } },
        // New companies wake on demand. A schedule is a decision the operator
        // makes later, not something onboarding turns on for them.
        runtimeConfig: { heartbeat: { enabled: false, wakeOnDemand: true } },
      },
    });

    const agentId = idOf(res.data);
    if (!res.ok || !agentId) {
      warnings.push(`Agent ${agent.name} was not created: ${res.error ?? res.status}`);
      continue;
    }
    idBySlug.set(agent.slug, agentId);
    agentIds.push(agentId);
  }

  let projectId: string | undefined;
  const projectRes = await call<unknown>({
    path: `/companies/${companyId}/projects`,
    method: "POST",
    body: { name: plan.projectName, description: plan.projectSummary },
  });
  if (projectRes.ok) projectId = idOf(projectRes.data);
  else warnings.push(`Starter project was not created: ${projectRes.error ?? projectRes.status}`);

  for (const task of plan.tasks) {
    const assigneeAgentId = idBySlug.get(task.assignee);
    const res = await call({
      path: `/companies/${companyId}/issues`,
      method: "POST",
      body: {
        title: task.title,
        description: task.summary,
        status: "todo",
        priority: task.priority,
        ...(assigneeAgentId ? { assigneeAgentId } : {}),
        ...(projectId ? { projectId } : {}),
      },
    });
    if (!res.ok) warnings.push(`Task "${task.title}" was not created: ${res.error ?? res.status}`);
  }

  return { ok: true, companyId, agentIds, warnings };
}
