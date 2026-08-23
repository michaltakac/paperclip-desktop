// The interview is an ontology of slots, not a bank of questions.
//
// A slot may only exist here if filling it changes a concrete artifact in the
// emitted Agent Companies package (`mapsTo`). Anything that does not change
// COMPANY.md, an AGENTS.md body, a skill attachment or a starter TASK.md is
// not worth a turn of the operator's attention.

import type { Phase, SlotId, SlotMap } from "./types.js";

export interface SlotDef {
  id: SlotId;
  phase: Phase;
  /** How much of the final package depends on this slot. Drives information gain. */
  mapsToWeight: number;
  /** Slots that must be reasonably confident before this one becomes askable. */
  dependsOn: SlotId[];
  /** Where the value is expected to come from, in preference order. */
  fillFrom: Array<"extract" | "research" | "infer" | "ask" | "default">;
  /** Which package artifacts this slot feeds. */
  mapsTo: string[];
  /** Confidence at or above which the slot counts as filled. */
  minConfidence: number;
  /** Required before the package can be compiled at all. */
  required?: boolean;
  /** Satisfied if any sibling in this group is filled. */
  oneOf?: string;
  /** Used only when the model needs a nudge on tone; never shown verbatim. */
  intent: string;
  examples: string[];
  /** Value applied when we stop early without ever learning this. */
  fallback?: string;
}

export const SLOTS: SlotDef[] = [
  {
    id: "jtbd",
    phase: "orient",
    mapsToWeight: 1,
    dependsOn: [],
    fillFrom: ["extract", "ask"],
    mapsTo: ["COMPANY.md", "agents/*/AGENTS.md"],
    minConfidence: 0.6,
    required: true,
    intent:
      "The job this company of agents is being hired to do, in the operator's own words.",
    examples: [
      "What do you want this company of agents to take off your plate?",
      "What should this company be getting done for you every week?",
    ],
  },
  {
    id: "domain",
    phase: "orient",
    mapsToWeight: 0.7,
    dependsOn: [],
    fillFrom: ["extract", "research", "infer"],
    mapsTo: ["COMPANY.md"],
    minConfidence: 0.55,
    required: true,
    intent:
      "The kind of operation: product company, agency/studio, research lab, internal ops, solo practice.",
    examples: ["Is this a product, client work, research, or internal operations?"],
    fallback: "independent operation",
  },
  {
    id: "artifactUrl",
    phase: "artifact",
    mapsToWeight: 0.85,
    dependsOn: ["jtbd"],
    fillFrom: ["extract", "ask"],
    mapsTo: ["COMPANY.md", "research"],
    minConfidence: 0.7,
    oneOf: "grounding",
    intent:
      "A site or repo we can read so we stop asking things we could look up ourselves.",
    examples: [
      "Do you have a site or repo I can read? Otherwise say 'from scratch' and I'll work from your description.",
    ],
  },
  {
    id: "walkthrough",
    phase: "walkthrough",
    mapsToWeight: 1,
    dependsOn: ["jtbd"],
    fillFrom: ["extract", "ask"],
    mapsTo: ["agents/*/AGENTS.md", "tasks/*/TASK.md"],
    minConfidence: 0.6,
    oneOf: "grounding",
    intent:
      "One real recent job, start to finish, as it actually happened - not the ideal version.",
    examples: [
      "Walk me through the last piece of work you shipped, from the moment it landed to the moment it was done.",
      "Take the most recent one from the last couple of weeks - what happened, in order?",
    ],
  },
  {
    id: "toolsStack",
    phase: "walkthrough",
    mapsToWeight: 0.75,
    dependsOn: ["jtbd"],
    fillFrom: ["extract", "research", "infer"],
    mapsTo: ["skills", "agents/*/AGENTS.md"],
    minConfidence: 0.5,
    intent: "Concrete tools and systems the work passes through, for skill discovery.",
    examples: ["Which tools does that work actually live in?"],
    fallback: "general web tooling",
  },
  {
    id: "handoffs",
    phase: "walkthrough",
    mapsToWeight: 0.6,
    dependsOn: ["walkthrough"],
    fillFrom: ["extract", "infer"],
    mapsTo: ["TEAM.md", "agents/*/AGENTS.md"],
    minConfidence: 0.5,
    intent: "Who waits on whom, which becomes reporting lines and blockers.",
    examples: ["Where does that work sit waiting on someone?"],
    fallback: "single operator reviews everything",
  },
  {
    id: "exceptions",
    phase: "exceptions",
    mapsToWeight: 0.7,
    dependsOn: ["walkthrough"],
    fillFrom: ["extract", "ask", "infer"],
    mapsTo: ["agents/*/AGENTS.md", "COMPANY.md"],
    minConfidence: 0.5,
    intent:
      "The cases that were not routine in that story - they become approval gates and guardrails.",
    examples: [
      "What went sideways on that one, or what usually does?",
      "When does something have to stop and wait for you?",
    ],
    fallback: "escalate anything irreversible or client-facing",
  },
  {
    id: "rolesMentioned",
    phase: "org",
    mapsToWeight: 0.9,
    dependsOn: ["jtbd"],
    fillFrom: ["extract", "infer", "ask"],
    mapsTo: ["agents/*/AGENTS.md"],
    minConfidence: 0.5,
    intent: "The specialists this work implies. Inferred from the walkthrough where possible.",
    examples: ["Who does what today - even if that's all you?"],
    fallback: "operator plus delivery specialists",
  },
  {
    id: "firstWeekOutcome",
    phase: "firstWork",
    mapsToWeight: 0.95,
    dependsOn: ["jtbd"],
    fillFrom: ["extract", "ask"],
    mapsTo: ["PROJECT.md", "tasks/*/TASK.md"],
    minConfidence: 0.6,
    required: true,
    intent: "What should be true a week from now. Becomes the starter project and tasks.",
    examples: [
      "A week from now, what should be done that isn't done today?",
      "What's the first thing you'd hand this company if it existed right now?",
    ],
    // Only reached when the operator skips ahead and asks us to build early.
    fallback: "take one real piece of work end to end without the operator unblocking it",
  },
  {
    id: "cadence",
    phase: "firstWork",
    mapsToWeight: 0.35,
    dependsOn: ["firstWeekOutcome"],
    fillFrom: ["extract", "ask", "default"],
    mapsTo: ["agents/*/AGENTS.md"],
    minConfidence: 0.5,
    intent: "Whether agents should run on a schedule or only when work arrives.",
    examples: ["Should they work continuously, or only when you hand them something?"],
    fallback: "wake on demand",
  },
  {
    id: "constraints",
    phase: "exceptions",
    mapsToWeight: 0.45,
    dependsOn: ["jtbd"],
    fillFrom: ["extract", "ask", "default"],
    mapsTo: ["COMPANY.md", "agents/*/AGENTS.md"],
    minConfidence: 0.45,
    intent: "Hard limits: budget, compliance, things agents must never do.",
    examples: ["Anything they should never do without asking you first?"],
    fallback: "no spend or external publishing without board approval",
  },
  {
    id: "companyName",
    phase: "orient",
    mapsToWeight: 0.5,
    dependsOn: [],
    fillFrom: ["extract", "research", "infer"],
    mapsTo: ["COMPANY.md"],
    minConfidence: 0.6,
    intent: "What to call the company. Inferred or edited on the preview - never a blocking question.",
    examples: [],
  },
  {
    id: "audience",
    phase: "artifact",
    mapsToWeight: 0.4,
    dependsOn: ["jtbd"],
    fillFrom: ["extract", "research", "infer"],
    mapsTo: ["COMPANY.md", "agents/*/AGENTS.md"],
    minConfidence: 0.45,
    intent: "Who the work is for. Inferred, never asked directly.",
    examples: [],
    fallback: "the operator and their clients",
  },
  {
    id: "successMetric",
    phase: "firstWork",
    mapsToWeight: 0.3,
    dependsOn: ["firstWeekOutcome"],
    fillFrom: ["extract", "infer"],
    mapsTo: ["PROJECT.md"],
    minConfidence: 0.4,
    intent: "How they'd know it worked. Inferred from the first-week outcome.",
    examples: [],
    fallback: "the first-week outcome is delivered without the operator unblocking it",
  },
  {
    id: "workspacePath",
    phase: "artifact",
    mapsToWeight: 0.25,
    dependsOn: [],
    fillFrom: ["extract"],
    mapsTo: ["PROJECT.md"],
    minConfidence: 0.7,
    intent: "A local repo path if they happen to mention one. Never asked.",
    examples: [],
  },
  {
    id: "teamContext",
    phase: "org",
    mapsToWeight: 0.3,
    dependsOn: ["jtbd"],
    fillFrom: ["extract", "infer"],
    mapsTo: ["TEAM.md"],
    minConfidence: 0.4,
    intent: "Solo operator versus an existing team. Inferred only.",
    examples: [],
    fallback: "solo operator",
  },
];

