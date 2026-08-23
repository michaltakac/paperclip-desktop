// Thin client for the local LangGraph setup service.
//
// Main is the only process that talks to it, and it only ever exchanges
// interview turns and a finished package. The service has no Paperclip
// credentials and no ability to hire.

const DEFAULT_URL = process.env.ONBOARDING_SERVICE_URL ?? "http://127.0.0.1:8788";

export interface OnboardEvent {
  type: string;
  [key: string]: unknown;
}

export interface StartResult {
  threadId: string;
  message: string;
  canCreate: boolean;
}

function baseUrl(): string {
  return (process.env.ONBOARDING_SERVICE_URL ?? DEFAULT_URL).replace(/\/$/, "");
}

export class OnboardingServiceError extends Error {}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${baseUrl()}${path}`, init);
  } catch (error) {
    throw new OnboardingServiceError(
      `The setup service is not running. Start it with \`pnpm dev:premium\` (${
        error instanceof Error ? error.message : String(error)
      }).`,
    );
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new OnboardingServiceError(`Setup service returned ${res.status}. ${detail}`.trim());
  }
  return (await res.json()) as T;
}

export async function health(): Promise<boolean> {
  try {
    const res = await fetch(`${baseUrl()}/health`, {
      signal: AbortSignal.timeout(1500),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function startThread(): Promise<StartResult> {
  return request<StartResult>("/threads", { method: "POST" });
}

export function preview(threadId: string): Promise<{
  slots: Record<string, unknown>;
  pkg: unknown;
  canCreate: boolean;
}> {
  return request(`/threads/${threadId}/preview`);
}

export async function disposeThread(threadId: string): Promise<void> {
  try {
    await fetch(`${baseUrl()}/threads/${threadId}`, { method: "DELETE" });
  } catch {
    // The thread is ephemeral anyway; a failed wipe is not worth surfacing.
  }
}

/**
 * Post an operator turn and forward every server-sent event to `onEvent` as it
 * arrives, so subagent chips light up while the turn is still running.
 */
export async function sendTurn(
  threadId: string,
  body: { text?: string; forceCompile?: boolean },
  onEvent: (event: OnboardEvent) => void,
): Promise<void> {
  const path = body.forceCompile && !body.text ? "compile" : "turns";
  let res: Response;
  try {
    res = await fetch(`${baseUrl()}/threads/${threadId}/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
      body: JSON.stringify(body),
    });
  } catch (error) {
    throw new OnboardingServiceError(
      `Lost the setup service mid-interview (${
        error instanceof Error ? error.message : String(error)
      }).`,
    );
  }

  if (!res.ok || !res.body) {
    const detail = await res.text().catch(() => "");
    throw new OnboardingServiceError(`Setup service returned ${res.status}. ${detail}`.trim());
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let boundary = buffer.indexOf("\n\n");
    while (boundary !== -1) {
      const frame = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      const data = frame
        .split("\n")
        .filter((line) => line.startsWith("data: "))
        .map((line) => line.slice(6))
        .join("");
      if (data) {
        try {
          onEvent(JSON.parse(data) as OnboardEvent);
        } catch {
          // Ignore a malformed frame rather than killing the interview.
        }
      }
      boundary = buffer.indexOf("\n\n");
    }
  }
}
