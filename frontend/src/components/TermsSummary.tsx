import { Icon } from "./Icon";
import "./TermsSummary.css";

// The draft summary of the terms and privacy notice that the sign-up consent checkbox
// refers to. The full text is not written yet, so it is labelled "Draft" and links nowhere.
//
// Shown once per screen size: in the brand panel on wide screens ("stage"), and inside
// the form, just above the checkboxes, on phones ("inline"). The hidden copy is
// display:none, so it is neither seen nor read twice.

const points = [
  "SkillMirror is for people aged 18 or older.",
  "We store your email address and a securely hashed password, never the password itself.",
  "Your submissions and feedback are private to you. They are never shared with employers.",
  "To draft AI-assisted feedback, the code and written answers you submit are sent to OpenAI, without your name or email address.",
];

type TermsSummaryProps = {
  variant: "stage" | "inline";
  /** Give the copy that the consent checkbox points to (aria-describedby). */
  id?: string;
};

export function TermsSummary({ variant, id }: TermsSummaryProps) {
  const titleId = `terms-summary-title-${variant}`;
  return (
    <section id={id} className={`terms-summary terms-summary--${variant}`} aria-labelledby={titleId}>
      <p id={titleId} className="terms-summary__title">
        Terms and privacy notice, in short <span className="terms-summary__badge">Draft</span>
      </p>
      <p className="terms-summary__intro">The full text is still being written.</p>
      <ul className="terms-summary__points">
        {points.map((point) => (
          <li key={point}>
            <Icon name="check" size={16} />
            <span>{point}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
