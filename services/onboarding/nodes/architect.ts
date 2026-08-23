// Compile the interview into a portable Agent Companies package.
//
// The model designs the org; rendering is deterministic so frontmatter is
// always valid and the isolation allowlist cannot be talked around. The setup
// interviewer is never part of the output.

import { SystemMessage, HumanMessage } from "@langchain/core/messages";
import { busFor } from "../bus.js";
import { chatJson, chatText } from "../llm.js";
import { toPaperclipRole } from "../roles.js";
import { applyFallbacks, slotText } from "../slots.js";
import type { OnboardingStateType } from "../state.js";
import type {
  CandidateSkill,
  CompanyPackage,
  CompanyPlan,
  PlannedAgent,
  PlannedTask,
  SlotMap,
} from "../types.js";

/** Anything that smells like the interviewer never reaches the company. */
const FORBIDDEN_ROLE = /(^|[^a-z])(setup|onboard\w*|interviewer|wizard|langgraph)([^a-z]|$)/i;

// Structure only. Long-form markdown is written in a separate plain-text pass,
// because markdown inside JSON string fields is where model output breaks.
const STRUCTURE_SYSTEM = `You design small, real AI agent organizations from a founder interview.

Return JSON only, with SHORT single-line string values (no markdown, no newlines, no quote characters):
{
  "companyName": "short name",
  "description": "one sentence on what this company exists to do",
  "teamName": "name of the single delivery team",
  "projectName": "the first project",
  "projectSummary": "one sentence on the first week of work",
  "agents": [
    {"name": "Display Name", "role": "lowercase-role-key", "title": "Job Title", "reportsTo": null, "capabilities": "one line on what this agent owns"}
  ],
  "tasks": [
    {"title": "...", "summary": "what done looks like", "assignee": "lowercase-role-key", "priority": "high"}
  ]
}

Rules:
- Exactly one agent with reportsTo null: the CEO. Every other agent reports to a role key that exists.
- Between 3 and 6 agents total, including the CEO. Only roles the described work actually needs.
- Never create a setup, onboarding, interviewer or wizard agent. That role does not exist in this company.
- Role keys are lowercase-with-hyphens and describe the craft, not a seniority ladder.
- 2 to 4 tasks, all serving the stated first-week outcome, assigned to roles you defined.
- No placeholders, no TODOs, no invented client names.`;

const CHARTER_SYSTEM = `You write the operating instructions for one agent in a small AI company.

Output markdown only - no JSON, no code fences, no preamble. Exactly these sections:

## Role
## How you work
## Where you fit
## Guardrails

200-400 words total. Second person ("You own ..."). Ground it in the operator's real workflow:
name their actual tools, the handoff they described, and the exception that bit them.
Under Guardrails state exactly when to stop and ask the board. No placeholders, no invented clients.`;

interface DraftAgent {
  name?: string;
  role?: string;
  title?: string;
  reportsTo?: string | null;
  capabilities?: string;
  instructions?: string | string[];
}

interface DraftTask {
  title?: string;
  summary?: string;
  assignee?: string;
  priority?: string;
}

interface Draft {
  companyName?: string;
  description?: string;
  teamName?: string;
  projectName?: string;
  projectSummary?: string;
  agents?: DraftAgent[];
  tasks?: DraftTask[];
}

export function slugify(input: string, fallback = "item"): string {
  const slug = input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug || fallback;
}

function yamlString(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, " ")}"`;
}

function frontmatter(fields: Array<[string, unknown]>): string {
  const lines: string[] = ["---"];
  for (const [key, value] of fields) {
    if (value === undefined) continue;
    if (value === null) {
      lines.push(`${key}: null`);
    } else if (Array.isArray(value)) {
      if (value.length === 0) continue;
      lines.push(`${key}:`);
      for (const item of value) lines.push(`  - ${yamlString(String(item))}`);
    } else if (typeof value === "object") {
      lines.push(`${key}:`);
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        lines.push(`  ${k}: ${typeof v === "string" ? yamlString(v) : String(v)}`);
      }
    } else if (typeof value === "string") {
      lines.push(`${key}: ${yamlString(value)}`);
    } else {
      lines.push(`${key}: ${String(value)}`);
    }
  }
  lines.push("---", "");
  return lines.join("\n");
}

