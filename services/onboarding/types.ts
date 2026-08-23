// Shared shapes for the onboarding setup service.
//
// This service exists only for the duration of a setup interview. Nothing here
// is ever hired into Paperclip: the graph emits a portable Agent Companies
// package and Electron performs the import.

export type SlotId =
  | "companyName"
  | "jtbd"
  | "domain"
  | "artifactUrl"
  | "walkthrough"
  | "firstWeekOutcome"
  | "toolsStack"
  | "rolesMentioned"
  | "handoffs"
  | "exceptions"
  | "cadence"
  | "constraints"
  | "audience"
  | "successMetric"
  | "workspacePath"
  | "teamContext";

export type SlotSource = "extract" | "research" | "infer" | "ask" | "default";

export interface SlotValue {
  value: string;
  confidence: number;
  source: SlotSource;
}

export type SlotMap = Partial<Record<SlotId, SlotValue>>;

export type Phase =
  | "orient"
  | "artifact"
  | "walkthrough"
  | "exceptions"
  | "org"
  | "firstWork"
  | "preview";

export interface ResearchNote {
  title: string;
  url?: string;
  summary: string;
}

export interface CandidateSkill {
  /** `org/repo/skill` key used by the Paperclip skill import route. */
  key: string;
  name: string;
  installs: number;
  why: string;
}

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
  /** Relative path -> markdown contents. */
  files: Record<string, string>;
  /** Skill keys to install into the company library after import. */
  skills: CandidateSkill[];
}

export type OnboardEvent =
  | { type: "message"; role: "agent"; text: string; media?: MediaDescriptor[] }
  | { type: "slots"; slots: SlotMap }
  | { type: "subagent"; id: string; label: string; status: "running" | "done" | "error" }
  | { type: "phase"; phase: Phase; turns: number }
  | { type: "skills"; skills: CandidateSkill[] }
  | { type: "research"; notes: ResearchNote[] }
  | { type: "preview"; plan: CompanyPlan; files: Record<string, string>; skills: CandidateSkill[] }
  | { type: "ready"; canCreate: boolean }
  | { type: "error"; message: string }
  | { type: "done" };

export interface MediaDescriptor {
  kind: "image" | "video" | "audio";
  url: string;
  alt?: string;
}
