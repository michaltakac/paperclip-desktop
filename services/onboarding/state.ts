import { Annotation, messagesStateReducer } from "@langchain/langgraph";
import type { BaseMessage } from "@langchain/core/messages";
import type { Decision } from "./pathways.js";
import type {
  CandidateSkill,
  CompanyPackage,
  ResearchNote,
  SlotId,
  SlotMap,
} from "./types.js";

/**
 * Slots are written by several nodes in the same superstep (extraction,
 * research and skill scouting all run in parallel), so the reducer keeps the
 * more confident value rather than letting the last writer win.
 */
function mergeSlots(current: SlotMap, update: SlotMap): SlotMap {
  const out: SlotMap = { ...current };
  for (const [key, incoming] of Object.entries(update) as Array<[SlotId, SlotMap[SlotId]]>) {
    if (!incoming || !incoming.value?.trim()) continue;
    const existing = out[key];
    if (!existing || incoming.confidence >= existing.confidence) {
      out[key] = incoming;
    }
  }
  return out;
}

function mergeSkills(current: CandidateSkill[], update: CandidateSkill[]): CandidateSkill[] {
  const byKey = new Map(current.map((s) => [s.key, s]));
  for (const skill of update) byKey.set(skill.key, skill);
  return [...byKey.values()].sort((a, b) => b.installs - a.installs).slice(0, 12);
}

export const OnboardingState = Annotation.Root({
  messages: Annotation<BaseMessage[]>({
    reducer: messagesStateReducer,
    default: () => [],
  }),
  slots: Annotation<SlotMap>({
    reducer: mergeSlots,
    default: () => ({}),
  }),
  turns: Annotation<number>({
    reducer: (a, b) => Math.max(a ?? 0, b ?? 0),
    default: () => 0,
  }),
  research: Annotation<ResearchNote[]>({
    reducer: (a, b) => [...a, ...b].slice(-8),
    default: () => [],
  }),
  candidateSkills: Annotation<CandidateSkill[]>({
    reducer: mergeSkills,
    default: () => [],
  }),
  decision: Annotation<Decision | null>({
    reducer: (_a, b) => b,
    default: () => null,
  }),
  pkg: Annotation<CompanyPackage | null>({
    reducer: (_a, b) => b,
    default: () => null,
  }),
  /** Operator pressed "create it with this" before the interview ran its course. */
  forceCompile: Annotation<boolean>({
    reducer: (_a, b) => b,
    default: () => false,
  }),
  threadId: Annotation<string>({
    reducer: (_a, b) => b,
    default: () => "",
  }),
});

export type OnboardingStateType = typeof OnboardingState.State;
