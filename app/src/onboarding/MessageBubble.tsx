import type { ChatMessage } from "./useInterview";

/** Agent turns may carry media; operator turns are always plain text. */
export function MessageBubble({ message, speaking }: { message: ChatMessage; speaking?: boolean }) {
  const isAgent = message.role === "agent";

  return (
    <div className={`ob-msg ob-msg--${message.role}`}>
      {isAgent && (
        <div className={`ob-msg__mark ${speaking ? "is-speaking" : ""}`} aria-hidden>
          <span />
        </div>
      )}
      <div className="ob-msg__body">
        <p className="ob-msg__text">{message.text}</p>
        {message.media && message.media.length > 0 && (
          <div className="ob-msg__media">
            {message.media.map((item, index) =>
              item.kind === "image" ? (
                <img key={index} src={item.url} alt={item.alt ?? ""} loading="lazy" />
              ) : item.kind === "video" ? (
                <video key={index} src={item.url} controls playsInline />
              ) : (
                <audio key={index} src={item.url} controls />
              ),
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function ThinkingBubble({ chips }: { chips: Array<{ id: string; label: string; status: string }> }) {
  return (
    <div className="ob-msg ob-msg--agent">
      <div className="ob-msg__mark is-thinking" aria-hidden>
        <span />
      </div>
      <div className="ob-msg__body">
        <div className="ob-chips">
          {chips.length === 0 ? (
            <span className="ob-chip ob-chip--running">thinking</span>
          ) : (
            chips.map((chip) => (
              <span key={chip.id} className={`ob-chip ob-chip--${chip.status}`}>
                {chip.label}
              </span>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
