// Verifies the order and shape of the Paperclip writes the setup flow performs,
// and that nothing resembling the setup agent can be hired.

import test from "node:test";
import assert from "node:assert/strict";
import { applyPackage } from "../dist/premium/onboarding/apply.js";

function samplePackage() {
  return {
    plan: {
      companyName: "Velocity Brand Studio",
      slug: "velocity-brand-studio",
      description: "Ships brand launch websites from brief to live.",
      teamSlug: "launch-squad",
      teamName: "Launch Squad",
      projectSlug: "acme-rebrand",
      projectName: "Acme Rebrand",
      projectSummary: "Ship the Acme landing page.",
      agents: [
        {
          slug: "ceo",
          name: "Ada",
          role: "ceo",
          title: "Chief Executive Officer",
          reportsTo: null,
          capabilities: "Owns direction.",
          skills: [],
          instructions: "## Role\n\nYou run the studio.",
        },
        {
          slug: "brand-copywriter",
          name: "Jordan",
          role: "brand-copywriter",
          title: "Brand Copywriter",
          reportsTo: "ceo",
          capabilities: "Writes brand copy.",
          skills: ["intellectronica/agent-skills/notion-api"],
          instructions: "## Role\n\nYou write copy.",
        },
        {
          slug: "setup-agent",
          name: "Setup",
          role: "onboarding",
          title: "Onboarding Interviewer",
          reportsTo: "ceo",
          capabilities: "Should never be hired.",
          skills: [],
          instructions: "## Role\n\nLeak.",
        },
      ],
      tasks: [
        {
          slug: "draft-copy",
          title: "Draft the Acme copy",
          summary: "From the Notion brief.",
          assignee: "brand-copywriter",
          priority: "high",
        },
      ],
    },
    files: {
      "agents/ceo/AGENTS.md": "---\nkind: agent\n---\n## Role\n\nYou run the studio.",
      "agents/brand-copywriter/AGENTS.md": "---\nkind: agent\n---\n## Role\n\nYou write copy.",
    },
    skills: [
      {
        key: "intellectronica/agent-skills/notion-api",
        name: "notion-api",
        installs: 68116,
        why: 'matches "notion"',
      },
    ],
  };
}

function recorder(overrides = {}) {
  const calls = [];
  const call = async (req) => {
    calls.push(req);
    if (overrides[req.path]) return overrides[req.path];
    if (req.path === "/companies") return { ok: true, status: 200, data: { id: "co-1" } };
    if (req.path === "/companies/co-1/agents") {
      // Roles are normalized to the server enum, so they no longer identify an
      // agent uniquely. Names still do.
      return { ok: true, status: 200, data: { id: `agent-${req.body.name.toLowerCase()}` } };
    }
    if (req.path === "/companies/co-1/projects") {
      return { ok: true, status: 200, data: { id: "proj-1" } };
    }
    return { ok: true, status: 200, data: { id: "x" } };
  };
  return { calls, call };
}

test("creates company, skills, agents, project and tasks in dependency order", async () => {
  const { calls, call } = recorder();
  const result = await applyPackage(call, samplePackage());

  assert.equal(result.ok, true);
  assert.equal(result.companyId, "co-1");

  const paths = calls.map((c) => `${c.method} ${c.path}`);
  assert.deepEqual(paths, [
    "POST /companies",
    "POST /companies/co-1/skills/import",
    "POST /companies/co-1/agents",
    "POST /companies/co-1/agents",
    "POST /companies/co-1/projects",
    "POST /companies/co-1/issues",
  ]);

  // Skills land before agents so desiredSkills resolves.
  const skillCall = calls[1];
  assert.equal(skillCall.body.source, "https://skills.sh/intellectronica/agent-skills/notion-api");

  // The CEO is created first, and the report references its real id.
  assert.equal(calls[2].body.role, "ceo");
  assert.equal(calls[2].body.reportsTo, undefined);
  assert.equal(calls[3].body.reportsTo, "agent-ada");

  // A craft the server enum does not know becomes "general" instead of failing
  // validation and losing the agent.
  assert.equal(calls[3].body.role, "general");
  assert.equal(calls[3].body.title, "Brand Copywriter");

  // AGENTS.md travels across as the managed instructions bundle.
  assert.match(calls[3].body.instructionsBundle.files["AGENTS.md"], /You write copy/);

  // New companies wake on demand rather than on a timer.
  assert.equal(calls[3].body.runtimeConfig.heartbeat.enabled, false);

  const issue = calls[5];
  assert.equal(issue.body.assigneeAgentId, "agent-jordan");
  assert.equal(issue.body.projectId, "proj-1");
});

test("never hires the setup agent", async () => {
  const { calls, call } = recorder();
  const result = await applyPackage(call, samplePackage());

  const roles = calls
    .filter((c) => c.path.endsWith("/agents"))
    .map((c) => `${c.body.role} ${c.body.name} ${c.body.title}`);

  for (const role of roles) {
    assert.doesNotMatch(role, /setup|onboard|interviewer|wizard/i);
  }
  assert.equal(roles.length, 2);
  assert.equal(result.agentIds.length, 2);
  assert.match(result.warnings.join(" "), /setup agent/i);
});

test("reports a failed company create without touching anything else", async () => {
  const { calls, call } = recorder({
    "/companies": { ok: false, status: 403, data: null, error: "Forbidden" },
  });
  const result = await applyPackage(call, samplePackage());

  assert.equal(result.ok, false);
  assert.equal(result.error, "Forbidden");
  assert.equal(calls.length, 1);
});

test("a failed agent still lets the rest of the company through", async () => {
  const { calls, call } = recorder({
    "/companies/co-1/projects": { ok: false, status: 500, data: null, error: "boom" },
  });
  const result = await applyPackage(call, samplePackage());

  assert.equal(result.ok, true);
  assert.match(result.warnings.join(" "), /Starter project was not created: boom/);
  // The task is still created, just without a project link.
  const issue = calls.find((c) => c.path.endsWith("/issues"));
  assert.equal(issue.body.projectId, undefined);
});
