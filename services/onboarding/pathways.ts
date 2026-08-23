// Progressive disclosure: a six-phase pathway decides which family of slots is
// legal to ask about next. Within the legal set we ask the single question with
// the highest information gain. The graph chooses what to learn; the model only
// writes the sentence.

import {
  SLOTS,
  SLOTS_BY_ID,
  groupSatisfied,
  isCompileReady,
  isFilled,
  type SlotDef,
} from "./slots.js";
import type { Phase, SlotId, SlotMap } from "./types.js";

export const PHASE_ORDER: Phase[] = [
  "orient",
  "artifact",
  "walkthrough",
  "exceptions",
  "org",
  "firstWork",
  "preview",
];

/** Hard ceiling on operator turns. Past this we build with defaults. */
export const MAX_TURNS = 8;
/** Below this gain, another question is not worth the operator's time. */
export const GAIN_THRESHOLD = 0.22;

export interface Decision {
  action: "ask" | "compile";
  slot?: SlotDef;
  phase: Phase;
  gain: number;
  /** Slots still open, best first. Surfaced to the UI as remaining gaps. */
  gaps: SlotId[];
}

function confidenceOf(slots: SlotMap, id: SlotId): number {
  const cur = slots[id];
  if (!cur || !cur.value.trim()) return 0;
  return Math.max(0, Math.min(1, cur.confidence));
}

/** Fraction of a slot's dependencies that are satisfied. Gates premature depth. */
function depsSatisfied(slots: SlotMap, def: SlotDef): number {
  if (def.dependsOn.length === 0) return 1;
  const met = def.dependsOn.filter((d) => isFilled(slots, d)).length;
  return met / def.dependsOn.length;
}

/** A slot is only "open" if asking about it is even a possibility. */
function isOpen(slots: SlotMap, def: SlotDef): boolean {
  if (isFilled(slots, def.id)) return false;
  if (def.oneOf && groupSatisfied(slots, def.oneOf)) return false;
  return def.fillFrom.includes("ask");
}

/**
 * The phase we are in is the earliest phase that still has an unmet, askable,
 * high-weight slot. Phases are a floor, not a script: a rich first answer that
 * fills orient through org jumps straight to `firstWork`.
 */
export function currentPhase(slots: SlotMap): Phase {
  for (const phase of PHASE_ORDER) {
    if (phase === "preview") continue;
    const stillOpen = SLOTS.filter(
      (s) => s.phase === phase && s.mapsToWeight >= 0.5 && isOpen(slots, s),
    );
    if (stillOpen.length > 0) return phase;
  }
  return "preview";
}

/**
 * Slots we may ask about now: the current phase, one phase of lookahead so a
 * confident operator is never stalled, plus any required slot regardless of
 * phase - a missing requirement must never be unreachable.
 */
function askableSlots(slots: SlotMap, phase: Phase): SlotDef[] {
  const maxPhaseIndex = PHASE_ORDER.indexOf(phase);
  return SLOTS.filter((def) => {
    if (!isOpen(slots, def)) return false;
    if (def.required) return true;
    return PHASE_ORDER.indexOf(def.phase) <= maxPhaseIndex + 1;
  });
}

/**
 * gain = mapsToWeight * (1 - confidence) * depsSatisfied * recencyBoost
 *
 * recencyBoost favours slots in the phase we are actually in, so the interview
 * reads as one coherent thread rather than a shuffled quiz.
 */
export function scoreSlot(slots: SlotMap, def: SlotDef, phase: Phase): number {
  const uncertainty = 1 - confidenceOf(slots, def.id);
  const deps = depsSatisfied(slots, def);
  const recencyBoost = def.phase === phase ? 1 : 0.6;
  const requiredBoost = def.required ? 1.25 : 1;
  return def.mapsToWeight * uncertainty * deps * recencyBoost * requiredBoost;
}

export function decide(slots: SlotMap, turns: number): Decision {
  const phase = currentPhase(slots);
  const candidates = askableSlots(slots, phase)
    .map((def) => ({ def, gain: scoreSlot(slots, def, phase) }))
    .sort((a, b) => b.gain - a.gain);

  const gaps = candidates.map((c) => c.def.id);
  const best = candidates[0];

  if (turns >= MAX_TURNS || !best || best.gain < GAIN_THRESHOLD) {
    return { action: "compile", phase, gain: best?.gain ?? 0, gaps };
  }
  // Once everything required is in hand, only a genuinely strong question earns
  // another turn.
  if (isCompileReady(slots) && best.gain < GAIN_THRESHOLD * 2.5) {
    return { action: "compile", phase, gain: best.gain, gaps };
  }
  return { action: "ask", slot: best.def, phase, gain: best.gain, gaps };
}

export function describeGaps(slots: SlotMap): string {
  const phase = currentPhase(slots);
  return askableSlots(slots, phase)
    .map((d) => `${d.id}: ${d.intent}`)
    .join("\n");
}

export function slotIntent(id: SlotId): string {
  return SLOTS_BY_ID.get(id)?.intent ?? "";
}
