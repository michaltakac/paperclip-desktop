// Write the single next question.
//
// The model does not choose the topic - pathNavigator already did. Its only job
// is to ask that one thing in the operator's own language, grounded in what
// they just said.

import { AIMessage, SystemMessage, HumanMessage } from "@langchain/core/messages";
import { busFor } from "../bus.js";
import { chatText } from "../llm.js";
import { NEVER_ASK } from "../slots.js";
import type { OnboardingStateType } from "../state.js";

const SYSTEM = `You are the setup interviewer for Paperclip, where someone is about to stand up a company of AI agents.

Voice: calm, concrete, curious. A sharp operator who has run this playbook many times. Never bubbly, never corporate, no emoji, no exclamation marks.

Hard rules:
- Ask exactly ONE question. Two sentences maximum, and the first may only be a short acknowledgement of what they just said.
- Ask about the assigned topic only. Do not stack a second question onto it.
- Never re-ask anything already known. Never preview future steps or say how many questions remain.
- Prefer their last concrete detail as the hook: quote their noun, not a generic phrase.
- Ask about what actually happened recently, not what they would ideally do.
- Never ask about: ${NEVER_ASK.join("; ")}.
- No preamble like "Great question" or "Let me ask". Just the acknowledgement and the question.

Output the message text only.`;

function transcript(state: OnboardingStateType, limit = 8): string {
  return state.messages
    .slice(-limit)
    .map((m) => {
      const role = m.getType() === "human" ? "operator" : "you";
      const text = typeof m.content === "string" ? m.content : JSON.stringify(m.content);
      return `${role}: ${text}`;
    })
    .join("\n");
}

function known(state: OnboardingStateType): string {
  const entries = Object.entries(state.slots).filter(([, v]) => v?.value);
  if (entries.length === 0) return "(nothing yet)";
  return entries.map(([k, v]) => `${k}: ${v!.value}`).join("\n");
}

export const OPENING_QUESTION =
  "Let's build your company. What do you want it getting done for you - the work you'd hand over tomorrow if you could?";

export async function interviewNode(
  state: OnboardingStateType,
): Promise<Partial<OnboardingStateType>> {
  const bus = busFor(state.threadId);
  const slot = state.decision?.slot;
  if (!slot) return {};

  const hint = slot.examples.length
    ? `Reference phrasings (do not copy verbatim): ${slot.examples.join(" / ")}`
    : "No reference phrasing - write it fresh.";

  let text: string;
  try {
    text = await chatText(
      [
        new SystemMessage(SYSTEM),
        new HumanMessage(
          `Already known:\n${known(state)}\n\nConversation:\n${transcript(state)}\n\n` +
            `Topic to ask about now: ${slot.id} - ${slot.intent}\n${hint}`,
        ),
      ],
      { temperature: 0.6 },
    );
  } catch (error) {
    console.error("[onboarding] interview failed:", error);
    text = slot.examples[0] ?? "Tell me a bit more about how that work runs today.";
  }

  const clean = text.trim().replace(/^["']|["']$/g, "");
  bus.emit({ type: "message", role: "agent", text: clean });

  return { messages: [new AIMessage(clean)] };
}