function tokens(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length > 2),
  );
}

/**
 * Attach each skill to the agent whose craft it actually matches. A designer
 * carrying a code-review skill is noise, and noise in the library is worse than
 * an empty one, so unmatched skills stay referenced but unattached.
 */
function assignSkills(agents: PlannedAgent[], skills: CandidateSkill[]): void {
  if (skills.length === 0) return;
  const specialists = agents.filter((a) => a.reportsTo !== null);
  if (specialists.length === 0) return;

  const profiles = specialists.map((agent) => ({
    agent,
    // The slug still carries the craft words; the role has been flattened to
    // Paperclip's enum and no longer discriminates between specialists.
    tokens: tokens(`${agent.slug} ${agent.title} ${agent.capabilities}`),
  }));

  for (const skill of skills.slice(0, 8)) {
    const skillTokens = tokens(`${skill.key.split("/").slice(2).join(" ")} ${skill.name} ${skill.why}`);
    let best: (typeof profiles)[number] | null = null;
    let bestScore = 0;
    for (const profile of profiles) {
      if (profile.agent.skills.length >= 3) continue;
      let score = 0;
      for (const token of skillTokens) if (profile.tokens.has(token)) score += 1;
      if (score > bestScore) {
        bestScore = score;
        best = profile;
      }
    }
    if (best && bestScore > 0) best.agent.skills.push(skill.key);
  }
}

function normalizePlan(draft: Draft, slots: SlotMap, skills: CandidateSkill[]): CompanyPlan {
  const companyName =
    (draft.companyName ?? "").trim() || slotText(slots, "companyName") || "New Company";
  const companySlug = slugify(companyName, "company");

  const rawAgents = (draft.agents ?? []).filter((a) => {
    const probe = `${a.role ?? ""} ${a.name ?? ""} ${a.title ?? ""}`;
    return !FORBIDDEN_ROLE.test(probe);
  });

  const agents: PlannedAgent[] = [];
  const seen = new Set<string>();

  for (const raw of rawAgents) {
    // The slug keeps the operator's language and wires the org together; the
    // role has to be one Paperclip will accept.
    const slug = slugify(raw.role ?? raw.title ?? raw.name ?? "specialist", "specialist");
    if (seen.has(slug)) continue;
    seen.add(slug);
    agents.push({
      slug,
      name: (raw.name ?? slug).trim(),
      role: toPaperclipRole(raw.role, raw.title, raw.capabilities),
      title: (raw.title ?? raw.name ?? slug).trim(),
      reportsTo: raw.reportsTo ? slugify(raw.reportsTo, "ceo") : null,
      capabilities: (raw.capabilities ?? "").trim(),
      skills: [],
      instructions: Array.isArray(raw.instructions)
        ? raw.instructions.join("\n").trim()
        : (raw.instructions ?? "").trim(),
    });
  }

  // Exactly one root. Anything else is repaired rather than rejected.
  let ceo = agents.find((a) => a.reportsTo === null);
  if (!ceo && agents.length > 0) {
    ceo = agents[0];
    ceo.reportsTo = null;
    ceo.role = "ceo";
  }
  if (!ceo) {
    ceo = {
      slug: "ceo",
      name: "CEO",
      role: "ceo",
      title: "Chief Executive Officer",
      reportsTo: null,
      capabilities: "Owns direction, delegation and escalation for the company.",
      skills: [],
      instructions:
        "## Role\n\nYou own the direction of this company and answer to the board.\n\n" +
        "## How you work\n\nBreak incoming goals into tasks, delegate them, and follow up.\n\n" +
        "## Where you fit\n\nEvery other agent reports to you.\n\n" +
        "## Guardrails\n\nStop and ask the board before anything irreversible or externally visible.",
    };
    agents.unshift(ceo);
  }
  for (const agent of agents) {
    if (agent === ceo) continue;
    if (!agent.reportsTo || !agents.some((a) => a.slug === agent.reportsTo)) {
      agent.reportsTo = ceo.slug;
    }
  }
  // Root first so importers and the preview read top-down.
  agents.sort((a, b) => (a.reportsTo === null ? -1 : b.reportsTo === null ? 1 : 0));

  assignSkills(agents, skills);

  const tasks: PlannedTask[] = (draft.tasks ?? []).slice(0, 4).map((raw, index) => {
    const title = (raw.title ?? `Starter task ${index + 1}`).trim();
    const assignee = slugify(raw.assignee ?? ceo!.slug, ceo!.slug);
    const priority = (["critical", "high", "medium", "low"] as const).includes(
      raw.priority as never,
    )
      ? (raw.priority as PlannedTask["priority"])
      : "medium";
    return {
      slug: slugify(title, `task-${index + 1}`),
      title,
      summary: (raw.summary ?? "").trim(),
      assignee: agents.some((a) => a.slug === assignee) ? assignee : ceo!.slug,
      priority,
    };
  });

  const teamName = (draft.teamName ?? "Delivery").trim();
  const projectName = (draft.projectName ?? "First week").trim();

  return {
    companyName,
    slug: companySlug,
    description:
      (draft.description ?? "").trim() ||
      slotText(slots, "jtbd") ||
      "An agent company created from a setup interview.",
    teamSlug: slugify(teamName, "delivery"),
    teamName,
    projectSlug: slugify(projectName, "first-week"),
    projectName,
    projectSummary:
      (draft.projectSummary ?? "").trim() || slotText(slots, "firstWeekOutcome"),
    agents,
    tasks,
  };
}

