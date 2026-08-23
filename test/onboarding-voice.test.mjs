import test from "node:test";
import assert from "node:assert/strict";
import { transcriptFromResponse } from "../dist/premium/onboarding/voice.js";

test("reads the spoken text out of an ElevenLabs transcript", () => {
  assert.equal(transcriptFromResponse({ text: "  We ship on Webflow.  " }), "We ship on Webflow.");
});

test("rejects empty or malformed transcripts", () => {
  assert.equal(transcriptFromResponse(null), null);
  assert.equal(transcriptFromResponse({}), null);
  assert.equal(transcriptFromResponse({ text: "   " }), null);
  assert.equal(transcriptFromResponse({ text: 12 }), null);
});
