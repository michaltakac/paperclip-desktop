import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { BriefRail } from "../onboarding/BriefRail";
import { MessageBubble, ThinkingBubble } from "../onboarding/MessageBubble";
import { OrgPreview } from "../onboarding/OrgPreview";
import { useInterview } from "../onboarding/useInterview";
import { useVoice } from "../onboarding/useVoice";
import { IconMic, IconSend, IconSound, IconSoundOff } from "../components/icons";

/**
 * The setup interview. Replaces the stock "no companies" dead end with a short
 * conversation that ends in a real org.
 */
export function Onboarding({
  onCreated,
  onCancel,
}: {
  onCreated: (companyId: string | undefined) => void;
  onCancel?: () => void;
}) {
  const voice = useVoice(true);
  const { state, send, buildNow, apply, abort } = useInterview(voice.speak);
  const [draft, setDraft] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const thinking = state.status === "thinking";
  const showPreview = state.status === "preview" || state.status === "applying";

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    // The preview is taller than the viewport, so land on its heading rather
    // than the buttons at its foot.
    const preview = previewRef.current;
    if (preview) {
      const delta = preview.getBoundingClientRect().top - el.getBoundingClientRect().top;
      el.scrollTop = Math.max(0, el.scrollTop + delta - 20);
    } else {
      el.scrollTop = el.scrollHeight;
    }
  }, [state.messages.length, thinking, showPreview]);

  useEffect(() => {
    if (!thinking && !showPreview) inputRef.current?.focus();
  }, [thinking, showPreview]);

  useEffect(() => {
    if (state.status === "applied" && state.applyResult?.ok) {
      onCreated(state.applyResult.companyId);
    }
  }, [state.status, state.applyResult, onCreated]);

  const submit = useCallback(async () => {
    if (thinking) return;
    let text = draft.trim();
    if (voice.listening || voice.transcribing) {
      const spoken = await voice.finishDictation();
      text = (spoken || draft).trim();
    }
    if (!text) return;
    setDraft("");
    void send(text);
  }, [draft, thinking, send, voice]);

  const handleCancel = useCallback(() => {
    voice.stop();
    void abort();
    onCancel?.();
  }, [abort, onCancel, voice]);

  if (state.status === "failed") {
    return (
      <div className="ob">
        <div className="ob__fail">
          <h2>The setup service isn't running</h2>
          <p>{state.error}</p>
          <p className="ob__fail-hint">
            Start it alongside the dashboard with <span className="mono">pnpm dev:premium</span>,
            or on its own with <span className="mono">pnpm onboarding:dev</span>.
          </p>
          {onCancel && (
            <button className="btn btn--ghost" onClick={handleCancel}>
              Back
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="ob">
      <header className="ob__bar">
        <div className="ob__brand">
          <span className="ob__logo">P</span>
          <span className="ob__eyebrow">Setup</span>
        </div>
        <div className="ob__bar-right">
          {voice.available && (
            <button
              className={`icon-btn ${voice.enabled ? "is-on" : ""}`}
              onClick={voice.toggle}
              title={voice.enabled ? "Mute spoken replies" : "Unmute spoken replies"}
            >
              {voice.enabled ? <IconSound /> : <IconSoundOff />}
            </button>
          )}
          {onCancel && (
            <button className="btn btn--ghost btn--sm" onClick={handleCancel}>
              Cancel
            </button>
          )}
        </div>
      </header>

      <div className="ob__body">
        <div className="ob__main">
          <div className="ob__stream" ref={scrollRef}>
            <div className="ob__column">
            {state.messages.map((message) => (
              <MessageBubble
                key={message.id}
                message={message}
                speaking={
                  voice.speaking &&
                  message.role === "agent" &&
                  message.id === state.messages[state.messages.length - 1]?.id
                }
              />
            ))}

            {thinking && <ThinkingBubble chips={state.chips} />}

            {showPreview && state.plan && (
              <div ref={previewRef}>
                <OrgPreview
                  plan={state.plan}
                  skills={state.skills}
                  busy={state.status === "applying"}
                  error={state.error}
                  onCreate={(name) => void apply(name)}
                  onKeepTalking={() => inputRef.current?.focus()}
                />
              </div>
            )}

              {!showPreview && state.error && (
                <div className="connect__error ob__error">{state.error}</div>
              )}
            </div>
          </div>

          <footer className="ob__composer">
            <div className="ob__composer-inner">
              <textarea
                ref={inputRef}
                className="ob__input"
                value={draft}
                rows={1}
                placeholder={
                  thinking
                    ? "Working on that…"
                    : voice.transcribing
                      ? "Turning that into text…"
                      : voice.listening
                        ? "Listening… click the mic when you're done"
                        : "Type your reply, or speak it"
                }
                disabled={thinking || voice.transcribing || state.status === "applying"}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    submit();
                  }
                }}
              />
              {voice.dictationSupported && (
                <button
                  className={`icon-btn ${voice.listening || voice.transcribing ? "is-on" : ""}`}
                  title={
                    voice.transcribing
                      ? "Transcribing"
                      : voice.listening
                        ? "Stop listening"
                        : "Answer out loud"
                  }
                  disabled={thinking || voice.transcribing}
                  onClick={() => {
                    if (voice.listening) void voice.finishDictation();
                    else void voice.startDictation(setDraft);
                  }}
                >
                  <IconMic />
                </button>
              )}
              <button
                className="btn btn--primary btn--icon"
                onClick={() => void submit()}
                disabled={thinking || voice.transcribing || (!draft.trim() && !voice.listening)}
                title="Send"
              >
                <IconSend />
              </button>
            </div>

            {voice.error && <div className="ob__voice-error">{voice.error}</div>}

            {state.canCreate && !showPreview && (
              <button className="ob__shortcut" onClick={() => void buildNow()} disabled={thinking}>
                I've said enough — build it from this
              </button>
            )}
          </footer>
        </div>

        <BriefRail
          slots={state.slots}
          skills={state.skills}
          researching={state.chips.some((c) => c.status === "running")}
        />
      </div>
    </div>
  );
}
