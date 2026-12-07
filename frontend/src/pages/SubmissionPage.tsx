import { type CSSProperties, type FormEvent, type ReactNode, useCallback, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { ApiError } from "../api/client";
import { type Attempts, createSubmission, getAttempts, getSimulation, getVersion, type SimulationOverview, type SimulationVersion } from "../api/flow";
import { Button } from "../components/Button";
import { buttonClassName } from "../components/buttonClassName";
import { ErrorSummary } from "../components/ErrorSummary";
import { RadioGroupField, TextAreaField, TextField } from "../components/FormFields";
import { Icon } from "../components/Icon";
import { PageError } from "../components/PageError";
import { PageMessage } from "../components/PageMessage";
import { PageLoading } from "../components/PageStatus";
import { StudentPage } from "../components/StudentPage";
import { deliverableHint, deliverableName } from "../flow/simulationCopy";
import {
  type AiChoice,
  type CodeKind,
  emptySubmissionForm,
  fieldIdFor,
  formatBytes,
  MAX_AI_DESCRIPTION_CHARS,
  MAX_DELIVERABLE_CHARS,
  MAX_ZIP_MB,
  orderedErrors,
  type SubmissionErrors,
  type SubmissionForm,
  toFormData,
  validateSubmission,
} from "../flow/submissionValidation";
import { GENERIC_ERROR, useApiResource } from "../hooks/useApiResource";
import { usePageTitle } from "../hooks/usePageTitle";
import "./SnapshotPage.css";
import "./SubmissionPage.css";

// Flow-1 step 6: submitting work for the simulation's PUBLISHED version. The API checks
// everything again before storing anything; a rejected submission never uses an attempt
// (BR-5). Attempts and the published version always come from the API.

type Loaded =
  | { overview: SimulationOverview; version: null; attempts: null }
  | { overview: SimulationOverview; version: SimulationVersion; attempts: Attempts };

const codeOptions = [
  { value: "repository", title: "A public GitHub repository", description: "Paste the link to your repository with the fixed project." },
  { value: "zip", title: "A ZIP file", description: `Upload the project folder as a ZIP, up to ${MAX_ZIP_MB} MB.` },
] as const satisfies readonly { value: CodeKind; title: string; description: string }[];

const aiOptions = [
  { value: "no", title: "No, I didn't use AI tools", description: "I wrote and checked everything myself." },
  { value: "yes", title: "Yes, I used AI tools", description: "For example a chat assistant or code completion." },
] as const satisfies readonly { value: AiChoice; title: string; description: string }[];

export function SubmissionPage() {
  const { simulationId } = useParams();
  const id = Number(simulationId);
  const load = useCallback(
    async (signal: AbortSignal): Promise<Loaded> => {
      const overview = await getSimulation(id, signal);
      // Always the published version: drafts are never offered to students.
      if (!overview.publishedVersion) return { overview, version: null, attempts: null };
      const [version, attempts] = await Promise.all([getVersion(id, overview.publishedVersion.id, signal), getAttempts(id, signal)]);
      return { overview, version, attempts };
    },
    [id],
  );
  const valid = Number.isInteger(id) && id > 0;
  const resource = useApiResource(valid ? load : notFoundLoad);
  usePageTitle(resource.status === "ready" ? `Submit ${resource.data.overview.code}` : "Submit your work");

  if (resource.status === "loading") return <PageLoading>Loading the submission form…</PageLoading>;
  if (resource.status === "error") return <PageError title="We couldn't load the submission form" message={resource.error} onRetry={resource.reload} />;

  const { overview, version, attempts } = resource.data;
  const back = (
    <Link to={`/simulations/${overview.id}`} className={buttonClassName({ variant: "secondary" })}>
      Back to {overview.code}
    </Link>
  );
  if (!version) {
    return (
      <PageMessage asMain icon="clock" title={`${overview.code} isn't available yet`} actions={back}>
        <p>This simulation hasn't been published yet, so there is nothing to submit.</p>
      </PageMessage>
    );
  }
  const latest = attempts.attempts.at(-1);
  if (latest && latest.status !== "feedback_ready") {
    return (
      <PageMessage
        asMain
        icon="clock"
        title="Your previous submission has no feedback yet"
        actions={
          <Link to={`/submissions/${latest.submissionId}`} className={buttonClassName({})}>
            Check its status
          </Link>
        }
      >
        <p>Wait for the feedback on attempt {latest.attemptNumber}, or try its evaluation again, before you submit again. No new attempt has been used.</p>
      </PageMessage>
    );
  }
  if (attempts.attemptsRemaining === 0) {
    return (
      <PageMessage
        asMain
        icon="flag"
        title="You've used every evaluated attempt"
        actions={
          latest ? (
            <Link to={`/submissions/${latest.submissionId}/feedback`} className={buttonClassName({})}>
              See your latest feedback
            </Link>
          ) : (
            back
          )
        }
      >
        <p>
          You've submitted {overview.code} {attempts.maxAttempts} times, which is the limit for this simulation.
        </p>
      </PageMessage>
    );
  }
  return <SubmissionFormView overview={overview} version={version} attempts={attempts} />;
}

// A malformed id in the URL: the same "not found" message the API would give.
async function notFoundLoad(): Promise<Loaded> {
  throw new ApiError(404, "not_found", "We couldn't find that simulation.");
}

type FormViewProps = { overview: SimulationOverview; version: SimulationVersion; attempts: Attempts };

function SubmissionFormView({ overview, version, attempts }: FormViewProps) {
  const navigate = useNavigate();
  const required = version.requiredDeliverables;
  const [form, setForm] = useState<SubmissionForm>(() => emptySubmissionForm(required));
  const [errors, setErrors] = useState<SubmissionErrors>({});
  const [formError, setFormError] = useState<string>();
  const [versionChanged, setVersionChanged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failedSubmits, setFailedSubmits] = useState(0);
  // Guards against a second submit before React re-renders with busy=true.
  const sending = useRef(false);

  const clear = (...fields: string[]) =>
    setErrors((current) => {
      const next = { ...current };
      for (const field of fields) delete next[field];
      return next;
    });
  const update = (patch: Partial<SubmissionForm>, ...fields: string[]) => {
    setForm((current) => ({ ...current, ...patch }));
    clear(...fields);
  };

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;

    const found = validateSubmission(form, required);
    setErrors(found);
    setFormError(undefined);
    if (Object.keys(found).length > 0) {
      setFailedSubmits((n) => n + 1);
      return;
    }

    sending.current = true;
    setBusy(true);
    try {
      const { submissionId, attemptNumber } = await createSubmission(overview.id, toFormData(form, version.id, required));
      navigate(`/submissions/${submissionId}`, {
        replace: true,
        state: { notice: `Your work was received. Attempt ${attemptNumber} is now being evaluated.`, noticeTone: "success" },
      });
    } catch (error) {
      sending.current = false;
      setBusy(false);
      const fieldErrors: SubmissionErrors = {};
      if (error instanceof ApiError) {
        for (const { field, message } of error.fieldErrors) {
          if (fieldIdFor(field, form)) fieldErrors[field] ??= message;
        }
        if (error.code === "version_changed") setVersionChanged(true);
      }
      setErrors(fieldErrors);
      setFormError(error instanceof ApiError ? error.message : GENERIC_ERROR);
      setFailedSubmits((n) => n + 1);
    }
  }

  const summaryItems = orderedErrors(errors, required).flatMap(([field, message]) => {
    const fieldId = fieldIdFor(field, form);
    return fieldId ? [{ fieldId, message }] : [];
  });
  const attemptNumber = attempts.attemptsUsed + 1;

  return (
    <StudentPage
      eyebrow={`${overview.code} · Submit your work`}
      title={overview.title}
      lead={`Attempt ${attemptNumber} of ${attempts.maxAttempts}. Hand in your code, your written deliverables and your AI-use declaration.`}
    >
      <div className="snapshot submission">
        <aside className="snapshot__aside" aria-label="About submitting">
          <div className="snapshot-card submission-aside">
            <h2 className="submission-aside__title">Your attempts</h2>
            <p className="submission-aside__big">
              <strong>{attempts.attemptsRemaining}</strong> of {attempts.maxAttempts} evaluated attempts remaining
            </p>
            <ul className="submission-aside__list">
              <li>
                <Icon name="check" size={16} />
                <span>Your work is checked automatically first. If something is wrong, nothing is stored and no attempt is used.</span>
              </li>
              <li>
                <Icon name="feedback" size={16} />
                <span>Each submission that passes the checks uses one attempt and gets AI-assisted feedback: an estimate, not a grade.</span>
              </li>
            </ul>
          </div>
          <div className="snapshot-card submission-aside">
            <h2 className="submission-aside__title">What is checked</h2>
            <ul className="submission-aside__list">
              <li>
                <Icon name="code" size={16} />
                <span>One code source: a public GitHub link or a ZIP up to {MAX_ZIP_MB} MB, not both.</span>
              </li>
              <li>
                <Icon name="inbox" size={16} />
                <span>At most 40 source files of up to 30,000 characters each. node_modules and dist are skipped.</span>
              </li>
              <li>
                <Icon name="check" size={16} />
                <span>Every written deliverable and your AI-use declaration.</span>
              </li>
            </ul>
            <Link to={`/simulations/${overview.id}`} className="submission-aside__link">
              Read the brief and rubric again
            </Link>
          </div>
        </aside>

        <form className="snapshot__form" onSubmit={handleSubmit} noValidate aria-label="Submit your work" aria-busy={busy}>
          <ErrorSummary title="Your submission wasn't sent" message={formError} items={summaryItems} focusKey={failedSubmits} />
          {versionChanged && (
            <p className="submission-version-note">
              <Icon name="info" size={18} />
              <span>
                <Link to={`/simulations/${overview.id}`}>Open the latest brief and rubric</Link>, then come back to submit.
              </span>
            </p>
          )}

          <Section index={1}>
            <RadioGroupField
              id="submission-code"
              heading
              legend="Your code"
              hint="Choose one. Leave out node_modules and dist; they are skipped anyway."
              options={codeOptions}
              value={form.codeKind}
              onChange={(codeKind) => update({ codeKind }, "code", "repoUrl", "zip")}
              error={errors.code}
            />
            {form.codeKind === "repository" && (
              <TextField
                id="submission-repo"
                type="url"
                label="GitHub repository link"
                hint="For example https://github.com/your-name/fernbrook-shop. The repository must be public."
                value={form.repoUrl}
                onChange={(repoUrl) => update({ repoUrl }, "repoUrl", "code")}
                autoComplete="url"
                error={errors.repoUrl}
              />
            )}
            {form.codeKind === "zip" && (
              <ZipField file={form.zip} onChange={(zip) => update({ zip }, "zip", "code")} error={errors.zip} disabled={busy} />
            )}
          </Section>

          {required.map((key, i) => (
            <Section key={key} index={2 + i}>
              <TextAreaField
                id={`submission-deliverable-${key}`}
                heading
                label={deliverableName(key)}
                hint={deliverableHint(key)}
                value={form.deliverables[key] ?? ""}
                onChange={(value) => update({ deliverables: { ...form.deliverables, [key]: value } }, `writtenDeliverables.${key}`)}
                maxLength={MAX_DELIVERABLE_CHARS}
                rows={10}
                error={errors[`writtenDeliverables.${key}`]}
              />
            </Section>
          ))}

          <Section index={2 + required.length}>
            <RadioGroupField
              id="submission-ai"
              heading
              legend="Did you use AI tools for this task?"
              hint="Declaring AI use never lowers your feedback. Make sure you understand every line you submit."
              options={aiOptions}
              value={form.aiUsed}
              onChange={(aiUsed) => update({ aiUsed }, "aiUsed", "aiUseDescription")}
              error={errors.aiUsed}
            />
            {form.aiUsed === "yes" && (
              <TextAreaField
                id="submission-ai-description"
                label="How did you use them?"
                hint='For example: "I asked for an explanation of trim(); I wrote the fix and the tests myself."'
                value={form.aiUseDescription}
                onChange={(aiUseDescription) => update({ aiUseDescription }, "aiUseDescription")}
                maxLength={MAX_AI_DESCRIPTION_CHARS}
                rows={4}
                error={errors.aiUseDescription}
              />
            )}
          </Section>

          <div className="snapshot__submit">
            {busy && (
              <p className="submission-sending" role="status">
                <Icon name="clock" size={18} />
                <span>Sending and checking your work. A GitHub repository is downloaded first, so this can take a little longer. Please keep this page open.</span>
              </p>
            )}
            <Button type="submit" busy={busy} busyLabel="Sending your work…">
              Submit attempt {attemptNumber}
            </Button>
          </div>
        </form>
      </div>
    </StudentPage>
  );
}

