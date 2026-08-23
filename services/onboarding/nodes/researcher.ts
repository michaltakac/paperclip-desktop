// Fill slots from the open web so we never ask what we could look up.
//
// Runs in parallel with skill scouting after every operator turn. Silent on
// failure: research is an accelerant, never a dependency.

import { SystemMessage, HumanMessage } from "@langchain/core/messages";
import { busFor } from "../bus.js";
import { chatJson } from "../llm.js";
import { isFilled, slotText } from "../slots.js";
import type { OnboardingStateType } from "../state.js";
import type { ResearchNote, SlotMap } from "../types.js";

const LABEL = "researching";
const FETCH_TIMEOUT_MS = 8000;
const MAX_CHARS = 6000;

async function fetchText(url: string): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: "follow",
      headers: {
        "User-Agent": "Mozilla/5.0 (Macintosh) PaperclipPremiumSetup/0.1",
        Accept: "text/html,application/xhtml+xml",
      },
    });
    if (!res.ok) return "";
    const html = await res.text();
    return stripHtml(html).slice(0, MAX_CHARS);
  } catch {
    return "";
  } finally {
    clearTimeout(timer);
  }
}

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

async function searchWeb(query: string): Promise<ResearchNote[]> {
  const url = `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query)}`;
  const text = await fetchText(url);
  if (!text) return [];
  return [{ title: `search: ${query}`, summary: text.slice(0, 1500) }];
}

const SYSTEM = `You turn raw web text about a business into onboarding facts.

Return JSON only:
{"summary":"2 sentences on what this operation does","slots":[{"id":"domain|audience|toolsStack|companyName","value":"...","confidence":0..1}]}

Only emit slots the source text genuinely supports. Prefer specific nouns over marketing language.`;

export async function researcherNode(
  state: OnboardingStateType,
): Promise<Partial<OnboardingStateType>> {
  const bus = busFor(state.threadId);
  const url = slotText(state.slots, "artifactUrl");
  const hasUrl = url && url.toLowerCase() !== "none" && /^https?:\/\//i.test(url);
  const jtbd = slotText(state.slots, "jtbd");

  // Nothing to ground on yet, or everything research could tell us is known.
  const wanted = (["domain", "audience", "companyName", "toolsStack"] as const).filter(
    (id) => !isFilled(state.slots, id),
  );
  if (wanted.length === 0) return {};
  if (!hasUrl && !jtbd) return {};

  bus.emit({ type: "subagent", id: "research", label: LABEL, status: "running" });

  try {
    let corpus = "";
    const notes: ResearchNote[] = [];

    if (hasUrl) {
      const page = await fetchText(url);
      if (page) {
        corpus += page;
        notes.push({ title: url, url, summary: page.slice(0, 400) });
      }
    }

    if (!corpus && jtbd) {
      const hits = await searchWeb(jtbd.slice(0, 120));
      for (const hit of hits) {
        corpus += `\n${hit.summary}`;
        notes.push(hit);
      }
    }

    if (!corpus.trim()) {
      bus.emit({ type: "subagent", id: "research", label: LABEL, status: "done" });
      return {};
    }

    const parsed = await chatJson<{
      summary: string;
      slots: Array<{ id: string; value: string; confidence: number }>;
    }>([
      new SystemMessage(SYSTEM),
      new HumanMessage(
        `Operator's stated job: ${jtbd || "(not yet stated)"}\n\nSource text:\n${corpus.slice(0, MAX_CHARS)}`,
      ),
    ]);

    const slots: SlotMap = {};
    for (const item of parsed.slots ?? []) {
      if (!wanted.includes(item.id as (typeof wanted)[number])) continue;
      const value = String(item.value ?? "").trim();
      if (!value) continue;
      slots[item.id as (typeof wanted)[number]] = {
        value,
        // Research is corroborating evidence, not testimony: cap it below a
        // direct statement from the operator.
        confidence: Math.min(0.75, Math.max(0.4, Number(item.confidence) || 0.5)),
        source: "research",
      };
    }

    const research = parsed.summary
      ? [...notes, { title: "summary", url: hasUrl ? url : undefined, summary: parsed.summary }]
      : notes;

    bus.emit({ type: "subagent", id: "research", label: LABEL, status: "done" });
    if (research.length) bus.emit({ type: "research", notes: research });
    if (Object.keys(slots).length) bus.emit({ type: "slots", slots });

    return { slots, research };
  } catch (error) {
    bus.emit({ type: "subagent", id: "research", label: LABEL, status: "error" });
    console.error("[onboarding] research failed:", error);
    return {};
  }
}