/** No agent ships without a charter, even if every model call failed. */
function backfillInstructions(plan: CompanyPlan, slots: SlotMap): void {
  for (const agent of plan.agents) {
    if (agent.instructions.includes("##")) continue;
    agent.instructions =
      `## Role\n\nYou are the ${agent.title} for ${plan.companyName}. ${agent.capabilities}\n\n` +
      `## How you work\n\n${slotText(slots, "walkthrough") || "Pick up assigned tasks, do the work, and report back with what changed."}\n\n` +
      `## Where you fit\n\n${agent.reportsTo ? `You report to ${agent.reportsTo}.` : "You answer to the board."} ${slotText(slots, "handoffs")}\n\n` +
      `## Guardrails\n\n${slotText(slots, "constraints")}. Stop and ask the board when: ${slotText(slots, "exceptions")}.`;
  }
}

function renderFiles(plan: CompanyPlan, slots: SlotMap, skills: CandidateSkill[]): Record<string, string> {
  const files: Record<string, string> = {};

  files["COMPANY.md"] =
    frontmatter([
      ["schema", "agentcompanies/v1"],
      ["kind", "company"],
      ["name", plan.companyName],
      ["slug", plan.slug],
      ["description", plan.description],
      ["version", "0.1.0"],
      ["tags", [slotText(slots, "domain")].filter(Boolean)],
    ]) +
    `# ${plan.companyName}\n\n${plan.description}\n\n` +
    `## What this company is for\n\n${slotText(slots, "jtbd")}\n\n` +
    `## How the work runs today\n\n${slotText(slots, "walkthrough") || "Described during setup."}\n\n` +
    `## Operating constraints\n\n- ${slotText(slots, "constraints")}\n- Escalate: ${slotText(slots, "exceptions")}\n- Cadence: ${slotText(slots, "cadence")}\n`;

  files[`teams/${plan.teamSlug}/TEAM.md`] =
    frontmatter([
      ["schema", "agentcompanies/v1"],
      ["kind", "team"],
      ["name", plan.teamName],
      ["slug", plan.teamSlug],
      ["description", `Delivery team for ${plan.companyName}.`],
      ["manager", `../../agents/${plan.agents[0].slug}/AGENTS.md`],
      [
        "includes",
        plan.agents.slice(1).map((a) => `../../agents/${a.slug}/AGENTS.md`),
      ],
    ]) +
    `# ${plan.teamName}\n\n${plan.agents
      .map((a) => `- ${a.name} (${a.title})${a.reportsTo ? ` reports to ${a.reportsTo}` : ""}`)
      .join("\n")}\n\n## Handoffs\n\n${slotText(slots, "handoffs")}\n`;

  for (const agent of plan.agents) {
    files[`agents/${agent.slug}/AGENTS.md`] =
      frontmatter([
        ["schema", "agentcompanies/v1"],
        ["kind", "agent"],
        ["name", agent.name],
        ["slug", agent.slug],
        ["title", agent.title],
        ["description", agent.capabilities || `${agent.title} for ${plan.companyName}.`],
        ["reportsTo", agent.reportsTo],
        ["skills", agent.skills],
      ]) + `${agent.instructions}\n`;
  }

  files[`projects/${plan.projectSlug}/PROJECT.md`] =
    frontmatter([
      ["schema", "agentcompanies/v1"],
      ["kind", "project"],
      ["name", plan.projectName],
      ["slug", plan.projectSlug],
      ["description", plan.projectSummary],
    ]) +
    `# ${plan.projectName}\n\n${plan.projectSummary}\n\n` +
    `## Definition of done\n\n${slotText(slots, "successMetric")}\n`;

  for (const task of plan.tasks) {
    files[`tasks/${task.slug}/TASK.md`] =
      frontmatter([
        ["schema", "agentcompanies/v1"],
        ["kind", "task"],
        ["name", task.title],
        ["slug", task.slug],
        ["description", task.summary],
        ["assignee", task.assignee],
        ["project", plan.projectSlug],
        ["priority", task.priority],
      ]) + `# ${task.title}\n\n${task.summary}\n`;
  }

  if (skills.length > 0) {
    // Skills stay referenced, not vendored, so provenance survives the import.
    files["skills/README.md"] =
      frontmatter([
        ["schema", "agentcompanies/v1"],
        ["name", "referenced-skills"],
        ["description", `External skills referenced by ${plan.companyName}.`],
      ]) +
      `# Referenced skills\n\n${skills
        .map((s) => `- \`${s.key}\` — https://skills.sh/${s.key} (${s.why})`)
        .join("\n")}\n`;
  }

  return files;
}

export async function architectNode(
  state: OnboardingStateType,
): Promise<Partial<OnboardingStateType>> {
  const bus = busFor(state.threadId);
  bus.emit({ type: "subagent", id: "architect", label: "designing the org", status: "running" });

  const slots = applyFallbacks(state.slots);
  const skills = state.candidateSkills.slice(0, 6);

  const brief = Object.entries(slots)
    .filter(([, v]) => v?.value)
    .map(([k, v]) => `${k}: ${v!.value}`)
    .join("\n");

  const skillList = skills.length
    ? skills.map((s) => `- ${s.key} (${s.name})`).join("\n")
    : "(none found)";

  const context =
    `Interview brief:\n${brief}\n\nSkills available to attach:\n${skillList}\n\n` +
    `Research notes:\n${state.research.map((r) => r.summary).join("\n").slice(0, 2000) || "(none)"}`;

  let draft: Draft = {};
  try {
    draft = await chatJson<Draft>(
      [new SystemMessage(STRUCTURE_SYSTEM), new HumanMessage(context)],
      { temperature: 0.5, maxTokens: 4000 },
    );
  } catch (error) {
    console.error("[onboarding] architect structure failed:", error);
    bus.emit({ type: "subagent", id: "architect", label: "designing the org", status: "error" });
  }

  const plan = normalizePlan(draft, slots, skills);

  // Charters are written in parallel: one focused pass per agent beats one call
  // trying to hold five role bodies in its head.
  await Promise.all(
    plan.agents.map(async (agent) => {
      try {
        const text = await chatText(
          [
            new SystemMessage(CHARTER_SYSTEM),
            new HumanMessage(
              `${context}\n\nCompany: ${plan.companyName}\n` +
                `Org: ${plan.agents.map((a) => `${a.slug} (${a.title})`).join(", ")}\n\n` +
                `Write the charter for: ${agent.name} - ${agent.title} (${agent.slug}), ` +
                `who ${agent.reportsTo ? `reports to ${agent.reportsTo}` : "answers to the board"}. ` +
                `They own: ${agent.capabilities}`,
            ),
          ],
          { temperature: 0.5, maxTokens: 1600 },
        );
        const clean = text.replace(/```(?:markdown)?/gi, "").trim();
        if (clean.includes("##")) agent.instructions = clean;
      } catch (error) {
        console.error(`[onboarding] charter failed for ${agent.slug}:`, error);
      }
    }),
  );

  backfillInstructions(plan, slots);
  const files = renderFiles(plan, slots, skills);
  const pkg: CompanyPackage = { plan, files, skills };

  bus.emit({ type: "subagent", id: "architect", label: "designing the org", status: "done" });
  bus.emit({ type: "preview", plan, files, skills });

  return { pkg, slots };
}
