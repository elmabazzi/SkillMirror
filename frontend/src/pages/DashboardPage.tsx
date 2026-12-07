import { Link } from "react-router";
import { type DashboardSimulation, getDashboard, getSnapshotStatus } from "../api/flow";
import { useAuth } from "../auth/AuthContext";
import { buttonClassName } from "../components/buttonClassName";
import { Icon } from "../components/Icon";
import { PageError } from "../components/PageError";
import { PageMessage } from "../components/PageMessage";
import { PageLoading } from "../components/PageStatus";
import { StudentPage } from "../components/StudentPage";
import { formatDate, submissionStatusText } from "../flow/simulationCopy";
import { useApiResource } from "../hooks/useApiResource";
import { usePageTitle } from "../hooks/usePageTitle";
import "./DashboardPage.css";

// The student dashboard (flow-1 step 2). Reached only with a completed snapshot
// (<RequireSnapshot>, BR-1). Everything shown comes from the API: availability, attempts
// and submission states. Progress only, never a score or a verdict (BR-4).

async function loadDashboard(signal: AbortSignal) {
  const [dashboard, snapshot] = await Promise.all([getDashboard(signal), getSnapshotStatus(signal)]);
  return { dashboard, snapshot };
}

export function DashboardPage() {
  usePageTitle("Dashboard");
  const { state } = useAuth();
  const resource = useApiResource(loadDashboard);

  if (resource.status === "loading") return <PageLoading>Loading your dashboard…</PageLoading>;
  if (resource.status === "error") return <PageError title="We couldn't load your dashboard" message={resource.error} onRetry={resource.reload} />;

  const { dashboard, snapshot } = resource.data;
  const email = state.status === "signed-in" ? state.user.email : null;

  if (!dashboard.careerPath || dashboard.simulations.length === 0) {
    return (
      <PageMessage asMain icon="inbox" title="Nothing to start yet">
        <p>There are no simulations on your career path yet. Please check back later.</p>
      </PageMessage>
    );
  }

  // The simulation to work on now: the first available one with attempts left.
  const current = dashboard.simulations.find((s) => s.available && s.attemptsRemaining > 0) ?? null;
  const completedOn = formatDate(snapshot.completedAt);

  return (
    <StudentPage
      eyebrow={`Your dashboard · ${dashboard.careerPath.name}`}
      title="Welcome back"
      lead={
        <>
          {email && (
            <>
              Signed in as <strong className="dashboard__email">{email}</strong>.{" "}
            </>
          )}
          Here's where you are on your path. Each simulation is a realistic task with AI-assisted, rubric-based feedback: an estimate, not a grade.
        </>
      }
    >
      <div className="dashboard">
        <section className="dashboard__overview" aria-labelledby="dashboard-progress">
          <h2 id="dashboard-progress" className="dashboard__heading">
            Your progress
          </h2>
          <ol className="dashboard__journey">
            <li className="dashboard__step is-done">
              <Icon name="check" size={18} />
              <span>
                <strong>Career snapshot</strong>
                <span className="dashboard__meta">{dashboard.snapshotCompleted ? `Completed${completedOn ? ` on ${completedOn}` : ""}` : "Not completed"}</span>
              </span>
            </li>
            <li className={current ? "dashboard__step is-next" : "dashboard__step"}>
              <Icon name="flag" size={18} />
              <span>
                <strong>{current ? `Now: ${current.code} · ${current.title}` : "Simulations"}</strong>
                <span className="dashboard__meta">{current ? progressText(current) : "No simulation is open to you right now."}</span>
              </span>
            </li>
          </ol>
          {current && (
            <Link to={`/simulations/${current.id}`} className={buttonClassName({ className: "dashboard__cta" })}>
              Open {current.code}
              <Icon name="link" size={18} />
            </Link>
          )}
        </section>

        <section aria-labelledby="dashboard-simulations">
          <h2 id="dashboard-simulations" className="dashboard__heading">
            Simulations
          </h2>
          <ul className="dashboard__cards">
            {dashboard.simulations.map((sim) => (
              <SimulationCard key={sim.id} sim={sim} current={sim.id === current?.id} />
            ))}
          </ul>
        </section>
      </div>
    </StudentPage>
  );
}

