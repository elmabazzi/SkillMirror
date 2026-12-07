import { Link } from "react-router";
import { listSimulations } from "../api/flow";
import { Icon } from "../components/Icon";
import { PageError } from "../components/PageError";
import { PageMessage } from "../components/PageMessage";
import { PageLoading } from "../components/PageStatus";
import { StudentPage } from "../components/StudentPage";
import { useApiResource } from "../hooks/useApiResource";
import { usePageTitle } from "../hooks/usePageTitle";
import "./DashboardPage.css";

// Staff entry to TEST MODE: the simulations of the career path, each opening a read-only
// preview where any version (drafts included) can be chosen. No submissions from here.

export function TestModePage() {
  usePageTitle("Test mode");
  const resource = useApiResource(listSimulations);

  if (resource.status === "loading") return <PageLoading>Loading the simulations…</PageLoading>;
  if (resource.status === "error") return <PageError message={resource.error} onRetry={resource.reload} />;
  if (resource.data.length === 0) {
    return (
      <PageMessage asMain icon="inbox" title="No simulations yet">
        <p>The career path has no simulations to preview.</p>
      </PageMessage>
    );
  }

  return (
    <StudentPage
      eyebrow="Test mode · read-only"
      title="Preview simulations"
      lead="See each simulation as a student would, or preview a draft version before an administrator publishes it. Nothing can be submitted from here."
    >
      <ul className="dashboard__cards">
        {resource.data.map((sim) => (
          <li key={sim.id} className="sim-card is-available">
            <div className="sim-card__top">
              <span className="sim-card__code" aria-hidden="true">
                {sim.code}
              </span>
              <span className={sim.available ? "sim-card__pill sim-card__pill--open" : "sim-card__pill"}>
                <Icon name={sim.available ? "check" : "clock"} size={14} />
                {sim.publishedVersion ? `Published: version ${sim.publishedVersion.versionNumber}` : "Not published"}
              </span>
            </div>
            <h2 className="sim-card__title">
              <span className="visually-hidden">{sim.code}:</span> {sim.title}
            </h2>
            <Link to={`/simulations/${sim.id}`} className="sim-card__action button button--secondary button--small">
              Preview {sim.code}
              <span className="visually-hidden">: {sim.title}</span>
            </Link>
          </li>
        ))}
      </ul>
    </StudentPage>
  );
}
