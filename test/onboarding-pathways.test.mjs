// The interview's stopping and question-selection rules. These decide how many
// turns an operator spends before they see a company, so they are the part
// worth pinning down.

import test from "node:test";
import assert from "node:assert/strict";
import { decide, currentPhase, MAX_TURNS } from "../services/onboarding/dist/pathways.js";
import { canCreateEarly, isCompileReady } from "../services/onboarding/dist/slots.js";

const said = (value, confidence = 0.9) => ({ value, confidence, source: "extract" });

/** The studio answer from the design notes: one paragraph, six slots. */
const richFirstAnswer = {
  jtbd: said("run a small brand studio, brief to shipped site"),
  domain: said("agency/studio", 0.95),
  artifactUrl: said("https://studio.example"),
  walkthrough: said("brief in Notion, copy, freelance design, review, ship on Webflow"),
  toolsStack: said("Notion, Webflow"),
  handoffs: said("operator reviews everything", 0.85),
  exceptions: said("launch sat three days on review", 0.95),
  rolesMentioned: said("copywriter, designer", 0.85),
};

test("a bare opening turn asks for the job to be done", () => {
  const decision = decide({}, 1);
  assert.equal(decision.action, "ask");
  assert.equal(decision.slot.id, "jtbd");
  assert.equal(decision.phase, "orient");
});

test("a rich answer skips ahead instead of re-asking what it already knows", () => {
  const decision = decide(richFirstAnswer, 1);

  assert.equal(decision.action, "ask");
  assert.equal(decision.slot.id, "firstWeekOutcome");
  assert.equal(currentPhase(richFirstAnswer), "firstWork");

  // None of the six slots they just filled may come back as a question.
  for (const id of Object.keys(richFirstAnswer)) {
    assert.ok(!decision.gaps.includes(id), `${id} was re-asked`);
  }
});

test("research-filled slots are never asked about", () => {
  const withResearch = {
    jtbd: said("run a small brand studio"),
    artifactUrl: said("https://studio.example"),
    domain: { value: "agency/studio", confidence: 0.7, source: "research" },
    audience: { value: "brand clients", confidence: 0.6, source: "research" },
    toolsStack: { value: "Webflow", confidence: 0.6, source: "research" },
  };
  const decision = decide(withResearch, 2);
  assert.ok(!decision.gaps.includes("domain"));
  assert.ok(!decision.gaps.includes("toolsStack"));
});

test("compiles once the required slots are in hand", () => {
  const complete = {
    ...richFirstAnswer,
    firstWeekOutcome: said("Acme landing page live without me reviewing every step"),
  };
  assert.equal(isCompileReady(complete), true);
  assert.equal(decide(complete, 3).action, "compile");
});

test("the turn cap ends the interview even with gaps left", () => {
  const thin = { jtbd: said("do my marketing") };
  assert.equal(decide(thin, MAX_TURNS - 1).action, "ask");
  assert.equal(decide(thin, MAX_TURNS).action, "compile");
});

test("create-early unlocks as soon as there is a job and something to ground it in", () => {
  assert.equal(canCreateEarly({}), false);
  assert.equal(canCreateEarly({ jtbd: said("do my marketing") }), false);
  assert.equal(
    canCreateEarly({ jtbd: said("do my marketing"), walkthrough: said("last week I ...") }),
    true,
  );
  // Either grounding slot satisfies the group.
  assert.equal(
    canCreateEarly({ jtbd: said("do my marketing"), artifactUrl: said("https://x.example") }),
    true,
  );
});

test("every askable gap outranks the one after it", () => {
  const decision = decide({ jtbd: said("ship client sites") }, 1);
  assert.equal(decision.action, "ask");
  assert.ok(decision.gain > 0);
  assert.equal(decision.gaps[0], decision.slot.id);
});
