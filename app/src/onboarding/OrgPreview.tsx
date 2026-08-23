import { useState } from "react";
import { colorForId } from "../lib/status";
import { Avatar } from "../components/ui";
import type { CandidateSkill, CompanyPlan } from "../lib/onboarding";

/**
 * The last screen before the company exists. Everything here is an inference
 * the operator can glance at and correct, rather than a form they had to fill.
 */
export function OrgPreview({
  plan,
  skills,
  busy,
  error,
  onCreate,
  onKeepTalking,
}: {
  plan: CompanyPlan;
  skills: CandidateSkill[];
  busy: boolean;
  error: string | null;
  onCreate: (companyName: string) => void;
  onKeepTalking: () => void;
}) {
  const [name, setName] = useState(plan.companyName);
  const ceo = plan.agents.find((a) => a.reportsTo === null);
  const reports = plan.agents.filter((a) => a.reportsTo !== null);

  return (
    <div className="ob-preview">
      <div className="ob-preview__head">
        <div className="ob-preview__eyebrow">Ready to create</div>
        <input
          className="ob-preview__name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          spellCheck={false}
          aria-label="Company name"
        />
        <p className="ob-preview__desc">{plan.description}</p>
      </div>

      <div className="ob-preview__org">
        {ceo && <AgentCard agent={ceo} lead />}
        <div className="ob-preview__reports">
          {reports.map((agent) => (
            <AgentCard key={agent.slug} agent={agent} />
          ))}
        </div>
      </div>

      <div className="ob-preview__cols">
        <section>
          <div className="ob-preview__subhead">First project</div>
          <div className="ob-preview__project">
            <strong>{plan.projectName}</strong>
            <p>{plan.projectSummary}</p>
          </div>
          {plan.tasks.length > 0 && (
            <ul className="ob-preview__tasks">
              {plan.tasks.map((task) => (
                <li key={task.slug}>
                  <span className={`ob-prio ob-prio--${task.priority}`} />
                  <span className="ob-preview__task-title">{task.title}</span>
                  <span className="ob-preview__task-owner">{task.assignee}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section>
          <div className="ob-preview__subhead">Skills to install</div>
          {skills.length === 0 ? (
            <p className="ob-preview__none">No matching skills found — you can add them later.</p>
          ) : (
            <ul className="ob-preview__skills">
              {skills.map((skill) => (
                <li key={skill.key} title={skill.key}>
                  <span className="ob-preview__skill-name">{skill.name}</span>
                  <span className="ob-preview__skill-key">{skill.key}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {error && <div className="connect__error" style={{ marginTop: 16 }}>{error}</div>}

      <div className="ob-preview__actions">
        <button className="btn btn--ghost" onClick={onKeepTalking} disabled={busy}>
          Keep talking
        </button>
        <button
          className="btn btn--primary"
          onClick={() => onCreate(name.trim() || plan.companyName)}
          disabled={busy || !name.trim()}
        >
          {busy ? <span className="spinner" /> : "Create this company"}
        </button>
      </div>
    </div>
  );
}

function AgentCard({
  agent,
  lead = false,
}: {
  agent: CompanyPlan["agents"][number];
  lead?: boolean;
}) {
  return (
    <div className={`ob-agent ${lead ? "ob-agent--lead" : ""}`}>
      <Avatar name={agent.name} color={colorForId(agent.slug)} size={34} />
      <div className="ob-agent__meta">
        <div className="ob-agent__name">{agent.name}</div>
        <div className="ob-agent__title">{agent.title}</div>
        {agent.capabilities && <div className="ob-agent__cap">{agent.capabilities}</div>}
        {agent.skills.length > 0 && (
          <div className="ob-agent__skills">
            {agent.skills.map((skill) => (
              <span key={skill} className="ob-agent__skill">
                {skill.split("/").pop()}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
