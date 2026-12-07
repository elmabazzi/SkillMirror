import { type ReactNode, useCallback } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import {
  type Attempts,
  getAttempts,
  getRubric,
  getSimulation,
  getVersion,
  listVersions,
  type Rubric,
  type SimulationOverview,
  type SimulationVersion,
  type VersionSummary,
} from "../api/flow";
import { useAuth } from "../auth/AuthContext";
import { BriefContent } from "../components/BriefContent";
import { buttonClassName } from "../components/buttonClassName";
import { Icon } from "../components/Icon";
import { PageError } from "../components/PageError";
import { PageMessage } from "../components/PageMessage";
import { PageLoading } from "../components/PageStatus";
import { RubricView } from "../components/RubricView";
import { StudentPage } from "../components/StudentPage";
import { parseBrief } from "../flow/briefParser";
import { starterDownload } from "../flow/starter";
import { deliverableName, formatDate, submissionStatusText, versionStatusLabel } from "../flow/simulationCopy";
import { useApiResource } from "../hooks/useApiResource";
import { usePageTitle } from "../hooks/usePageTitle";
import "./SimulationPage.css";

// One simulation: overview, the full brief, the rubric and the starter project.
// - Students see ONLY the published version (the API refuses anything else), with their
//   attempts. They need the career snapshot first (BR-1, <RequireSimulationAccess>).
// - Content authors and administrators see TEST MODE: read-only, any version (drafts
//   included, ?version=<id>), with no attempts and no submission controls.
// No answer keys exist in the API, so none can be shown.

export function SimulationPage() {
  const { simulationId } = useParams();
  const { state } = useAuth();
  const id = Number(simulationId);
  if (!Number.isInteger(id) || id <= 0) return <SimulationNotFound />;
  // <RequireSimulationAccess> has already checked the session.
  const isStaff = state.status === "signed-in" && state.user.role !== "student";
  return isStaff ? <TestModeSimulation simulationId={id} /> : <StudentSimulation simulationId={id} />;
}

function SimulationNotFound() {
  usePageTitle("Simulation not found");
  return (
    <PageMessage asMain icon="inbox" title="We couldn't find this simulation">
      <p>The link may be wrong, or the simulation no longer exists.</p>
    </PageMessage>
  );
}

// ---- Student --------------------------------------------------------------------------

type StudentData =
  | { overview: SimulationOverview; version: null }
  | { overview: SimulationOverview; version: SimulationVersion; rubric: Rubric; attempts: Attempts };

function StudentSimulation({ simulationId }: { simulationId: number }) {
  const load = useCallback(
    async (signal: AbortSignal): Promise<StudentData> => {
      const overview = await getSimulation(simulationId, signal);
      // Always the published version: a student never asks for another one.
      if (!overview.publishedVersion) return { overview, version: null };
      const versionId = overview.publishedVersion.id;
      const [version, rubric, attempts] = await Promise.all([
        getVersion(simulationId, versionId, signal),
        getRubric(simulationId, versionId, signal),
        getAttempts(simulationId, signal),
      ]);
      return { overview, version, rubric, attempts };
    },
    [simulationId],
  );
  const resource = useApiResource(load);
  usePageTitle(resource.status === "ready" ? `${resource.data.overview.code}: ${resource.data.overview.title}` : "Simulation");

  if (resource.status === "loading") return <PageLoading>Loading the simulation…</PageLoading>;
  if (resource.status === "error") return <PageError title="We couldn't load this simulation" message={resource.error} onRetry={resource.reload} />;

  const data = resource.data;
  if (data.version === null) {
    return (
      <PageMessage
        asMain
        icon="clock"
        title={`${data.overview.code} isn't available yet`}
        actions={
          <Link to="/dashboard" className={buttonClassName({ variant: "secondary" })}>
            Back to your dashboard
          </Link>
        }
      >
        <p>This simulation hasn't been published yet. You'll be able to start it once it is.</p>
      </PageMessage>
    );
  }

  return (
    <SimulationView overview={data.overview} version={data.version} rubric={data.rubric}>
      <AttemptsCard attempts={data.attempts} />
      <SubmitCard simulationId={data.overview.id} attempts={data.attempts} />
    </SimulationView>
  );
}

