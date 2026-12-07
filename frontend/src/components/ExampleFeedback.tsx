import { Icon } from "./Icon";
import "./ExampleFeedback.css";

// The sign-in visual: what AI-assisted, rubric-based feedback looks like, in the card
// style of the landing page's product preview. It is clearly an example (badge and
// caption) and says nothing about the person signing in. Text from brand book §8.

const s2Rubric = ["F-1", "HT-1", "A-1", "A-2", "J-1", "Q-1", "Q-2", "W-1"];

export function ExampleFeedback() {
  return (
    <figure className="example-feedback">
      <div className="example-feedback__stack">
        {/* Background card: the published rubric the feedback is based on. Decorative. */}
        <div className="example-feedback__rubric" aria-hidden="true">
          <p className="example-feedback__label">S2 rubric</p>
          <ul className="example-feedback__chips">
            {s2Rubric.map((code) => (
              <li key={code}>{code}</li>
            ))}
          </ul>
        </div>

        <div className="example-feedback__card">
          <div className="example-feedback__top">
            <span className="example-feedback__badge">Example</span>
            <span className="example-feedback__context">S2 · Fix It in Production</span>
          </div>
          <p className="example-feedback__title">
            <Icon name="halfCircle" size={18} className="example-feedback__level-icon" />
            Accessibility — Developing
          </p>
          <div className="example-feedback__meter" aria-hidden="true">
            <span className="is-filled" />
            <span />
            <span />
          </div>
          <p className="example-feedback__text">
            Your fix works with a mouse, but the submit button still can't be reached with the Tab
            key. Rubric criterion A-2 expects interactive elements to be keyboard-operable.
          </p>
          <p className="example-feedback__try">
            <strong>Try this:</strong> replace the clickable <code>&lt;div&gt;</code> with a{" "}
            <code>&lt;button&gt;</code> element.
          </p>
          <p className="example-feedback__note">
            <Icon name="sparkle" size={16} />
            AI-assisted feedback based on the published rubric. A guide, not a grade.
          </p>
        </div>
      </div>
      <figcaption className="example-feedback__caption">
        An example of rubric-based feedback. Yours appears after you submit a simulation.
      </figcaption>
    </figure>
  );
}
