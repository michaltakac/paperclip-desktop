// Paperclip accepts a fixed set of agent roles. The interview, by design, talks
// about craft in the operator's own words ("copywriter", "brand designer"), so
// the designed org keeps a free-form slug for wiring and carries a valid role
// alongside it. An agent whose role does not parse is rejected outright by the
// API, so mapping here is what keeps specialists from silently disappearing at
// create time.

export const PAPERCLIP_ROLES = [
  "ceo",
  "cto",
  "cmo",
  "cfo",
  "security",
  "engineer",
  "designer",
  "pm",
  "qa",
  "devops",
  "researcher",
  "general",
] as const;

export type PaperclipRole = (typeof PAPERCLIP_ROLES)[number];

/**
 * Ordered because the first hit wins. Narrower crafts come before the broad
 * ones that would otherwise swallow them — "brand copywriter" is marketing, not
 * design, so the content row has to be tested before the design row.
 */
const KEYWORDS: Array<[PaperclipRole, RegExp]> = [
  ["ceo", /\b(ceo|chief exec\w*|founder|owner|principal|managing director)\b/],
  ["cto", /\b(cto|chief tech\w*|head of eng\w*|eng\w* lead|tech lead|architect)\b/],
  ["cfo", /\b(cfo|chief financial|finance|controller|bookkeep\w*|account\w*g)\b/],
  ["security", /\b(security|appsec|infosec|compliance|privacy|risk)\b/],
  ["devops", /\b(devops|sre|infra\w*|platform|deploy\w*|release|ops engineer)\b/],
  ["qa", /\b(qa|quality|test\w*|proofread\w*|editor|editing)\b/],
  ["cmo", /\b(cmo|market\w*|content|copy\w*|writer|writing|social|seo|campaign|comms|brand strateg\w*)\b/],
  ["designer", /\b(design\w*|ux|ui|visual|creative|illustrat\w*|art\w*|brand)\b/],
  ["researcher", /\b(research\w*|analy\w*|insight|data|scientist|strateg\w*)\b/],
  ["pm", /\b(pm|product manager|project manager|program manager|producer|coordinat\w*|deliver\w*|operations|operator|ops)\b/],
  ["engineer", /\b(eng\w*|develop\w*|program\w*|coder|coding|software|backend|frontend|full.?stack|build\w*)\b/],
];

function match(text: string): PaperclipRole | null {
  const lower = text.toLowerCase();
  if (!lower.trim()) return null;

  const exact = PAPERCLIP_ROLES.find((role) => new RegExp(`\\b${role}\\b`).test(lower));
  if (exact) return exact;

  for (const [role, pattern] of KEYWORDS) {
    if (pattern.test(lower)) return role;
  }
  return null;
}

/**
 * Map a described craft onto a role Paperclip will accept. Hints are tried in
 * the order given rather than concatenated, so a stray word in a capabilities
 * sentence cannot outvote the role or title. Anything unrecognised becomes
 * `general` rather than being dropped: a specialist with a generic role still
 * carries its real title and instructions.
 */
export function toPaperclipRole(...hints: Array<string | null | undefined>): PaperclipRole {
  for (const hint of hints) {
    if (!hint) continue;
    const role = match(hint);
    if (role) return role;
  }
  return "general";
}
