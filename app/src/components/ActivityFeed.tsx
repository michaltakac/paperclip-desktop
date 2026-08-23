import { formatRelativeTime, titleCase } from "../lib/format";
import { colorForId } from "../lib/status";
import type { ActivityEvent } from "../types";

const ACTION_GLYPH: Record<string, string> = {
  created: "+",
  updated: "✎",
  commented: "💬",
  deleted: "−",
  paused: "⏸",
  resumed: "▶",
  approved: "✓",
  rejected: "✕",
  terminated: "⏹",
  assigned: "→",
};

function glyphFor(action: string): string {
  const key = Object.keys(ACTION_GLYPH).find((k) => action.includes(k));
  return key ? ACTION_GLYPH[key] : "•";
}

function summarize(event: ActivityEvent): string {
  const detailTitle =
    event.details && typeof event.details === "object"
      ? ((event.details as Record<string, unknown>).title as string | undefined) ??
        ((event.details as Record<string, unknown>).name as string | undefined)
      : undefined;
  const target = detailTitle ? `"${detailTitle}"` : `${titleCase(event.entityType)}`;
  return `${titleCase(event.action)} ${target}`;
}

export function ActivityFeed({
  events,
  compact = false,
}: {
  events: ActivityEvent[];
  compact?: boolean;
}) {
  return (
    <div className="feed">
      {events.map((event) => {
        const actor = event.agentId ?? event.actorId ?? event.actorType;
        const color = colorForId(actor || event.id);
        return (
          <div className="feed__item" key={event.id}>
            <div
              className="feed__icon"
              style={{ background: `${color}22`, color }}
              title={event.actorType}
            >
              {glyphFor(event.action)}
            </div>
            <div className="feed__body">
              <div className="feed__line">
                <b>{summarize(event)}</b>
              </div>
              <div className="feed__meta">
                {titleCase(event.actorType)}
                {!compact && event.entityType ? ` · ${titleCase(event.entityType)}` : ""} ·{" "}
                {formatRelativeTime(event.createdAt)}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
