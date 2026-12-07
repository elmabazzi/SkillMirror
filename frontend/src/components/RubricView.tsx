import type { Rubric } from "../api/flow";
import "./RubricView.css";

// The full published rubric of one version: every criterion with its four level
// descriptors (BR-3). Levels describe evidence in the work, never a score (BR-4).

export function RubricView({ rubric, headingLevel = 3 }: { rubric: Rubric; headingLevel?: 3 | 4 }) {
  const Heading = headingLevel === 3 ? "h3" : "h4";
  if (rubric.criteria.length === 0) return <p>This version has no rubric criteria yet.</p>;
  return (
    <div className="rubric">
      <ol className="rubric__scale" aria-label="Rubric levels">
        {rubric.levels.map((l) => (
          <li key={l.level}>
            <span className={`rubric__badge rubric__badge--${l.level}`} aria-hidden="true">
              {l.level}
            </span>
            {l.label}
          </li>
        ))}
      </ol>
      <ul className="rubric__criteria">
        {rubric.criteria.map((c) => (
          <li key={c.code} className="rubric__criterion">
            <Heading className="rubric__name">
              <span className="rubric__code">{c.code}</span> {c.name}
            </Heading>
            <p className="rubric__area">Skill area: {c.skillArea}</p>
            <dl className="rubric__levels">
              {c.levels.map((l) => (
                <div key={l.level} className="rubric__level">
                  <dt>
                    <span className={`rubric__badge rubric__badge--${l.level}`} aria-hidden="true">
                      {l.level}
                    </span>
                    {l.label}
                  </dt>
                  <dd>{l.description}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </div>
  );
}