export const SLOTS_BY_ID = new Map<SlotId, SlotDef>(SLOTS.map((s) => [s.id, s]));

/** Things we refuse to spend a turn on. Kept explicit so it survives prompt edits. */
export const NEVER_ASK = [
  "headcount or company size",
  "revenue or funding",
  "the operator's job title",
  "visual or branding preferences",
  "team invites, seats or billing",
  "which model or adapter to use",
  "how many agents they want",
  "anything already answered or already found by research",
];

export function isFilled(slots: SlotMap, id: SlotId): boolean {
  const def = SLOTS_BY_ID.get(id);
  const cur = slots[id];
  if (!def || !cur) return false;
  return cur.value.trim().length > 0 && cur.confidence >= def.minConfidence;
}

/** A `oneOf` group counts as satisfied when any member is filled. */
export function groupSatisfied(slots: SlotMap, group: string): boolean {
  return SLOTS.filter((s) => s.oneOf === group).some((s) => isFilled(slots, s.id));
}

/**
 * Compile-ready means: we know the job, we have something concrete to ground
 * instructions in, and we know what the first week looks like. Everything else
 * has a defensible default that the operator can correct on the preview.
 */
export function isCompileReady(slots: SlotMap): boolean {
  const requiredOk = SLOTS.filter((s) => s.required && !s.oneOf).every((s) =>
    isFilled(slots, s.id),
  );
  return requiredOk && groupSatisfied(slots, "grounding");
}

/** The minimum at which we let the operator skip ahead and build. */
export function canCreateEarly(slots: SlotMap): boolean {
  return isFilled(slots, "jtbd") && groupSatisfied(slots, "grounding");
}

export function applyFallbacks(slots: SlotMap): SlotMap {
  const out: SlotMap = { ...slots };
  for (const def of SLOTS) {
    if (!isFilled(out, def.id) && def.fallback) {
      out[def.id] = { value: def.fallback, confidence: 0.35, source: "default" };
    }
  }
  return out;
}

export function slotText(slots: SlotMap, id: SlotId): string {
  return slots[id]?.value?.trim() ?? "";
}
