import {
  estimateApiCostCents,
  estimateCacheSavingsCents,
  normalizeModel,
  resolveRate,
} from "./pricing";

export interface UsageRow {
  model: string;
  billingType: string;
  costCents: number;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
}

export interface BillingAnalysis {
  /** What was actually billed via metered API usage. */
  paidApiCents: number;
  /** Estimated API-equivalent value of subscription usage (the savings). */
  subscriptionValueCents: number;
  /** paid + subscription value — total value delivered. */
  totalValueCents: number;
  /** Share of total value covered by subscriptions (%). */
  savingsPercent: number;
  /** Estimated savings from prompt caching. */
  cacheSavingsCents: number;
  /** Token volume (input + output) by billing type. */
  apiTokens: number;
  subscriptionTokens: number;
  /** Cached vs total input tokens. */
  cachedInputTokens: number;
  totalInputTokens: number;
  /** Whether any model fell back to a non-table price (estimate confidence). */
  hasEstimatedPricing: boolean;
}

function isSubscription(billingType: string): boolean {
  return billingType?.toLowerCase() === "subscription";
}

export function analyzeBilling(rows: UsageRow[]): BillingAnalysis {
  // Derive a blended cents/token rate per model from real API spend.
  const apiCostByModel = new Map<string, { cents: number; tokens: number }>();
  for (const row of rows) {
    if (isSubscription(row.billingType) || row.costCents <= 0) continue;
    const key = normalizeModel(row.model);
    const tokens = (row.inputTokens ?? 0) + (row.outputTokens ?? 0);
    const acc = apiCostByModel.get(key) ?? { cents: 0, tokens: 0 };
    acc.cents += row.costCents;
    acc.tokens += tokens;
    apiCostByModel.set(key, acc);
  }

  let paidApiCents = 0;
  let subscriptionValueCents = 0;
  let cacheSavingsCents = 0;
  let apiTokens = 0;
  let subscriptionTokens = 0;
  let cachedInputTokens = 0;
  let totalInputTokens = 0;
  let hasEstimatedPricing = false;

  for (const row of rows) {
    const derived = apiCostByModel.get(normalizeModel(row.model));
    const blended = derived && derived.tokens > 0 ? derived.cents / derived.tokens : null;
    const { rate, source } = resolveRate(row.model, blended);
    if (source !== "table") hasEstimatedPricing = true;

    const tokens = (row.inputTokens ?? 0) + (row.outputTokens ?? 0);
    cachedInputTokens += row.cachedInputTokens ?? 0;
    totalInputTokens += row.inputTokens ?? 0;
    cacheSavingsCents += estimateCacheSavingsCents(row, rate);

    paidApiCents += row.costCents ?? 0;

    if (isSubscription(row.billingType)) {
      subscriptionValueCents += estimateApiCostCents(row, rate);
      subscriptionTokens += tokens;
    } else {
      apiTokens += tokens;
    }
  }

  const totalValueCents = paidApiCents + subscriptionValueCents;
  const savingsPercent =
    totalValueCents > 0 ? (subscriptionValueCents / totalValueCents) * 100 : 0;

  return {
    paidApiCents,
    subscriptionValueCents,
    totalValueCents,
    savingsPercent,
    cacheSavingsCents,
    apiTokens,
    subscriptionTokens,
    cachedInputTokens,
    totalInputTokens,
    hasEstimatedPricing,
  };
}

export interface RollingWindow {
  label: string;
  hours: number;
  costCents: number;
}

const WINDOW_ORDER = ["1h", "5h", "24h", "7d", "30d"];

export function rollupWindows(
  rows: { window: string; windowHours: number; costCents: number }[],
): RollingWindow[] {
  const map = new Map<string, RollingWindow>();
  for (const row of rows) {
    const existing = map.get(row.window) ?? {
      label: row.window,
      hours: row.windowHours,
      costCents: 0,
    };
    existing.costCents += row.costCents ?? 0;
    map.set(row.window, existing);
  }
  return Array.from(map.values()).sort((a, b) => {
    const ai = WINDOW_ORDER.indexOf(a.label);
    const bi = WINDOW_ORDER.indexOf(b.label);
    if (ai !== -1 && bi !== -1) return ai - bi;
    return a.hours - b.hours;
  });
}
