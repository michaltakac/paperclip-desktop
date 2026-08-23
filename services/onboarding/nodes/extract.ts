// Extract as many slots as the operator just gave us.
//
// This is the node that keeps the interview short: a single rich answer can
// fill five slots, and every slot filled here is a question never asked.

import { SystemMessage, HumanMessage } from "@langchain/core/messages";
import { busFor } from "../bus.js";
import { chatJson } from "../llm.js";
import { SLOTS } from "../slots.js";
import type { OnboardingStateType } from "../state.js";
import type { SlotId, SlotMap } from "../types.js";

interface ExtractedSlot {
  id: string;
  value: string;
  confidence: number;
}

const VALID_IDS = new Set<string>(SLOTS.map((s) => s.id));

const CATALOG = SLOTS.map((s) => `- ${s.id}: ${s.intent}`).join("\n");

const SYSTEM = `You extract structured facts from a founder describing their work.

Return JSON only: {"slots":[{"id":"<slot id>","value":"<concise value>","confidence":0..1}]}

Slot catalog:
${CATALOG}

Rules:
- Only emit slots the operator actually supports. Never invent.
- confidence 0.9 when they stated it plainly, 0.6 when strongly implied, below 0.5 when it is a guess.
- value is a compact phrase or one sentence, in their vocabulary, not a paraphrase into corporate language.
- toolsStack and rolesMentioned are comma-separated lists.
- walkthrough should capture the actual sequence of what happened, in order.
- exceptions capture what went wrong or what has to stop and wait for a human.
- artifactUrl only when a real URL or repo is given. If they say "from scratch", emit artifactUrl with value "none" and confidence 0.8.
- cadence should be either "wake on demand" or "continuous"/schedule wording.
- Emit an empty list if the message carries nothing useful.`;

function transcript(state: OnboardingStateType, limit = 6): string {
  return state.messages
    .slice(-limit)
    .map((m) => {
      const role = m.getType() === "human" ? "operator" : "setup";
      const text = typeof m.content === "string" ? m.content : JSON.stringify(m.content);
      return `${role}: ${text}`;
    })
    .join("\n");
}

function knownSlots(slots: SlotMap): string {
  const entries = Object.entries(slots).filter(([, v]) => v?.value);
  if (entries.length === 0) return "(nothing yet)";
  return entries.map(([k, v]) => `${k}: ${v!.value}`).join("\n");
}

/** Cheap deterministic catch for URLs the model might normalise away. */
function sniffUrl(text: string): string | null {
  const match = text.match(/\b(?:https?:\/\/|www\.)[^\s<>()"']+/i);
  if (match) return match[0].replace(/[.,;:]+$/, "");
  const bare = text.match(/\b[a-z0-9][a-z0-9-]*\.(?:com|io|dev|ai|co|app|org|net|sh)\b/i);
  return bare ? `https://${bare[0]}` : null;
}

export async function extractNode(
  state: OnboardingStateType,
): Promise<Partial<OnboardingStateType>> {
  const bus = busFor(state.threadId);
  const last = state.messages[state.messages.length - 1];
  if (!last || last.getType() !== "human") return {};

  const text = typeof last.content === "string" ? last.content : "";
  const slots: SlotMap = {};

  const url = sniffUrl(text);
  if (url) slots.artifactUrl = { value: url, confidence: 0.9, source: "extract" };

  bus.emit({ type: "subagent", id: "extract", label: "reading your answer", status: "running" });

  try {
    const parsed = await chatJson<{ slots: ExtractedSlot[] }>([
      new SystemMessage(SYSTEM),
      new HumanMessage(
        `Already known:\n${knownSlots(state.slots)}\n\nConversation so far:\n${transcript(
          state,
        )}\n\nExtract from the operator's latest message.`,
      ),
    ]);

    for (const item of parsed.slots ?? []) {
      if (!VALID_IDS.has(item.id)) continue;
      const value = String(item.value ?? "").trim();
      if (!value || value.toLowerCase() === "unknown") continue;
      if (item.id === "artifactUrl" && slots.artifactUrl) continue;
      slots[item.id as SlotId] = {
        value,
        confidence: Math.max(0, Math.min(1, Number(item.confidence) || 0.5)),
        source: "extract",
      };
    }
    bus.emit({ type: "subagent", id: "extract", label: "reading your answer", status: "done" });
  } catch (error) {
    bus.emit({ type: "subagent", id: "extract", label: "reading your answer", status: "error" });
    console.error("[onboarding] extract failed:", error);
  }

  if (Object.keys(slots).length > 0) bus.emit({ type: "slots", slots });
  return { slots };
}