function AttemptsCard({ attempts }: { attempts: Attempts }) {
  const latest = attempts.attempts.at(-1);
  const latestText = latest ? submissionStatusText[latest.status] : null;
  return (
    <section className="sim-side__card" aria-labelledby="sim-attempts">
      <h2 id="sim-attempts" className="sim-side__title">
        Your attempts
      </h2>
      <p className="sim-side__big">
        <strong>{attempts.attemptsRemaining}</strong> of {attempts.maxAttempts} evaluated attempts remaining
      </p>
      {latest && latestText ? (
        <>
          <p className="sim-side__row">
            <Icon name={latestText.icon} size={16} />
            <span>
              Attempt {latest.attemptNumber}: {latestText.label}
            </span>
          </p>
          <Link
            className="sim-side__link"
            to={latest.status === "feedback_ready" ? `/submissions/${latest.submissionId}/feedback` : `/submissions/${latest.submissionId}`}
          >
            {latest.status === "feedback_ready" ? "View the feedback" : "Check its status"}{" "}
            <span className="visually-hidden">for attempt {latest.attemptNumber}</span>
          </Link>
        </>
      ) : (
        <p className="sim-side__muted">You haven't submitted yet.</p>
      )}
    </section>
  );
}

function SubmitCard({ simulationId, attempts }: { simulationId: number; attempts: Attempts }) {
  const latest = attempts.attempts.at(-1);
  const pending = latest !== undefined && latest.status !== "feedback_ready";
  return (
    <section className="sim-side__card" aria-labelledby="sim-submit">
      <h2 id="sim-submit" className="sim-side__title">
        Submit your work
      </h2>
      {attempts.attemptsRemaining === 0 ? (
        <p className="sim-side__muted">You've used every evaluated attempt for this simulation.</p>
      ) : pending ? (
        <p className="sim-side__muted">Your previous submission has no feedback yet. Wait for it, or try its evaluation again, before you submit again.</p>
      ) : (
        <>
          <p className="sim-side__muted">When your fixes, tests and written deliverables are ready, hand them in. If the automatic checks find a problem, no attempt is used.</p>
          <Link to={`/simulations/${simulationId}/submit`} className={buttonClassName({ block: true })}>
            Submit attempt {attempts.attemptsUsed + 1}
          </Link>
        </>
      )}
    </section>
  );
}

// ---- Staff: TEST MODE ---------------------------------------------------------------------

type TestModeData = { overview: SimulationOverview; versions: VersionSummary[]; version: SimulationVersion | null; rubric: Rubric | null };

function TestModeSimulation({ simulationId }: { simulationId: number }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = Number(searchParams.get("version"));

  const load = useCallback(
    async (signal: AbortSignal): Promise<TestModeData> => {
      const [overview, versions] = await Promise.all([getSimulation(simulationId, signal), listVersions(simulationId, signal)]);
      const chosen =
        versions.find((v) => v.id === requested) ?? versions.find((v) => v.status === "published") ?? versions[0] ?? null;
      if (!chosen) return { overview, versions, version: null, rubric: null };
      const [version, rubric] = await Promise.all([getVersion(simulationId, chosen.id, signal), getRubric(simulationId, chosen.id, signal)]);
      return { overview, versions, version, rubric };
    },
    [simulationId, requested],
  );
  const resource = useApiResource(load);
  usePageTitle(resource.status === "ready" ? `Test mode: ${resource.data.overview.code}` : "Test mode");

  if (resource.status === "loading") return <PageLoading>Loading the preview…</PageLoading>;
  if (resource.status === "error") return <PageError title="We couldn't load this preview" message={resource.error} onRetry={resource.reload} />;

  const { overview, versions, version, rubric } = resource.data;
  if (!version || !rubric) {
    return (
      <PageMessage asMain icon="inbox" title={`${overview.code} has no versions yet`}>
        <p>Create a draft version first; it will appear here for preview.</p>
      </PageMessage>
    );
  }

  const banner = (
    <div className="test-mode" role="region" aria-label="Test mode">
      <p className="test-mode__flag">
        <Icon name="eye" size={18} />
        TEST MODE
      </p>
      <p className="test-mode__text">
        Read-only preview of <strong>version {version.versionNumber}</strong> ({versionStatusLabel[version.status]}). Students only ever see the published version.
        Nothing can be submitted from here.
      </p>
      <label className="test-mode__select">
        <span>Version to preview</span>
        <select value={version.id} onChange={(e) => setSearchParams({ version: e.target.value })}>
          {versions.map((v) => (
            <option key={v.id} value={v.id}>
              Version {v.versionNumber} · {versionStatusLabel[v.status]}
              {v.publishedAt ? ` · published ${formatDate(v.publishedAt)}` : ""}
            </option>
          ))}
        </select>
      </label>
    </div>
  );

  return (
    <SimulationView overview={overview} version={version} rubric={rubric} testMode={banner}>
      <section className="sim-side__card" aria-labelledby="sim-test-note">
        <h2 id="sim-test-note" className="sim-side__title">
          In test mode
        </h2>
        <p className="sim-side__muted">There are no attempts and no submission controls. Publishing a version is done by an administrator with the content tools.</p>
      </section>
    </SimulationView>
  );
}

