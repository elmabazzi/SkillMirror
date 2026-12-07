import { type FormEvent, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useAuth } from "../auth/AuthContext";
import { safeNextPath } from "../auth/redirects";
import { compactErrors, emailError, type FieldErrors, readSubmitError } from "../auth/validation";
import { AuthShell } from "../components/AuthShell";
import { Button } from "../components/Button";
import { ErrorSummary } from "../components/ErrorSummary";
import { TextField } from "../components/FormFields";
import { ExampleFeedback } from "../components/ExampleFeedback";
import { usePageTitle } from "../hooks/usePageTitle";

// Flow 1, step 1. POST /api/auth/sign-in; on success the API sets the HttpOnly session
// cookie and <GuestOnly> sends the user on. Every credential problem gets one message.

type Field = "email" | "password";
const FIELDS: readonly Field[] = ["email", "password"];
const FIELD_IDS: Record<Field, string> = { email: "sign-in-email", password: "sign-in-password" };

export function SignInPage() {
  usePageTitle("Sign in");
  const { signIn } = useAuth();
  const [params] = useSearchParams();
  const next = safeNextPath(params.get("next"));

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors<Field>>({});
  const [formError, setFormError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [failedSubmits, setFailedSubmits] = useState(0);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    const found = compactErrors<Field>({
      email: emailError(email),
      password: password ? undefined : "Enter your password.",
    });
    setErrors(found);
    setFormError(undefined);
    if (Object.keys(found).length > 0) {
      setFailedSubmits((n) => n + 1);
      return;
    }

    setBusy(true);
    try {
      await signIn({ email: email.trim(), password });
      // Signed in: <GuestOnly> redirects.
    } catch (error) {
      const { fieldErrors, message } = readSubmitError(error, FIELDS);
      setErrors(fieldErrors);
      setFormError(message);
      setFailedSubmits((n) => n + 1);
      setBusy(false);
    }
  }

  const clearError = (field: Field) => setErrors(({ [field]: _removed, ...rest }) => rest);

  return (
    <AuthShell
      variant="sign-in"
      eyebrow="AI-assisted, rubric-based feedback"
      tagline="Honest reflection,"
      taglineAccent="real practice, clear next steps."
      visual={<ExampleFeedback />}
      title="Sign in"
      lead="Welcome back. Pick up where you left off."
      footer={
        <>
          New to SkillMirror?{" "}
          <Link to={next ? `/sign-up?next=${encodeURIComponent(next)}` : "/sign-up"}>Create an account</Link>
        </>
      }
    >
      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        <ErrorSummary
          title="We couldn't sign you in"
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
          autoComplete="current-password"
          value={password}
          onChange={(value) => {
            setPassword(value);
            clearError("password");
          }}
          error={errors.password}
        />

        <Button type="submit" block busy={busy} busyLabel="Signing in…">
          Sign in
        </Button>
      </form>
    </AuthShell>
  );
}
