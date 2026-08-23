// Estimate the "would-be API cost" of token usage so we can quantify how much
// value subscription-based agents (e.g. Claude Code on a Max plan) deliver for
// free, and how much caching saves.
//
// Prices are approximate public list prices in USD per 1,000,000 tokens and are
// only used for ESTIMATES. They are intentionally easy to update. Where a model
// is unknown, we fall back to a blended rate derived from the instance's own
// real API spend, and finally to a generic default.

export interface ModelRate {
  /** USD per 1M input tokens */
  input: number;
  /** USD per 1M cached input tokens */
  cachedInput: number;
  /** USD per 1M output tokens */
  output: number;
}

// Keyword-matched price table (first match wins, order matters: most specific first).
const PRICE_TABLE: { match: RegExp; rate: ModelRate }[] = [
  // Anthropic Claude
  { match: /opus/, rate: { input: 15, cachedInput: 1.5, output: 75 } },
  { match: /haiku/, rate: { input: 0.8, cachedInput: 0.08, output: 4 } },
  { match: /sonnet/, rate: { input: 3, cachedInput: 0.3, output: 15 } },
  // OpenAI GPT-5 / codex family
  { match: /gpt-5.*mini|gpt-5-mini/, rate: { input: 0.25, cachedInput: 0.025, output: 2 } },
  { match: /gpt-5|codex/, rate: { input: 1.25, cachedInput: 0.125, output: 10 } },
  // OpenAI 4.1 / 4o
  { match: /4\.1-?mini|gpt-4\.1-mini/, rate: { input: 0.4, cachedInput: 0.1, output: 1.6 } },
  { match: /4\.1|gpt-4\.1/, rate: { input: 2, cachedInput: 0.5, output: 8 } },
  { match: /4o-?mini/, rate: { input: 0.15, cachedInput: 0.075, output: 0.6 } },
  { match: /4o|gpt-4o/, rate: { input: 2.5, cachedInput: 1.25, output: 10 } },
  // OpenAI reasoning
  { match: /o3-?mini|o4-?mini/, rate: { input: 1.1, cachedInput: 0.275, output: 4.4 } },
  { match: /\bo3\b|\bo1\b/, rate: { input: 15, cachedInput: 7.5, output: 60 } },
  // Google Gemini
  { match: /gemini.*flash/, rate: { input: 0.1, cachedInput: 0.025, output: 0.4 } },
  { match: /gemini.*pro|gemini/, rate: { input: 1.25, cachedInput: 0.3125, output: 5 } },
];

// Used when nothing matches and we have no derived rate (Sonnet-like blend).
const DEFAULT_RATE: ModelRate = { input: 3, cachedInput: 0.3, output: 15 };

export function normalizeModel(model: string | null | undefined): string {
  return (model ?? "").toLowerCase().trim();
}

export function staticRateForModel(model: string | null | undefined): ModelRate | null {
  const norm = normalizeModel(model);
  if (!norm) return null;
  for (const entry of PRICE_TABLE) {
    if (entry.match.test(norm)) return entry.rate;
  }
  return null;
}

export interface TokenUsage {
  inputTokens?: number;
  cachedInputTokens?: number;
  outputTokens?: number;
}

const PER_M = 1_000_000;

/** API-equivalent cost in CENTS for a usage row at the given rate. */
export function estimateApiCostCents(usage: TokenUsage, rate: ModelRate): number {
  const uncachedInput = Math.max(0, (usage.inputTokens ?? 0) - (usage.cachedInputTokens ?? 0));
  const dollars =
    (uncachedInput / PER_M) * rate.input +
    ((usage.cachedInputTokens ?? 0) / PER_M) * rate.cachedInput +
    ((usage.outputTokens ?? 0) / PER_M) * rate.output;
  return dollars * 100;
}

/**
 * Cache savings in CENTS: cached input tokens billed at the cached rate instead
 * of the full input rate.
 */
export function estimateCacheSavingsCents(usage: TokenUsage, rate: ModelRate): number {
  const cached = usage.cachedInputTokens ?? 0;
  const dollars = (cached / PER_M) * (rate.input - rate.cachedInput);
  return Math.max(0, dollars * 100);
}

/**
 * Resolve a rate for a model, preferring the static table, then a blended rate
 * derived from real API spend (cents per (input+output) token), then default.
 */
export function resolveRate(
  model: string | null | undefined,
  derivedBlendedCentsPerToken?: number | null,
): { rate: ModelRate; source: "table" | "derived" | "default" } {
  const fromTable = staticRateForModel(model);
  if (fromTable) return { rate: fromTable, source: "table" };

  if (derivedBlendedCentsPerToken && derivedBlendedCentsPerToken > 0) {
    const perM = derivedBlendedCentsPerToken * PER_M; // cents per 1M tokens
    const usdPerM = perM / 100;
    return {
      rate: { input: usdPerM, cachedInput: usdPerM * 0.1, output: usdPerM },
      source: "derived",
    };
  }

  return { rate: DEFAULT_RATE, source: "default" };
}
