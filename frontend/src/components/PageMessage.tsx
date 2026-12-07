import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import "./PageMessage.css";

type PageMessageProps = {
  icon: IconName;
  /** success: done (check); neutral: nothing to show yet, or not for this account. */
  tone?: "success" | "neutral";
  title: string;
  children: ReactNode;
  actions?: ReactNode;
  /** Render as the page's <main> (a whole-page state) or inside an existing page. */
  asMain?: boolean;
};

/** A calm whole-page message: an empty state, "already done" or "not for this account". */
export function PageMessage({ icon, tone = "neutral", title, children, actions, asMain = false }: PageMessageProps) {
  const card = (
    <div className={`page-message page-message--${tone}`}>
      <span className="page-message__icon" aria-hidden="true">
        <Icon name={icon} size={24} />
      </span>
      <h1 className="page-message__title">{title}</h1>
      <div className="page-message__text">{children}</div>
      {actions && <div className="page-message__actions">{actions}</div>}
    </div>
  );
  if (!asMain) return card;
  return (
    <main id="main" tabIndex={-1} className="page-message-wrap">
      {card}
    </main>
  );
}
