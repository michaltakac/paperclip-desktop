// The interview names crafts in the operator's words, but Paperclip only
// accepts a fixed role enum. Anything that fails to map is rejected by the API
// at create time, so every specialist has to land somewhere.

import test from "node:test";
import assert from "node:assert/strict";
import { PAPERCLIP_ROLES, toPaperclipRole } from "../services/onboarding/dist/roles.js";

test("crafts from a real interview map onto roles the API accepts", () => {
  const cases = [
    ["ceo", "Chief Executive Officer", "ceo"],
    ["brand-copywriter", "Brand Copywriter", "cmo"],
    ["brand-designer", "Brand Designer", "designer"],
    ["web-developer", "Web Developer", "engineer"],
    ["qa-reviewer", "Quality Reviewer", "qa"],
    ["ops-coordinator", "Delivery Coordinator", "pm"],
    ["market-researcher", "Market Researcher", "researcher"],
    ["social-media-manager", "Social Media Manager", "cmo"],
    ["security-lead", "Security Lead", "security"],
    ["bookkeeper", "Bookkeeper", "cfo"],
  ];

  for (const [slug, title, expected] of cases) {
    assert.equal(toPaperclipRole(slug, title), expected, `${slug} should map to ${expected}`);
  }
});

test("every mapping is a role the server enum contains", () => {
  const valid = new Set(PAPERCLIP_ROLES);
  const crafts = [
    "sommelier",
    "dungeon-master",
    "",
    "brand-copywriter",
    "growth-hacker",
    "podcast-editor",
  ];

  for (const craft of crafts) {
    assert.ok(valid.has(toPaperclipRole(craft)), `${craft} produced an invalid role`);
  }
});

test("an unrecognised craft becomes general rather than being dropped", () => {
  assert.equal(toPaperclipRole("sommelier", "Wine Steward"), "general");
  assert.equal(toPaperclipRole(null, undefined, ""), "general");
});

test("the role and title outvote a stray word in the capabilities sentence", () => {
  // "test" would otherwise pull this designer into QA.
  assert.equal(
    toPaperclipRole("designer", "Product Designer", "Runs usability tests on every flow."),
    "designer",
  );
});
