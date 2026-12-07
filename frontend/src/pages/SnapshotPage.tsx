import { type CSSProperties, type FormEvent, type ReactNode, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { ApiError } from "../api/client";
import { completeSnapshot, getSnapshotQuestions, type SnapshotQuestions } from "../api/flow";
import { Button } from "../components/Button";
import { buttonClassName } from "../components/buttonClassName";
import { ErrorSummary } from "../components/ErrorSummary";
import { NumberField, RadioGroupField, TextAreaField } from "../components/FormFields";
import { Icon } from "../components/Icon";
import { PageError } from "../components/PageError";
import { PageMessage } from "../components/PageMessage";
import { PageLoading } from "../components/PageStatus";
import { RatingScale } from "../components/RatingScale";
import { StudentPage } from "../components/StudentPage";
import { goalOptions, ratingLabels, snapshotCopy as copy } from "../flow/snapshotCopy";
import {
  emptySnapshotForm,
  fieldIdFor,
  MAX_INTERESTS,
  orderedErrors,
  parseWeeklyHours,
  type SnapshotErrors,
  type SnapshotForm,
  toRequestBody,
  validateSnapshot,
} from "../flow/snapshotValidation";
import { GENERIC_ERROR, useApiResource } from "../hooks/useApiResource";
import { usePageTitle } from "../hooks/usePageTitle";
import "./SnapshotPage.css";

// Journey 1 / BR-1: the career snapshot. GET /api/snapshots/questions gives the skill
// areas (from the database); POST /api/snapshots saves everything in one go. The answers
// are the student's own view, not an assessment: nothing is scored.

export function SnapshotPage() {
  usePageTitle(copy.pageTitle);
  const questions = useApiResource(getSnapshotQuestions);
  // Set when saving finds a snapshot already there (e.g. saved in another tab).
  const [savedElsewhere, setSavedElsewhere] = useState(false);

  if (questions.status === "loading") return <PageLoading>Loading your career snapshot…</PageLoading>;
  if (questions.status === "error") return <PageError message={questions.error} onRetry={questions.reload} />;
  if (questions.data.completed || savedElsewhere) return <AlreadyCompleted />;
  if (!questions.data.careerPath || questions.data.skillAreas.length === 0) return <NotAvailable />;
  return <SnapshotFormView questions={questions.data} onAlreadyCompleted={() => setSavedElsewhere(true)} />;
}

function AlreadyCompleted() {
  return (
    <PageMessage
      asMain
      tone="success"
      icon="check"
      title="You've already completed your career snapshot"
      actions={
        <Link to="/dashboard" className={buttonClassName({})}>
          Go to your dashboard
        </Link>
      }
    >
      <p>It's your starting point and can't be changed.</p>
    </PageMessage>
  );
}

function NotAvailable() {
  return (
    <PageMessage asMain icon="info" title="The career snapshot isn't available yet">
      <p>Please check back later.</p>
    </PageMessage>
  );
}

type FormViewProps = { questions: SnapshotQuestions; onAlreadyCompleted: () => void };

function SnapshotFormView({ questions, onAlreadyCompleted }: FormViewProps) {
  const navigate = useNavigate();
  const areas = questions.skillAreas;
  const [form, setForm] = useState<SnapshotForm>(emptySnapshotForm);
  const [errors, setErrors] = useState<SnapshotErrors>({});
  const [formError, setFormError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [failedSubmits, setFailedSubmits] = useState(0);
  // Guards against a second submit before React re-renders with busy=true.
  const sending = useRef(false);

  const clearError = (field: string) => setErrors(({ [field]: _removed, ...rest }) => rest);
  const update = (patch: Partial<SnapshotForm>, field: string) => {
    setForm((current) => ({ ...current, ...patch }));
    clearError(field);
  };
  const setRating = (skillAreaId: number, rating: number) => {
    setForm((current) => ({ ...current, ratings: { ...current.ratings, [skillAreaId]: rating } }));
    clearError(`ratings.${skillAreaId}`);
  };

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;

    const found = validateSnapshot(form, areas);
    setErrors(found);
    setFormError(undefined);
    if (Object.keys(found).length > 0) {
      setFailedSubmits((n) => n + 1);
      return;
    }

    sending.current = true;
    setBusy(true);
    try {
      await completeSnapshot(toRequestBody(form, areas));
      navigate("/dashboard", { state: { notice: copy.saved } });
    } catch (error) {
      sending.current = false;
      setBusy(false);
      if (error instanceof ApiError && error.code === "snapshot_exists") {
        onAlreadyCompleted();
        return;
      }
      const fieldErrors: SnapshotErrors = {};
      const other: string[] = [];
      if (error instanceof ApiError) {
        for (const { field, message } of error.fieldErrors) {
          if (fieldIdFor(field)) fieldErrors[field] ??= message;
          else other.push(message);
        }
      }
      setErrors(fieldErrors);
      const hasFieldErrors = Object.keys(fieldErrors).length > 0;
      setFormError(other[0] ?? (hasFieldErrors ? undefined : error instanceof ApiError ? error.message : GENERIC_ERROR));
      setFailedSubmits((n) => n + 1);
    }
  }

  // Progress: interests, goal, weekly time and one rating per skill area.
  const rated = areas.filter((a) => form.ratings[a.id]).length;
  const sections = [
    { label: "Interests", done: form.interests.trim().length > 0 },
    { label: "Goal", done: form.goal !== null },
    { label: "Weekly time", done: parseWeeklyHours(form.weeklyHours) !== null },
    { label: `Skill ratings (${rated} of ${areas.length})`, done: rated === areas.length },
  ];
  const answered = sections.slice(0, 3).filter((s) => s.done).length + rated;
  const total = 3 + areas.length;

  const summaryItems = orderedErrors(errors, areas).flatMap(([field, message]) => {
    const fieldId = fieldIdFor(field);
    return fieldId ? [{ fieldId, message }] : [];
  });

  return (
    <StudentPage eyebrow={copy.eyebrow} title={copy.title} lead={copy.lead}>
      <div className="snapshot">
        <aside className="snapshot__aside" aria-label="About the snapshot">
          <div className="snapshot-card snapshot-before">
            <h2 className="snapshot-before__title">{copy.before.title}</h2>
            <ul className="snapshot-before__list">
              <li>
                <Icon name="clock" size={20} />
                <span>{copy.before.once}</span>
              </li>
              <li>
                <Icon name="sparkle" size={20} />
                <span>{copy.before.next}</span>
              </li>
            </ul>
          </div>
          <div className="snapshot-card snapshot-progress snapshot-progress--aside">
            <Progress answered={answered} total={total} sections={sections} />
          </div>
        </aside>

        <form className="snapshot__form" onSubmit={handleSubmit} noValidate aria-label={copy.pageTitle}>
          <ErrorSummary title={copy.errorTitle} message={formError} items={summaryItems} focusKey={failedSubmits} />

          <Section index={1}>
            <TextAreaField
              id="snapshot-interests"
              heading
              label={copy.interests.title}
              hint={copy.interests.hint}
              value={form.interests}
              maxLength={MAX_INTERESTS}
              onChange={(interests) => update({ interests }, "interests")}
              error={errors.interests}
            />
          </Section>

          <Section index={2}>
            <RadioGroupField
              id="snapshot-goal"
              heading
              legend={copy.goal.title}
              options={goalOptions.filter((o) => questions.goals.includes(o.value))}
              value={form.goal}
              onChange={(goal) => update({ goal }, "goal")}
              error={errors.goal}
            />
          </Section>

          <Section index={3}>
            <NumberField
              id="snapshot-hours"
              heading
              label={copy.hours.title}
              hint={copy.hours.hint}
              suffix={copy.hours.suffix}
              value={form.weeklyHours}
              onChange={(weeklyHours) => update({ weeklyHours }, "weeklyHours")}
              error={errors.weeklyHours}
            />
          </Section>

          <Section index={4}>
            <div className="snapshot-ratings">
              <h2 className="field__heading">{copy.ratings.title}</h2>
              <p className="field__hint">{copy.ratings.hint}</p>
              <div className="snapshot-ratings__list">
                {areas.map((area) => (
                  <RatingScale
                    key={area.id}
                    id={`snapshot-rating-${area.id}`}
                    subject={area.name}
                    questionPrefix={copy.ratings.questionPrefix}
                    labels={ratingLabels}
                    value={form.ratings[area.id] ?? null}
                    onChange={(rating) => setRating(area.id, rating)}
                    error={errors[`ratings.${area.id}`]}
                  />
                ))}
              </div>
            </div>
          </Section>

          <div className="snapshot__submit">
            <div className="snapshot-progress snapshot-progress--inline">
              <ProgressBar answered={answered} total={total} />
            </div>
            <Button type="submit" busy={busy} busyLabel={copy.submitBusy}>
              {copy.submit}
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

function ProgressBar({ answered, total }: { answered: number; total: number }) {
  const percent = Math.round((answered / total) * 100);
  return (
    <div className="progress">
      <p className="progress__count">
        <strong>{answered}</strong> of {total} answered
      </p>
      <div className="progress__track" aria-hidden="true">
        <div className="progress__fill" style={{ "--progress": `${percent}%` } as CSSProperties} />
      </div>
    </div>
  );
}

function Progress({ answered, total, sections }: { answered: number; total: number; sections: { label: string; done: boolean }[] }) {
  return (
    <>
      <h2 className="snapshot-progress__title">{copy.progressTitle}</h2>
      <ProgressBar answered={answered} total={total} />
      <ul className="snapshot-progress__list">
        {sections.map((section) => (
          <li key={section.label} className={section.done ? "is-done" : undefined}>
            {section.done ? <Icon name="check" size={16} /> : <span className="snapshot-progress__ring" aria-hidden="true" />}
            <span>
              {section.label}
              <span className="visually-hidden">{section.done ? ": done" : ": not done yet"}</span>
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}