function progressText(sim: DashboardSimulation) {
  if (sim.attemptsUsed === 0) return `Not started · ${sim.maxAttempts} evaluated attempts available`;
  return `${sim.attemptsUsed} of ${sim.maxAttempts} attempts used`;
}

function SimulationCard({ sim, current }: { sim: DashboardSimulation; current: boolean }) {
  const latest = sim.latestSubmission ? submissionStatusText[sim.latestSubmission.status] : null;
  const titleId = `simulation-${sim.id}-title`;
  return (
    <li className={["sim-card", sim.available ? "is-available" : "is-unavailable", current && "is-current"].filter(Boolean).join(" ")} aria-labelledby={titleId}>
      <div className="sim-card__top">
        <span className="sim-card__code" aria-hidden="true">
          {sim.code}
        </span>
        <span className={sim.available ? "sim-card__pill sim-card__pill--open" : "sim-card__pill"}>
          <Icon name={sim.available ? "check" : "lock"} size={14} />
          {sim.available ? (current ? "Available · current" : "Available") : "Not available yet"}
        </span>
      </div>
      <h3 id={titleId} className="sim-card__title">
        <span className="visually-hidden">{sim.code}:</span> {sim.title}
      </h3>

      {sim.available ? (
        <>
          <dl className="sim-card__facts">
            <div>
              <dt>Attempts used</dt>
              <dd>
                {sim.attemptsUsed} of {sim.maxAttempts}
              </dd>
            </div>
            <div>
              <dt>Attempts remaining</dt>
              <dd>{sim.attemptsRemaining}</dd>
            </div>
          </dl>
          <AttemptMeter used={sim.attemptsUsed} max={sim.maxAttempts} />
          <p className="sim-card__status">
            {latest && sim.latestSubmission ? (
              <>
                <Icon name={latest.icon} size={16} />
                <span>
                  <strong>
                    Attempt {sim.latestSubmission.attemptNumber}: {latest.label}
                  </strong>
                  <span className="sim-card__detail">{latest.detail}</span>
                </span>
              </>
            ) : (
              <>
                <Icon name="info" size={16} />
                <span>No submissions yet.</span>
              </>
            )}
          </p>
          <div className="sim-card__actions">
            <Link to={`/simulations/${sim.id}`} className={buttonClassName({ variant: current ? "primary" : "secondary", size: "small" })}>
              {sim.attemptsUsed === 0 ? `Open ${sim.code}` : `View ${sim.code}`}
              <span className="visually-hidden">: {sim.title}</span>
            </Link>
            {sim.latestSubmission && (
              <Link
                to={sim.latestSubmission.status === "feedback_ready" ? `/submissions/${sim.latestSubmission.id}/feedback` : `/submissions/${sim.latestSubmission.id}`}
                className={buttonClassName({ variant: "secondary", size: "small" })}
              >
                {sim.latestSubmission.status === "feedback_ready" ? "View feedback" : "Check status"}{" "}
                <span className="visually-hidden">
                  for {sim.code} attempt {sim.latestSubmission.attemptNumber}
                </span>
              </Link>
            )}
          </div>
        </>
      ) : (
        <p className="sim-card__status">
          <Icon name="clock" size={16} />
          <span>This simulation isn't published yet. You'll be able to start it once it is.</span>
        </p>
      )}
    </li>
  );
}

/** Attempts as filled steps (decorative; the numbers above carry the meaning). */
function AttemptMeter({ used, max }: { used: number; max: number }) {
  return (
    <span className="attempt-meter" aria-hidden="true">
      {Array.from({ length: max }, (_, i) => (
        <span key={i} className={i < used ? "attempt-meter__step is-used" : "attempt-meter__step"} style={{ height: `${10 + i * 5}px` }} />
      ))}
    </span>
  );
}