// ---- Shared view -------------------------------------------------------------------------

type ViewProps = {
  overview: SimulationOverview;
  version: SimulationVersion;
  rubric: Rubric;
  /** Staff only: the TEST MODE banner. */
  testMode?: ReactNode;
  /** Extra cards in the side column (attempts and submission, or the test-mode note). */
  children: ReactNode;
};

function SimulationView({ overview, version, rubric, testMode, children }: ViewProps) {
  const headings = parseBrief(version.brief).flatMap((b) => (b.type === "heading" ? [b] : []));
  const starter = starterDownload(version.starterUrl);
  return (
    <StudentPage
      eyebrow={testMode ? `Test mode · ${overview.code} · version ${version.versionNumber}` : `Simulation ${overview.code}`}
      title={overview.title}
      lead={version.summary || undefined}
      bandExtra={testMode}
    >
      <div className="sim">
        <div className="sim__main">
          <article className="sim__card" aria-label="Task brief">
            <BriefContent source={version.brief} />
          </article>

          <section className="sim__card" aria-labelledby="sim-rubric">
            <h2 id="sim-rubric" className="sim__section-title" tabIndex={-1}>
              How your work is assessed: the rubric
            </h2>
            <p className="sim__muted">
              Each criterion gets one of four levels, with evidence from your work and a suggestion. The feedback is AI-assisted: an estimate, not a grade.
            </p>
            <RubricView rubric={rubric} />
          </section>
        </div>

        <aside className="sim__side" aria-label="Simulation details">
          <section className="sim-side__card" aria-labelledby="sim-start">
            <h2 id="sim-start" className="sim-side__title">
              Start the task
            </h2>
            {starter ? (
              <>
                <a className={buttonClassName({ block: true })} href={starter.href} download={starter.filename}>
                  <Icon name="download" size={18} />
                  Download the starter project
                </a>
                <p className="sim-side__muted">
                  A ZIP file ({starter.filename}). Unzip it, then follow "Your tasks" in the brief.
                </p>
              </>
            ) : (
              <p className="sim-side__row">
                <Icon name="info" size={16} />
                <span>The starter project for this version isn't available for download yet.</span>
              </p>
            )}
          </section>

          <section className="sim-side__card" aria-labelledby="sim-deliverables">
            <h2 id="sim-deliverables" className="sim-side__title">
              What you hand in
            </h2>
            <ul className="sim-side__list">
              <li>
                <Icon name="code" size={16} />
                Your code: a public GitHub repository or a ZIP file
              </li>
              {version.requiredDeliverables.map((key) => (
                <li key={key}>
                  <Icon name="check" size={16} />
                  {deliverableName(key)}
                </li>
              ))}
              <li>
                <Icon name="sparkle" size={16} />
                Your AI-use declaration
              </li>
            </ul>
          </section>

          {children}

          <nav className="sim-side__card" aria-label="On this page">
            <h2 className="sim-side__title">On this page</h2>
            <ul className="sim-side__toc">
              {headings.map((h) => (
                <li key={h.id}>
                  <a href={`#${h.id}`}>{h.text}</a>
                </li>
              ))}
              <li>
                <a href="#sim-rubric">Rubric</a>
              </li>
            </ul>
          </nav>
        </aside>
      </div>
    </StudentPage>
  );
}
