import { useEffect, useRef } from "react";
import { Icon } from "./Icon";
import "./ErrorSummary.css";

export type SummaryItem = { fieldId: string; message: string };

type ErrorSummaryProps = {
  title: string;
  /** A problem with the whole form, e.g. "Email or password is incorrect." */
  message?: string;
  /** Field problems; each links to its field. */
  items: SummaryItem[];
  /** Increase after every failed submit: the summary takes focus, so it is read out. */
  focusKey: number;
};

// Shown at the top of a form after a failed submit (the GOV.UK error-summary pattern):
// keyboard and screen-reader users land on it and can jump to each field.
export function ErrorSummary({ title, message, items, focusKey }: ErrorSummaryProps) {
  const ref = useRef<HTMLDivElement>(null);
  const visible = Boolean(message) || items.length > 0;

  useEffect(() => {
    if (focusKey > 0) ref.current?.focus();
  }, [focusKey]);

  if (!visible) return null;

  return (
    <div ref={ref} className="error-summary" tabIndex={-1} aria-labelledby="error-summary-title">
      <h2 id="error-summary-title" className="error-summary__title">
        <Icon name="alert" size={20} />
        {title}
      </h2>
      {message && <p className="error-summary__message">{message}</p>}
      {items.length > 0 && (
        <ul className="error-summary__list">
          {items.map((item) => (
            <li key={item.fieldId}>
              <a
                href={`#${item.fieldId}`}
                onClick={(event) => {
                  event.preventDefault();
                  document.getElementById(item.fieldId)?.focus();
                }}
              >
                {item.message}
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