function Section({ index, children }: { index: number; children: ReactNode }) {
  return (
    <section className="snapshot-card snapshot-section" style={{ "--i": index } as CSSProperties}>
      <span className="snapshot-section__number" aria-hidden="true">
        {index}
      </span>
      <div className="snapshot-section__body">{children}</div>
    </section>
  );
}

type ZipFieldProps = { file: File | null; onChange: (file: File | null) => void; error?: string; disabled: boolean };

/** A native file input (keyboard and screen-reader friendly) styled as a drop area. */
function ZipField({ file, onChange, error, disabled }: ZipFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const hintId = "submission-zip-hint";
  const errorId = error ? "submission-zip-error" : undefined;
  return (
    <div className={error ? "field field--invalid zip-field" : "field zip-field"}>
      <label htmlFor="submission-zip" className="zip-field__drop">
        <Icon name="download" size={24} className="zip-field__icon" />
        <span className="zip-field__title">{file ? "Choose a different ZIP file" : "Choose a ZIP file"}</span>
        <span id={hintId} className="zip-field__hint">
          .zip, up to {MAX_ZIP_MB} MB
        </span>
        <input
          ref={inputRef}
          id="submission-zip"
          className="zip-field__input"
          type="file"
          accept=".zip,application/zip"
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={[hintId, errorId].filter(Boolean).join(" ")}
          onChange={(event) => onChange(event.target.files?.[0] ?? null)}
        />
      </label>
      {error && (
        <p id={errorId} className="field__error">
          <Icon name="alert" size={16} />
          <span>
            <span className="visually-hidden">Error: </span>
            {error}
          </span>
        </p>
      )}
      {file && (
        <p className="zip-field__file">
          <Icon name="check" size={16} />
          <span>
            <strong>{file.name}</strong> · {formatBytes(file.size)}
          </span>
          <button
            type="button"
            className="zip-field__remove"
            disabled={disabled}
            onClick={() => {
              onChange(null);
              if (inputRef.current) inputRef.current.value = "";
            }}
          >
            Remove <span className="visually-hidden">{file.name}</span>
          </button>
        </p>
      )}
    </div>
  );
}
