import { useCallback, useRef, useState } from "react";
import { Link, Navigate, useParams } from "react-router";
import { ApiError } from "../api/client";
import { type Feedback, type FeedbackItem, getFeedback, getSubmission, reportFeedbackItem, type SubmissionDetails } from "../api/flow";
import { Button } from "../components/Button";
import { buttonClassName } from "../components/buttonClassName";
import { Icon } from "../components/Icon";
import { PageError } from "../components/PageError";
import { PageLoading } from "../components/PageStatus";
import { PlaceholderFeedbackBanner } from "../components/PlaceholderFeedbackBanner";
import { StudentPage } from "../components/StudentPage";
import { GENERIC_ERROR, useApiResource } from "../hooks/useApiResource";
import { usePageTitle } from "../hooks/usePageTitle";
import "./FeedbackPage.css";

// Flow-1 step 9: the per-criterion feedback of the student's own submission. One level
// (0–3) per rubric criterion, with evidence, a suggestion and what strong work looks
// like. Deliberately NO total, average, percentage, ranking or verdict (BR-4). Each item
// can be reported for human review (BR-6); the API accepts reports from the owner only.

type Loaded = { notReady: true } | { notReady: false; submission: SubmissionDetails; feedback: Feedback };

export function FeedbackPage() {
  const { submissionId } = useParams();
  const id = Number(submissionId);
  const load = useCallback(
    async (signal: AbortSignal): Promise<Loaded> => {
      const submission = await getSubmission(id, signal);
      try {
        return { notReady: false, submission, feedback: await getFeedback(id, signal) };
      } catch (error) {
        if (error instanceof ApiError && error.code === "feedback_not_ready") return { notReady: true };
        throw error;
      }
    },
    [id],
  );
  const resource = useApiResource(load);
  usePageTitle(resource.status === "ready" && !resource.data.notReady ? `Feedback: ${resource.data.submission.simulation.code}` : "Your feedback");

  if (resource.status === "loading") return <PageLoading>Loading your feedback…</PageLoading>;
  if (resource.status === "error") return <PageError title="We couldn't load your feedback" message={resource.error} onRetry={resource.reload} />;
  // Not evaluated yet: the status page shows where it stands.
  if (resource.data.notReady) return <Navigate to={`/submissions/${id}`} replace />;
  return <FeedbackView submission={resource.data.submission} feedback={resource.data.feedback} />;
}

/** "AI-assisted feedback — an estimate, not a grade." (the API's label, as a sentence). */
const asSentence = (text: string) => (text.endsWith(".") ? text : `${text}.`);

function FeedbackView({ submission, feedback }: { submission: SubmissionDetails; feedback: Feedback }) {
  const { simulation } = submission;
  return (
    <StudentPage
      eyebrow={`${simulation.code} · Attempt ${submission.attemptNumber} · Feedback`}
      title={simulation.title}
      lead="Feedback for each rubric criterion: what we saw in your work, what to try next, and what strong work looks like."
      bandExtra={
        <p className="feedback-label">
          <Icon name="sparkle" size={18} />
          {asSentence(feedback.label)}
        </p>
      }
    >
      <div className="feedback">
        <PlaceholderFeedbackBanner feedback={feedback} />

        <div className="feedback__top">
          <section className="feedback-card feedback-glance" aria-labelledby="feedback-glance">
            <h2 id="feedback-glance" className="feedback__heading">
              At a glance
            </h2>
            <p className="feedback__muted">One level per criterion. Levels describe the evidence in this submission; they are not added up.</p>
            <ul className="feedback-glance__list">
              {feedback.items.map((item) => (
                <li key={item.feedbackItemId}>
                  <a href={`#criterion-${item.criterionCode}`}>
                    <span className="feedback-code">{item.criterionCode}</span>
                    <span className="feedback-glance__name">{item.criterionName}</span>
                  </a>
                  <LevelBadge level={item.level} label={item.levelLabel} compact />
                </li>
              ))}
            </ul>
          </section>

          <section className="feedback-card feedback-attempts" aria-labelledby="feedback-attempts">
            <h2 id="feedback-attempts" className="feedback__heading">
              Your attempts
            </h2>
            <dl className="feedback-attempts__facts">
              <div>
                <dt>Used</dt>
                <dd>{feedback.attemptsUsed}</dd>
              </div>
              <div>
                <dt>Remaining</dt>
                <dd>{feedback.attemptsRemaining}</dd>
              </div>
            </dl>
            <p className="feedback__muted">
              AI tools: {feedback.aiUseDeclaration.used ? "you declared that you used them." : "you declared that you didn't use them."}
            </p>
            <div className="feedback-attempts__actions">
              {feedback.attemptsRemaining > 0 && (
                <Link to={`/simulations/${simulation.id}/submit`} className={buttonClassName({ block: true })}>
                  Submit another attempt
                </Link>
              )}
              <Link to={`/simulations/${simulation.id}`} className={buttonClassName({ variant: "secondary", block: true })}>
                Back to the brief
              </Link>
              <Link to="/dashboard" className={buttonClassName({ variant: "secondary", block: true })}>
                Back to your dashboard
              </Link>
            </div>
          </section>
        </div>

        <section aria-labelledby="feedback-criteria">
          <h2 id="feedback-criteria" className="feedback__heading feedback__heading--section">
            Feedback by criterion
          </h2>
          <ol className="feedback-items">
            {feedback.items.map((item) => (
              <FeedbackCard key={item.feedbackItemId} item={item} />
            ))}
          </ol>
        </section>

        <p className="feedback__disclaimer">
          <Icon name="info" size={18} />
          <span>
            This feedback is AI-assisted and is an estimate, not a grade. It is not a hiring decision or a certificate. If a comment seems wrong, report it and a person
            will review it.
          </span>
        </p>
      </div>
    </StudentPage>
  );
}

