import type { CSSProperties, ReactNode } from "react";
import { Icon } from "./Icon";
import "./RatingScale.css";

type RatingScaleProps = {
  /** Base id: each radio is `${id}-${n}`; `${id}-1` is the target of error links. */
  id: string;
  /** What is being rated, e.g. a skill area's name (shown large). */
  subject: string;
  /** The full question, read before the subject by screen readers (e.g. "How would you rate yourself in"). */
  questionPrefix: string;
  /** Labels of 1, 2, 3, 4 (lowest first). */
  labels: readonly [string, string, string, string];
  value: number | null;
  onChange: (value: number) => void;
  error?: string;
  /** Shown when nothing is chosen yet. */
  emptyText?: ReactNode;
};

/**
 * A 1–4 self-rating as four rising steps, echoing the steps of the SkillMirror logo.
 * Native radios in a fieldset: arrow keys move between steps, and the focus outline shows
 * on the step. The chosen step and those below it fill in; the chosen one also gets a
 * check and bold text, and the status line names it, so colour is never the only signal.
 */
export function RatingScale({ id, subject, questionPrefix, labels, value, onChange, error, emptyText = "Not rated yet" }: RatingScaleProps) {
  const errorId = error ? `${id}-error` : undefined;
  const statusId = `${id}-status`;
  return (
    <fieldset className={error ? "rating rating--invalid" : "rating"} aria-describedby={errorId}>
      <legend className="rating__legend">
        <span className="visually-hidden">{questionPrefix}</span>{" "}
        <span className="rating__subject">{subject}</span>
        <span className="visually-hidden">?</span>
      </legend>
      <p id={statusId} className={value ? "rating__status rating__status--set" : "rating__status"} aria-hidden="true">
        {value ? (
          <>
            <Icon name="check" size={16} />
            {labels[value - 1]}
          </>
        ) : (
          emptyText
        )}
      </p>
      {error && errorId && (
        <p id={errorId} className="rating__error">
          <Icon name="alert" size={16} />
          <span>
            <span className="visually-hidden">Error:</span>{" "}
            {error}
          </span>
        </p>
      )}
      <div className="rating__steps">
        {labels.map((label, index) => {
          const n = index + 1;
          const optionId = `${id}-${n}`;
          const selected = value === n;
          const filled = value !== null && n <= value;
          const className = ["rating__option", filled && "rating__option--filled", selected && "rating__option--selected"].filter(Boolean).join(" ");
          return (
            <label key={n} className={className} htmlFor={optionId} style={{ "--step": n } as CSSProperties}>
              <input
                id={optionId}
                className="rating__input"
                type="radio"
                name={id}
                value={n}
                checked={selected}
                onChange={() => onChange(n)}
                aria-invalid={error ? true : undefined}
              />
              <span className="rating__step" aria-hidden="true">
                <span className="rating__number">{n}</span>
                {selected && <Icon name="check" size={16} className="rating__check" />}
              </span>
              <span className="rating__label">
                <span className="visually-hidden">{n}:</span>{" "}
                {label}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
