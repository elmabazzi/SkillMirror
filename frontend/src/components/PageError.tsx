import { Button } from "./Button";
import { Icon } from "./Icon";
import "./PageMessage.css";

type PageErrorProps = {
  title?: string;
  /** The API's student-facing message (never raw error details). */
  message: string;
  onRetry?: () => void;
};

/** A whole-page problem (the API couldn't be reached, a load failed), with "Try again". */
export function PageError({ title = "We couldn't load this page", message, onRetry }: PageErrorProps) {
  return (
    <main id="main" tabIndex={-1} className="page-message-wrap">
      <div className="page-message page-message--error" role="alert">
        <span className="page-message__icon" aria-hidden="true">
          <Icon name="alert" size={24} />
        </span>
        <h1 className="page-message__title">{title}</h1>
        <p className="page-message__text">{message}</p>
        {onRetry && (
          <div className="page-message__actions">
            <Button onClick={onRetry}>
              <Icon name="retry" size={18} />
              Try again
            </Button>
          </div>
        )}
      </div>
    </main>
  );
}
