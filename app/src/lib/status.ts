// Maps Paperclip agent / issue statuses to colors + pill variants.

export type PillVariant = "good" | "warn" | "bad" | "info" | "muted";

export const STATUS_COLORS: Record<string, string> = {
  running: "#2dd4a7",
  active: "#5aa9ff",
  idle: "#9a9aae",
  paused: "#f5b454",
  error: "#ff6b6b",
  terminated: "#62626f",
};

export function agentStatusColor(status: string): string {
  return STATUS_COLORS[status] ?? "#9a9aae";
}

export function agentStatusVariant(status: string): PillVariant {
  switch (status) {
    case "running":
      return "good";
    case "active":
      return "info";
    case "paused":
      return "warn";
    case "error":
      return "bad";
    default:
      return "muted";
  }
}

export function issueStatusVariant(status: string): PillVariant {
  switch (status) {
    case "done":
      return "good";
    case "in_progress":
      return "info";
    case "in_review":
      return "info";
    case "blocked":
      return "bad";
    case "todo":
      return "warn";
    default:
      return "muted";
  }
}

export function priorityVariant(priority: string): PillVariant {
  switch (priority) {
    case "urgent":
    case "high":
      return "bad";
    case "medium":
      return "warn";
    case "low":
      return "muted";
    default:
      return "muted";
  }
}

// Deterministic accent color for an entity id (avatars, org nodes).
const PALETTE = ["#7c5cff", "#00d3a7", "#5aa9ff", "#f5b454", "#ff6b6b", "#b08bff", "#46c2a8"];
export function colorForId(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  }
  return PALETTE[hash % PALETTE.length];
}

export function utilizationVariant(percent: number): PillVariant {
  if (percent >= 100) return "bad";
  if (percent >= 80) return "warn";
  return "good";
}
