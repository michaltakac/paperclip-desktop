import { useMemo, useState } from "react";
import { api } from "../lib/api";
import { useAsync } from "../lib/useAsync";
import { titleCase } from "../lib/format";
import { Card, Empty, Loading } from "../components/ui";
import { ActivityFeed } from "../components/ActivityFeed";
import type { ActivityEvent } from "../types";

export function Activity({ companyId }: { companyId: string }) {
  const activity = useAsync<ActivityEvent[]>(() => api.activity(companyId, 150), [companyId]);
  const [filter, setFilter] = useState<string>("all");

  const entityTypes = useMemo(() => {
    const set = new Set<string>();
    for (const e of activity.data ?? []) set.add(e.entityType);
    return Array.from(set).sort();
  }, [activity.data]);

  const filtered = useMemo(() => {
    const events = activity.data ?? [];
    return filter === "all" ? events : events.filter((e) => e.entityType === filter);
  }, [activity.data, filter]);

  if (activity.loading && !activity.data) return <Loading label="Loading activity…" />;

  return (
    <Card
      title="Audit trail"
      hint="Immutable log of every mutation"
      action={
        <div className="tabbar">
          <button
            className={`tabbar__tab ${filter === "all" ? "active" : ""}`}
            onClick={() => setFilter("all")}
          >
            All
          </button>
          {entityTypes.map((t) => (
            <button
              key={t}
              className={`tabbar__tab ${filter === t ? "active" : ""}`}
              onClick={() => setFilter(t)}
            >
              {titleCase(t)}
            </button>
          ))}
        </div>
      }
    >
      {filtered.length === 0 ? (
        <Empty title="No activity">Nothing has been recorded for this filter yet.</Empty>
      ) : (
        <ActivityFeed events={filtered} />
      )}
    </Card>
  );
}
