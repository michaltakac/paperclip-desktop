// Find installable skills on skills.sh that match the work being described.
//
// Uses the same unauthenticated search endpoint the Skills CLI calls. Results
// are candidates only: Electron installs them into the company library after
// the operator confirms the org.

import { busFor } from "../bus.js";
import { slotText } from "../slots.js";
import type { OnboardingStateType } from "../state.js";
import type { CandidateSkill } from "../types.js";

const LABEL = "finding skills";
const SEARCH_BASE = process.env.SKILLS_API_URL ?? "https://skills.sh";
const TIMEOUT_MS = 6000;

interface SkillsShHit {
  id: string;
  skillId?: string;
  name: string;
  installs?: number;
  source?: string;
}

async function search(query: string): Promise<SkillsShHit[]> {
  if (query.trim().length < 2) return [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const url = `${SEARCH_BASE}/api/search?q=${encodeURIComponent(query)}&limit=8`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return [];
    const data = (await res.json()) as { skills?: SkillsShHit[] };
    return data.skills ?? [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/** Query terms come from what the operator actually named, not from a taxonomy. */
function queriesFrom(state: OnboardingStateType): string[] {
  const terms = new Set<string>();
  const push = (raw: string) => {
    for (const part of raw.split(/[,/&]| and /i)) {
      const term = part.trim().toLowerCase();
      if (term.length >= 3 && term.length <= 40) terms.add(term);
    }
  };

  push(slotText(state.slots, "toolsStack"));
  push(slotText(state.slots, "rolesMentioned"));
  const domain = slotText(state.slots, "domain");
  if (domain) terms.add(domain.toLowerCase().slice(0, 40));

  return [...terms].slice(0, 5);
}

export async function skillScoutNode(
  state: OnboardingStateType,
): Promise<Partial<OnboardingStateType>> {
  const bus = busFor(state.threadId);
  const queries = queriesFrom(state);
  if (queries.length === 0) return {};

  bus.emit({ type: "subagent", id: "skills", label: LABEL, status: "running" });

  try {
    const batches = await Promise.all(queries.map((q) => search(q).then((hits) => ({ q, hits }))));

    const byKey = new Map<string, CandidateSkill>();
    for (const { q, hits } of batches) {
      for (const hit of hits) {
        const key = hit.id;
        if (!key || key.split("/").length < 3) continue;
        if (byKey.has(key)) continue;
        byKey.set(key, {
          key,
          name: hit.name || hit.skillId || key,
          installs: Number(hit.installs) || 0,
          why: `matches "${q}"`,
        });
      }
    }

    const skills = [...byKey.values()].sort((a, b) => b.installs - a.installs).slice(0, 8);
    bus.emit({ type: "subagent", id: "skills", label: LABEL, status: "done" });
    if (skills.length) bus.emit({ type: "skills", skills });

    return { candidateSkills: skills };
  } catch (error) {
    bus.emit({ type: "subagent", id: "skills", label: LABEL, status: "error" });
    console.error("[onboarding] skill scout failed:", error);
    return {};
  }
}
