// ElevenLabs text-to-speech for the setup agent's turns.
//
// Audio is returned to the renderer as a base64 data URL so the API key never
// leaves the main process and no temp files are written.

import { loadEnv } from "../env";

const API_BASE = "https://api.elevenlabs.io/v1";
// Calm, mid-range narration voice; override per install with ELEVENLABS_VOICE_ID.
const DEFAULT_VOICE = "21m00Tcm4TlvDq8ikWAM";
const DEFAULT_MODEL = "eleven_flash_v2_5";
const MAX_CHARS = 800;

export interface SpeakResult {
  ok: boolean;
  audio?: string;
  error?: string;
}

export interface TranscribeInput {
  mimeType: string;
  data: string;
}

export interface TranscribeResult {
  ok: boolean;
  text?: string;
  error?: string;
}

/** Pull the spoken text out of an ElevenLabs STT payload. */
export function transcriptFromResponse(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const text = (body as { text?: unknown }).text;
  return typeof text === "string" && text.trim() ? text.trim() : null;
}

export async function speak(text: string): Promise<SpeakResult> {
  loadEnv();
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) return { ok: false, error: "ELEVENLABS_API_KEY is not set." };

  const clean = text.trim().slice(0, MAX_CHARS);
  if (!clean) return { ok: false, error: "Nothing to speak." };

  const voice = process.env.ELEVENLABS_VOICE_ID ?? DEFAULT_VOICE;
  const model = process.env.ELEVENLABS_MODEL_ID ?? DEFAULT_MODEL;

  try {
    const res = await fetch(
      `${API_BASE}/text-to-speech/${voice}?output_format=mp3_44100_128`,
      {
        method: "POST",
        headers: {
          "xi-api-key": key,
          "Content-Type": "application/json",
          Accept: "audio/mpeg",
        },
        body: JSON.stringify({
          text: clean,
          model_id: model,
          voice_settings: { stability: 0.45, similarity_boost: 0.75, speed: 1.0 },
        }),
        signal: AbortSignal.timeout(20_000),
      },
    );

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      return { ok: false, error: `ElevenLabs returned ${res.status}. ${detail}`.trim() };
    }

    const buffer = Buffer.from(await res.arrayBuffer());
    return { ok: true, audio: `data:audio/mpeg;base64,${buffer.toString("base64")}` };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Speech-to-text for a recorded operator reply. The renderer sends a base64
 * clip; the key never leaves this process.
 */
export async function transcribe(input: TranscribeInput): Promise<TranscribeResult> {
  loadEnv();
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) return { ok: false, error: "ELEVENLABS_API_KEY is not set." };

  const mimeType = input.mimeType?.trim() || "audio/webm";
  let buffer: Buffer;
  try {
    buffer = Buffer.from(input.data ?? "", "base64");
  } catch {
    return { ok: false, error: "The recording could not be read." };
  }
  if (buffer.length < 200) return { ok: false, error: "That recording was too short to transcribe." };

  const ext = mimeType.includes("wav")
    ? "wav"
    : mimeType.includes("mp4") || mimeType.includes("m4a")
      ? "m4a"
      : mimeType.includes("ogg")
        ? "ogg"
        : "webm";

  const form = new FormData();
  form.append(
    "file",
    new Blob([new Uint8Array(buffer)], { type: mimeType }),
    `reply.${ext}`,
  );
  form.append("model_id", process.env.ELEVENLABS_STT_MODEL ?? "scribe_v2");
  form.append("tag_audio_events", "false");

  try {
    const res = await fetch(`${API_BASE}/speech-to-text`, {
      method: "POST",
      headers: { "xi-api-key": key },
      body: form,
      signal: AbortSignal.timeout(30_000),
    });

    const raw = await res.text();
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }

    if (!res.ok) {
      const detail =
        parsed && typeof parsed === "object" && "detail" in parsed
          ? JSON.stringify((parsed as { detail: unknown }).detail)
          : raw.slice(0, 240);
      return { ok: false, error: `ElevenLabs returned ${res.status}. ${detail}`.trim() };
    }

    const text = transcriptFromResponse(parsed);
    if (!text) return { ok: false, error: "Nothing spoken was recognised." };
    return { ok: true, text };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
