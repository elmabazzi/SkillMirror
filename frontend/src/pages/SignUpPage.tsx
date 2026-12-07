import { type FormEvent, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useAuth } from "../auth/AuthContext";
import { safeNextPath } from "../auth/redirects";
import {
  compactErrors,
  emailError,
  type FieldErrors,
  newPasswordError,
  PASSWORD_MAX,
  PASSWORD_MIN,
  readSubmitError,
} from "../auth/validation";
import { AuthShell } from "../components/AuthShell";
import { Button } from "../components/Button";
import { ErrorSummary } from "../components/ErrorSummary";
import { CheckboxField, TextField } from "../components/FormFields";
import { Icon } from "../components/Icon";
import { ReflectedSteps } from "../components/ReflectedSteps";
import { TermsSummary } from "../components/TermsSummary";
import { usePageTitle } from "../hooks/usePageTitle";

// Journey 1: create a student account (BR-2: 18 or older, terms accepted).
// POST /api/auth/sign-up sends exactly email, password, ageConfirmed and termsAccepted.
// The server always creates a student and signs them in; no role is ever sent from here.

type Field = "email" | "password" | "ageConfirmed" | "termsAccepted";
const FIELDS: readonly Field[] = ["email", "password", "ageConfirmed", "termsAccepted"];
const FIELD_IDS: Record<Field, string> = {
  email: "sign-up-email",
  password: "sign-up-password",
  ageConfirmed: "sign-up-age",
  termsAccepted: "sign-up-terms",
};
const TERMS_SUMMARY_ID = "sign-up-terms-summary";

export function SignUpPage() {
  usePageTitle("Create an account");
  const { signUp } = useAuth();
  const [params] = useSearchParams();
  const next = safeNextPath(params.get("next"));

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [errors, setErrors] = useState<FieldErrors<Field>>({});
  const [formError, setFormError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [failedSubmits, setFailedSubmits] = useState(0);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    const found = compactErrors<Field>({
      email: emailError(email),
      password: newPasswordError(password),
      ageConfirmed: ageConfirmed ? undefined : "Confirm that you are 18 or older.",
      termsAccepted: termsAccepted ? undefined : "Accept the terms and privacy notice to continue.",
    });
    setErrors(found);
    setFormError(undefined);
    if (Object.keys(found).length > 0) {
      setFailedSubmits((n) => n + 1);
      return;
    }

    setBusy(true);
    try {
      await signUp({ email: email.trim(), password, ageConfirmed: true, termsAccepted: true });
      // Account created and signed in: <GuestOnly> redirects.
    } catch (error) {
      const { fieldErrors, message } = readSubmitError(error, FIELDS);
      setErrors(fieldErrors);
      setFormError(message);
      setFailedSubmits((n) => n + 1);
      setBusy(false);
    }
  }

  const clearError = (field: Field) => setErrors(({ [field]: _removed, ...rest }) => rest);

  // Live hint: confirms the length rule as it is met. Display only; the checks on
  // submit (newPasswordError) and on the server are unchanged.
  const passwordLongEnough = password.length >= PASSWORD_MIN && password.length <= PASSWORD_MAX;

  return (
    <AuthShell
      variant="sign-up"
      eyebrow="Junior Frontend Developer path"
      tagline="See your career"
      taglineAccent="before you choose it."
      visual={<ReflectedSteps />}
      stageFooter={<TermsSummary variant="stage" />}
      title="Create your account"
      lead="Try realistic tasks and get AI-assisted feedback against a published rubric."
      footer={
        <>
          Already have an account?{" "}
          <Link to={next ? `/sign-in?next=${encodeURIComponent(next)}` : "/sign-in"}>Sign in</Link>
        </>
      }
    >
      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        <ErrorSummary
          title="We couldn't create your account"
          message={formError}
          items={FIELDS.flatMap((field) => {
            const message = errors[field];
            return message ? [{ fieldId: FIELD_IDS[field], message }] : [];
          })}
          focusKey={failedSubmits}
        />

        <TextField
          id={FIELD_IDS.email}
          label="Email address"
          type="email"
          autoComplete="email"
          hint="A university email is welcome but not required."
          value={email}
          onChange={(value) => {
            setEmail(value);
            clearError("email");
          }}
          error={errors.email}
        />
        <TextField
          id={FIELD_IDS.password}
          label="Password"
          type="password"
          autoComplete="new-password"
          hint={
            passwordLongEnough ? (
              <span className="field__hint-ok">
                <Icon name="check" size={16} />
                Long enough: {PASSWORD_MIN} or more characters.
              </span>
            ) : (
              `At least ${PASSWORD_MIN} characters. A short phrase is easy to remember.`
            )
          }
          hintLive
          value={password}
          onChange={(value) => {
            setPassword(value);
            clearError("password");
          }}
          error={errors.password}
        />

        <TermsSummary variant="inline" id={TERMS_SUMMARY_ID} />

        <fieldset className="auth-form__checks">
          <legend className="visually-hidden">Confirmations</legend>
          <CheckboxField
            id={FIELD_IDS.ageConfirmed}
            label="I am 18 or older."
            checked={ageConfirmed}
            onChange={(checked) => {
              setAgeConfirmed(checked);
              clearError("ageConfirmed");
            }}
            error={errors.ageConfirmed}
          />
          <CheckboxField
            id={FIELD_IDS.termsAccepted}
            label="I accept the terms and privacy notice summarised on this page."
            describedBy={TERMS_SUMMARY_ID}
            checked={termsAccepted}
            onChange={(checked) => {
              setTermsAccepted(checked);
              clearError("termsAccepted");
            }}
            error={errors.termsAccepted}
          />
        </fieldset>

        <Button type="submit" block busy={busy} busyLabel="Creating your account…">
          Create account
        </Button>
      </form>
    </AuthShell>
  );
}