type ReportState = { status: "idle" | "sending" } | { status: "reported"; justNow: boolean } | { status: "error"; message: string };

function FeedbackCard({ item }: { item: FeedbackItem }) {
  const [report, setReport] = useState<ReportState>(item.reported ? { status: "reported", justNow: false } : { status: "idle" });
  const sending = useRef(false);

  async function handleReport() {
    if (sending.current) return;
    sending.current = true;
    setReport({ status: "sending" });
    try {
      await reportFeedbackItem(item.feedbackItemId);
      setReport({ status: "reported", justNow: true });
    } catch (error) {
      setReport({ status: "error", message: error instanceof ApiError ? error.message : GENERIC_ERROR });
    } finally {
      sending.current = false;
    }
  }

  const titleId = `criterion-${item.criterionCode}-title`;
  return (
    <li id={`criterion-${item.criterionCode}`} className="feedback-card feedback-item" aria-labelledby={titleId} tabIndex={-1}>
      <header className="feedback-item__header">
        <div>
          <h3 id={titleId} className="feedback-item__title">
            <span className="feedback-code">{item.criterionCode}</span> {item.criterionName}
          </h3>
          <p className="feedback__muted">Skill area: {item.skillArea}</p>
        </div>
        <LevelBadge level={item.level} label={item.levelLabel} />
      </header>

      <div className="feedback-item__body">
        <div className="feedback-item__block">
          <h4>
            <Icon name="mirror" size={18} />
            What we saw
          </h4>
          <p>{item.evidence}</p>
        </div>
        <div className="feedback-item__block feedback-item__block--try">
          <h4>
            <Icon name="flag" size={18} />
            Try this next
          </h4>
          <p>{item.tryThis}</p>
        </div>
        <div className="feedback-item__block">
          <h4>
            <Icon name="sparkle" size={18} />
            What strong work looks like
          </h4>
          <p>{item.strongLooksLike}</p>
        </div>
      </div>

      <footer className="feedback-item__footer">
        {report.status === "reported" ? (
          <p className="feedback-item__reported" role={report.justNow ? "status" : undefined}>
            <Icon name="check" size={16} />
            Reported. A person will review this comment.
          </p>
        ) : (
          <>
            <Button variant="secondary" size="small" busy={report.status === "sending"} busyLabel="Reporting…" onClick={handleReport}>
              Report this comment <span className="visually-hidden">about {item.criterionCode}</span>
            </Button>
            {report.status === "error" && (
              <p className="feedback-item__error" role="alert">
                <Icon name="alert" size={16} />
                {report.message}
              </p>
            )}
          </>
        )}
      </footer>
    </li>
  );
}

/** The criterion's level as text, with four rising steps (decorative; the text carries the meaning). */
function LevelBadge({ level, label, compact = false }: { level: number; label: string; compact?: boolean }) {
  const tone = level >= 2 ? "strong" : "developing";
  return (
    <span className={`level-badge level-badge--${tone}${compact ? " level-badge--compact" : ""}`}>
      <span className="level-badge__steps" aria-hidden="true">
        {[0, 1, 2, 3].map((step) => (
          <span key={step} className={step <= level ? "is-on" : undefined} style={{ height: `${6 + step * 4}px` }} />
        ))}
      </span>
      <span className="level-badge__text">
        <span className="visually-hidden">Level: </span>
        {label}
      </span>
    </span>
  );
}
