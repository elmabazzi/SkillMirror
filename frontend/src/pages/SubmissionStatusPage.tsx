import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { ApiError } from "../api/client";
import { getSubmission, retryEvaluation, type SubmissionDetails } from "../api/flow";
import { Button } from "../components/Button";
import { buttonClassName } from "../components/buttonClassName";
import { Icon } from "../components/Icon";
import { PageError } from "../components/PageError";
import { PageLoading } from "../components/PageStatus";
import { StudentPage } from "../components/StudentPage";
import { deliverableName } from "../flow/simulationCopy";
import { GENERIC_ERROR } from "../hooks/useApiResource";
import { usePageTitle } from "../hooks/usePageTitle";
import "./SubmissionStatusPage.css";

// Flow-1 steps 7–8: one submission and its evaluation. Every state shown comes from
// GET /api/submissions/:id; while it says "evaluating", the page asks again every few
// seconds. No invented progress: a step is "done" only when the API says so.

/** How often the page asks for the status while the evaluation runs. */
export const POLL_MS = 4000;

const timeFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });

type State = { status: "loading" } | { status: "error"; error: string } | { status: "ready"; data: SubmissionDetails; pollError?: string };

function useSubmission(submissionId: number) {
  const [state, setState] = useState<State>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  // Load, then keep asking while the evaluation runs. Stops when leaving the page.
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async (first: boolean) => {
      try {
        const data = await getSubmission(submissionId, controller.signal);
        if (controller.signal.aborted) return;
        setState({ status: "ready", data });
        if (data.status === "evaluating") timer = setTimeout(() => void poll(false), POLL_MS);
      } catch (error) {
        if (controller.signal.aborted) return;
        const message = error instanceof ApiError ? error.message : GENERIC_ERROR;
        // A failed check after the first answer keeps what we know and offers "Check again".
        setState((current) => (first || current.status !== "ready" ? { status: "error", error: message } : { ...current, pollError: message }));
      }
    };
    void poll(true);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [submissionId, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const showLoading = useCallback(() => {
    setState({ status: "loading" });
    setAttempt((n) => n + 1);
  }, []);
  return { state, reload, showLoading };
}

export function SubmissionStatusPage() {
  const { submissionId } = useParams();
  const id = Number(submissionId);
  const { state, reload, showLoading } = useSubmission(Number.isInteger(id) && id > 0 ? id : 0);
  usePageTitle(state.status === "ready" ? `${state.data.simulation.code}: attempt ${state.data.attemptNumber}` : "Your submission");

  if (state.status === "loading") return <PageLoading>Loading your submission…</PageLoading>;
  if (state.status === "error") return <PageError title="We couldn't load this submission" message={state.error} onRetry={showLoading} />;
  return <StatusView submission={state.data} pollError={state.pollError} onRefresh={reload} />;
}

type StepState = "done" | "active" | "failed" | "waiting";

function StatusView({ submission, pollError, onRefresh }: { submission: SubmissionDetails; pollError?: string; onRefresh: () => void }) {
  const { status } = submission;
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string>();
  const sending = useRef(false);

  async function handleRetry() {
    if (sending.current) return;
    sending.current = true;
    setRetrying(true);
    setRetryError(undefined);
    try {
      await retryEvaluation(submission.id);
    } catch (error) {
      // Already running or already done (another tab): the status below catches up.
      if (!(error instanceof ApiError && (error.code === "evaluation_running" || error.code === "already_evaluated"))) {
        setRetryError(error instanceof ApiError ? error.message : GENERIC_ERROR);
      }
    } finally {
      sending.current = false;
      setRetrying(false);
      onRefresh();
    }
  }

  const evaluation: StepState = status === "feedback_ready" ? "done" : status === "evaluating" ? "active" : "failed";
  const headline =
    status === "feedback_ready"
      ? "Your feedback is ready"
      : status === "evaluating"
        ? "Your work is being evaluated"
        : "The evaluation didn't finish";

  return (
    <StudentPage
      eyebrow={`${submission.simulation.code} · Attempt ${submission.attemptNumber}`}
      title={headline}
      lead={`${submission.simulation.title}, version ${submission.version.versionNumber}. Submitted on ${timeFormat.format(new Date(submission.submittedAt))}.`}
    >
      <div className="status">
        <section className="status__card" aria-labelledby="status-steps">
          <h2 id="status-steps" className="status__title">
            Progress
          </h2>
          {/* Read out when the evaluation state changes. */}
          <p className="visually-hidden" role="status">
            {status === "evaluating" ? "Evaluation in progress." : status === "feedback_ready" ? "Feedback ready." : "The evaluation didn't finish."}
          </p>
          <ol className="status-steps">
            <Step state="done" title="Submission received" detail="Your code and written answers are stored safely." />
            <Step
              state="done"
              title="Automatic checks passed"
              detail={`Your code source, written deliverables and AI-use declaration were accepted. This is evaluated attempt ${submission.attemptNumber}.`}
            />
            <Step
              state={evaluation}
              title="AI-assisted evaluation"
              detail={
                evaluation === "done"
                  ? "Each rubric criterion was evaluated."
                  : evaluation === "active"
                    ? "Your work is compared with each rubric criterion. You can leave this page: your feedback will also be on your dashboard."
                    : (submission.error?.message ?? "Something went wrong while preparing your feedback.")
              }
            />
            <Step
              state={evaluation === "done" ? "done" : "waiting"}
              title="Feedback ready"
              detail={evaluation === "done" ? "AI-assisted feedback: an estimate, not a grade." : "Not yet."}
            />
          </ol>

          {status === "evaluating" && (
            <p className="status__note">
              <span className="status__pulse" aria-hidden="true" />
              Checking for updates automatically.
            </p>
          )}

          {status === "evaluation_failed" && (
            <div className="status__retry">
              <p>
                <strong>This didn't use another attempt.</strong> Try the evaluation again; your submission stays exactly as it is.
              </p>
              {retryError && (
                <p className="status__error" role="alert">
                  <Icon name="alert" size={16} />
                  {retryError}
                </p>
              )}
              <Button onClick={handleRetry} busy={retrying} busyLabel="Starting the evaluation…">
                <Icon name="retry" size={18} />
                Try the evaluation again
              </Button>
            </div>
          )}

          {pollError && (
            <div className="status__retry">
              <p className="status__error" role="alert">
                <Icon name="alert" size={16} />
                {pollError}
              </p>
              <Button variant="secondary" onClick={onRefresh}>
                <Icon name="retry" size={18} />
                Check again
              </Button>
            </div>
          )}

          <div className="status__actions">
            {status === "feedback_ready" && (
              <Link to={`/submissions/${submission.id}/feedback`} className={buttonClassName({})}>
                View your feedback
              </Link>
            )}
            <Link to="/dashboard" className={buttonClassName({ variant: "secondary" })}>
              Back to your dashboard
            </Link>
          </div>
        </section>

        <section className="status__card" aria-labelledby="status-what">
          <h2 id="status-what" className="status__title">
            What you submitted
          </h2>
          <dl className="status__facts">
            <div>
              <dt>Code</dt>
              <dd>{submission.code.kind === "repository" ? submission.code.repoUrl : "ZIP file"}</dd>
            </div>
            <div>
              <dt>Written deliverables</dt>
              <dd>{Object.keys(submission.writtenDeliverables).map(deliverableName).join(", ")}</dd>
            </div>
            <div>
              <dt>AI tools</dt>
              <dd>{submission.aiUseDeclaration.used ? `Used: ${submission.aiUseDeclaration.description ?? ""}` : "Not used"}</dd>
            </div>
          </dl>
        </section>
      </div>
    </StudentPage>
  );
}

const stepIcon = { done: "check", active: "clock", failed: "alert", waiting: "flag" } as const;
const stepLabel = { done: "Done", active: "In progress", failed: "Didn't finish", waiting: "Waiting" } as const;

function Step({ state, title, detail }: { state: StepState; title: string; detail: string }) {
  return (
    <li className={`status-step status-step--${state}`}>
      <span className="status-step__marker" aria-hidden="true">
        <Icon name={stepIcon[state]} size={16} />
      </span>
      <span className="status-step__text">
        <strong>
          {title}
          <span className="visually-hidden">: </span>
          <span className="status-step__state">{stepLabel[state]}</span>
        </strong>
        <span className="status-step__detail">{detail}</span>
      </span>
    </li>
  );
}
