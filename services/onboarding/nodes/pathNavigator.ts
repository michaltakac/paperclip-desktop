// Decide what to learn next. Pure scoring, no model call.

import { busFor } from "../bus.js";
import { decide } from "../pathways.js";
import { canCreateEarly } from "../slots.js";
import type { OnboardingStateType } from "../state.js";

export async function pathNavigatorNode(
  state: OnboardingStateType,
): Promise<Partial<OnboardingStateType>> {
  const bus = busFor(state.threadId);
  const decision = state.forceCompile
    ? { ...decide(state.slots, state.turns), action: "compile" as const }
    : decide(state.slots, state.turns);

  bus.emit({ type: "phase", phase: decision.phase, turns: state.turns });
  bus.emit({ type: "ready", canCreate: canCreateEarly(state.slots) });

  return { decision };
}
