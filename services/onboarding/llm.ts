// OpenRouter-backed models for the setup interview.
//
// Lenient JSON parsing rather than provider-specific structured output, so the
// model can be swapped through OPENROUTER_MODEL without the graph caring.

import { ChatOpenAI } from "@langchain/openai";
import type { BaseMessageLike } from "@langchain/core/messages";

const BASE_URL = "https://openrouter.ai/api/v1";

const FALLBACK_MODEL = "anthropic/claude-sonnet-4.5";

/** Read lazily so `.env` loading order cannot pin the wrong model. */
function defaultModel(): string {
  return process.env.OPENROUTER_MODEL ?? FALLBACK_MODEL;
}

function apiKey(): string {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) {
    throw new Error(
      "OPENROUTER_API_KEY is not set. Add it to .env at the project root.",
    );
  }
  return key;
}

export function chatModel(
  model?: string,
  temperature = 0.4,
  maxTokens?: number,
): ChatOpenAI {
  return new ChatOpenAI({
    model: model ?? defaultModel(),
    apiKey: apiKey(),
    temperature,
    maxTokens,
    maxRetries: 2,
    configuration: {
      baseURL: BASE_URL,
      defaultHeaders: {
        "HTTP-Referer": "https://github.com/aronprins/paperclip-desktop",
        "X-Title": "Paperclip Premium Setup",
      },
    },
  });
}

export async function chatText(
  messages: BaseMessageLike[],
  opts: { model?: string; temperature?: number; maxTokens?: number } = {},
): Promise<string> {
  const res = await chatModel(opts.model, opts.temperature ?? 0.4, opts.maxTokens).invoke(
    messages,
  );
  return typeof res.content === "string"
    ? res.content
    : res.content
        .map((part) => ("text" in part && typeof part.text === "string" ? part.text : ""))
        .join("");
}

/**
 * Models writing markdown into a JSON field routinely emit raw newlines inside
 * string literals, which is invalid JSON. Escape control characters that occur
 * inside strings rather than throwing the whole response away.
 */
function repairControlChars(json: string): string {
  let out = "";
  let inString = false;
  let escaped = false;

  for (const ch of json) {
    if (inString) {
      if (escaped) {
        escaped = false;
        out += ch;
        continue;
      }
      if (ch === "\\") {
        escaped = true;
        out += ch;
        continue;
      }
      if (ch === '"') {
        inString = false;
        out += ch;
        continue;
      }
      if (ch === "\n") out += "\\n";
      else if (ch === "\r") out += "\\r";
      else if (ch === "\t") out += "\\t";
      else out += ch;
      continue;
    }
    if (ch === '"') inString = true;
    out += ch;
  }
  return out;
}

/** Pull the first balanced JSON object or array out of a model response. */
export function extractJson(raw: string): unknown {
  const text = raw.replace(/```(?:json)?/gi, "").trim();
  const start = text.search(/[[{]/);
  if (start === -1) throw new Error("No JSON found in model response.");

  const open = text[start];
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === open) depth += 1;
    else if (ch === close) {
      depth -= 1;
      if (depth === 0) {
        const slice = text.slice(start, i + 1);
        try {
          return JSON.parse(slice);
        } catch {
          return JSON.parse(repairControlChars(slice));
        }
      }
    }
  }
  throw new Error("Unterminated JSON in model response.");
}

export async function chatJson<T>(
  messages: BaseMessageLike[],
  opts: { model?: string; temperature?: number; maxTokens?: number } = {},
): Promise<T> {
  const raw = await chatText(messages, { temperature: 0.2, ...opts });
  return extractJson(raw) as T;
}
