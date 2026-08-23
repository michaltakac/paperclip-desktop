// Minimal .env loader for the Premium shell.
//
// Keys (OpenRouter, ElevenLabs) are read here in the main process and never
// cross the IPC boundary into the renderer.

import fs from "node:fs";
import path from "node:path";

let loaded = false;

function parse(contents: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rawLine of contents.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim().replace(/^export\s+/, "");
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key) out[key] = value;
  }
  return out;
}

/** Load project-root `.env` without clobbering variables already in the environment. */
export function loadEnv(): void {
  if (loaded) return;
  loaded = true;

  const candidates = [
    path.resolve(__dirname, "..", "..", ".env"),
    path.resolve(process.cwd(), ".env"),
    path.resolve(process.resourcesPath ?? "", ".env"),
  ];

  for (const candidate of candidates) {
    try {
      if (!fs.existsSync(candidate)) continue;
      const parsed = parse(fs.readFileSync(candidate, "utf8"));
      for (const [key, value] of Object.entries(parsed)) {
        if (process.env[key] === undefined) process.env[key] = value;
      }
      return;
    } catch {
      // A missing or unreadable .env is not fatal; features degrade instead.
    }
  }
}

export function envFlags(): { openrouter: boolean; elevenlabs: boolean } {
  loadEnv();
  return {
    openrouter: Boolean(process.env.OPENROUTER_API_KEY),
    elevenlabs: Boolean(process.env.ELEVENLABS_API_KEY),
  };
}
