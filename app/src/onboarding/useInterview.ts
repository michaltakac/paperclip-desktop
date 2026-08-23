import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  onboardBridge,
  type ApplyResult,
  type CandidateSkill,
  type CompanyPlan,
  type InterviewEvent,
  type MediaDescriptor,
  type ResearchNote,
  type SlotMap,
} from "../lib/onboarding";

export type InterviewStatus =
  | "starting"
  | "waiting"
  | "thinking"
  | "preview"
  | "applying"
  | "applied"
  | "failed";

export interface ChatMessage {
  id: string;
  role: "agent" | "operator";
  text: string;
  media?: MediaDescriptor[];
}

export interface Chip {
  id: string;
  label: string;
  status: "running" | "done" | "error";
}

export interface InterviewState {
  status: InterviewStatus;
  messages: ChatMessage[];
  slots: SlotMap;
  chips: Chip[];
  skills: CandidateSkill[];
  research: ResearchNote[];
  plan: CompanyPlan | null;
  files: Record<string, string>;
  canCreate: boolean;
  turns: number;
  error: string | null;
  applyResult: ApplyResult | null;
}

let messageSeq = 0;
function nextId(): string {
  messageSeq += 1;
  return `m${messageSeq}`;
}

/**
 * Owns one setup interview: the transcript, the live brief, and the transition
 * into the org preview. Voice is layered on top by the page, not here.
 */
export function useInterview(onAgentMessage?: (text: string) => void) {
  const [state, setState] = useState<InterviewState>({
    status: "starting",
    messages: [],
    slots: {},
    chips: [],
    skills: [],
    research: [],
    plan: null,
    files: {},
    canCreate: false,
    turns: 0,
    error: null,
    applyResult: null,
  });

  const threadRef = useRef<string | null>(null);
  const speakRef = useRef(onAgentMessage);
  speakRef.current = onAgentMessage;

  const applyEvent = useCallback((event: InterviewEvent) => {
    setState((prev) => {
      switch (event.type) {
        case "message":
          return {
            ...prev,
            messages: [
              ...prev.messages,
              { id: nextId(), role: "agent", text: event.text, media: event.media },
            ],
          };
        case "slots":
          return { ...prev, slots: { ...prev.slots, ...event.slots } };
        case "subagent": {
          const chips = prev.chips.filter((c) => c.id !== event.id);
          // Finished work stays visible for a beat so the operator sees what ran.
          return {
            ...prev,
            chips: [...chips, { id: event.id, label: event.label, status: event.status }],
          };
        }
        case "phase":
          return { ...prev, turns: event.turns };
        case "skills":
          return { ...prev, skills: event.skills };
        case "research":
          return { ...prev, research: event.notes };
        case "preview":
          return {
            ...prev,
            plan: event.plan,
            files: event.files,
            skills: event.skills,
            status: "preview",
          };
        case "ready":
          return { ...prev, canCreate: event.canCreate };
        case "error":
          return { ...prev, error: event.message };
        default:
          return prev;
      }
    });

    if (event.type === "message") speakRef.current?.(event.text);
  }, []);

  // Subscribe before starting so the opening turn cannot be missed.
  useEffect(() => {
    const unsubscribe = onboardBridge().onEvent(({ threadId, event }) => {
      if (threadRef.current && threadId !== threadRef.current) return;
      applyEvent(event);
    });
    return unsubscribe;
  }, [applyEvent]);

  // One interview per mount. Without this guard StrictMode's double effect
  // opens a second service thread and asks the opening question twice.
  const startedRef = useRef(false);
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    (async () => {
      try {
        const res = await onboardBridge().start();
        if (!res.ok || !res.threadId) {
          setState((prev) => ({
            ...prev,
            status: "failed",
            error: res.error ?? "Could not reach the setup service.",
          }));
          return;
        }
        threadRef.current = res.threadId;
        setState((prev) => ({
          ...prev,
          status: "waiting",
          messages: res.message
            ? [...prev.messages, { id: nextId(), role: "agent", text: res.message }]
            : prev.messages,
        }));
        if (res.message) speakRef.current?.(res.message);
      } catch (error) {
        setState((prev) => ({
          ...prev,
          status: "failed",
          error: error instanceof Error ? error.message : String(error),
        }));
      }
    })();
  }, []);

  const send = useCallback(async (text: string) => {
    const threadId = threadRef.current;
    const trimmed = text.trim();
    if (!threadId || !trimmed) return;

    setState((prev) => ({
      ...prev,
      status: "thinking",
      chips: [],
      error: null,
      messages: [...prev.messages, { id: nextId(), role: "operator", text: trimmed }],
    }));

    const res = await onboardBridge().reply({ threadId, text: trimmed });
    setState((prev) => ({
      ...prev,
      status: prev.plan ? "preview" : "waiting",
      error: res.ok ? prev.error : (res.error ?? "That turn failed."),
    }));
  }, []);

  /** Skip the rest of the interview and build from what we already know. */
  const buildNow = useCallback(async () => {
    const threadId = threadRef.current;
    if (!threadId) return;
    setState((prev) => ({ ...prev, status: "thinking", chips: [], error: null }));
    const res = await onboardBridge().reply({ threadId, forceCompile: true });
    setState((prev) => ({
      ...prev,
      status: prev.plan ? "preview" : "waiting",
      error: res.ok ? prev.error : (res.error ?? "Could not assemble the company."),
    }));
  }, []);

  const apply = useCallback(async (companyName?: string) => {
    const threadId = threadRef.current;
    if (!threadId) return;
    setState((prev) => ({ ...prev, status: "applying", error: null }));
    const result = await onboardBridge().apply({ threadId, companyName });
    setState((prev) => ({
      ...prev,
      status: result.ok ? "applied" : "preview",
      applyResult: result,
      error: result.ok ? null : (result.error ?? "The company could not be created."),
    }));
    if (result.ok) threadRef.current = null;
  }, []);

  const abort = useCallback(async () => {
    const threadId = threadRef.current;
    threadRef.current = null;
    if (threadId) await onboardBridge().abort(threadId);
  }, []);

  const briefCount = useMemo(
    () => Object.values(state.slots).filter((s) => s.value?.trim()).length,
    [state.slots],
  );

  return { state, send, buildNow, apply, abort, briefCount };
}
