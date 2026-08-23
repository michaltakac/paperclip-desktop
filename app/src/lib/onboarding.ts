// Typed wrapper around the window.pconboard bridge.
//
// The renderer never sees API keys or the setup service URL - it exchanges
// interview turns and receives UI events.

export interface SlotValue {
  value: string;
  confidence: number;
  source: "extract" | "research" | "infer" | "ask" | "default";
}

export type SlotMap = Record<string, SlotValue>;

export interface CandidateSkill {
  key: string;
  name: string;
  installs: number;
  why: string;
}

export interface ResearchNote {
  title: string;
  url?: string;
  summary: string;
}

export interface MediaDescriptor {
  kind: "image" | "video" | "audio";
  url: string;
  alt?: string;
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

export type InterviewEvent =
  | { type: "message"; role: "agent"; text: string; media?: MediaDescriptor[] }
  | { type: "slots"; slots: SlotMap }
  | { type: "subagent"; id: string; label: string; status: "running" | "done" | "error" }
  | { type: "phase"; phase: string; turns: number }
  | { type: "skills"; skills: CandidateSkill[] }
  | { type: "research"; notes: ResearchNote[] }
  | { type: "preview"; plan: CompanyPlan; files: Record<string, string>; skills: CandidateSkill[] }
  | { type: "ready"; canCreate: boolean }
  | { type: "error"; message: string }
  | { type: "done" };

export interface ApplyResult {
  ok: boolean;
  companyId?: string;
  agentIds: string[];
  warnings: string[];
  error?: string;
}

interface OnboardBridge {
  status: () => Promise<{ openrouter: boolean; elevenlabs: boolean; service: boolean }>;
  start: () => Promise<{
    ok: boolean;
    threadId?: string;
    message?: string;
    canCreate?: boolean;
    error?: string;
  }>;
  reply: (req: {
    threadId: string;
    text?: string;
    forceCompile?: boolean;
  }) => Promise<{ ok: boolean; error?: string }>;
  speak: (text: string) => Promise<{ ok: boolean; audio?: string; error?: string }>;
  transcribe: (input: {
    mimeType: string;
    data: string;
  }) => Promise<{ ok: boolean; text?: string; error?: string }>;
  apply: (req: { threadId: string; companyName?: string }) => Promise<ApplyResult>;
  abort: (threadId: string) => Promise<{ ok: boolean }>;
  onEvent: (
    listener: (payload: { threadId: string; event: InterviewEvent }) => void,
  ) => () => void;
}

declare global {
  interface Window {
    pconboard?: OnboardBridge;
  }
}

export function onboardBridge(): OnboardBridge {
  if (!window.pconboard) {
    throw new Error("Setup bridge unavailable (preload not loaded).");
  }
  return window.pconboard;
}

export function hasOnboardBridge(): boolean {
  return Boolean(window.pconboard);
}

/** Slots the brief rail shows, in the order a reader would want them. */
export const BRIEF_SLOTS: Array<{ id: string; label: string }> = [
  { id: "companyName", label: "Company" },
  { id: "jtbd", label: "Hired to do" },
  { id: "domain", label: "Kind of work" },
  { id: "artifactUrl", label: "Grounded in" },
  { id: "walkthrough", label: "How work runs" },
  { id: "toolsStack", label: "Tools" },
  { id: "rolesMentioned", label: "Roles" },
  { id: "handoffs", label: "Handoffs" },
  { id: "exceptions", label: "Escalations" },
  { id: "firstWeekOutcome", label: "First week" },
  { id: "cadence", label: "Cadence" },
  { id: "constraints", label: "Limits" },
];
