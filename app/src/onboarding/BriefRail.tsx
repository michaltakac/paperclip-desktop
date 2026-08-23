import { BRIEF_SLOTS, type CandidateSkill, type SlotMap } from "../lib/onboarding";

const SOURCE_LABEL: Record<string, string> = {
  extract: "you said",
  research: "found online",
  infer: "inferred",
  ask: "you said",
  default: "assumed",
};

/**
 * Progress is the brief filling in, never "question 4 of 12". The operator
 * watches the company take shape instead of watching a counter.
 */
export function BriefRail({
  slots,
  skills,
  researching,
}: {
  slots: SlotMap;
  skills: CandidateSkill[];
  researching: boolean;
}) {
  const filled = BRIEF_SLOTS.filter((s) => slots[s.id]?.value?.trim());

  return (
    <aside className="ob-rail">
      <div className="ob-rail__head">
        <span className="ob-rail__title">The brief</span>
        {researching && <span className="ob-rail__pulse" aria-hidden />}
      </div>

      {filled.length === 0 ? (
        <p className="ob-rail__empty">
          Whatever you tell me lands here. When there's enough to build on, you can create the
          company at any point.
        </p>
      ) : (
        <dl className="ob-rail__list">
          {filled.map((slot) => {
            const value = slots[slot.id];
            return (
              <div key={slot.id} className="ob-rail__row">
                <dt>{slot.label}</dt>
                <dd>
                  {value.value}
                  <span className={`ob-rail__src ob-rail__src--${value.source}`}>
                    {SOURCE_LABEL[value.source] ?? value.source}
                  </span>
                </dd>
              </div>
            );
          })}
        </dl>
      )}

      {skills.length > 0 && (
        <div className="ob-rail__skills">
          <div className="ob-rail__subhead">Skills found</div>
          {skills.slice(0, 6).map((skill) => (
            <div key={skill.key} className="ob-rail__skill" title={skill.key}>
              <span className="ob-rail__skill-name">{skill.name}</span>
              <span className="ob-rail__skill-installs">
                {skill.installs.toLocaleString()}
              </span>
            </div>
          ))}
        </div>
      )}
    </aside>
  );
}
