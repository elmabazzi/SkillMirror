import type { ReactNode } from "react";
import { Link, Navigate, useLocation } from "react-router";
import { buttonClassName } from "../components/buttonClassName";
import { PageError } from "../components/PageError";
import { PageMessage } from "../components/PageMessage";
import { PageLoading } from "../components/PageStatus";
import { usePageTitle } from "../hooks/usePageTitle";
import { useAuth } from "./AuthContext";

/**
 * For student-only screens (Flow 1). Navigation only: the API checks the session and the
 * role on every request, so hiding a screen is never the protection itself.
 * - checking the session → loading
 * - the API can't be reached → error with "Try again"
 * - signed out → sign-in, then back here (?next=, followed only if safe)
 * - content author or administrator → "This area is for students"
 */
export function RequireStudent({ children }: { children: ReactNode }) {
  const { state, refresh } = useAuth();
  const location = useLocation();

  if (state.status === "loading") return <PageLoading>Checking whether you're signed in…</PageLoading>;
  if (state.status === "error") {
    return <PageError title="We couldn't check your sign-in" message={state.message} onRetry={refresh} />;
  }
  if (state.status === "signed-out") {
    const next = `${location.pathname}${location.search}`;
    return <Navigate to={`/sign-in?next=${encodeURIComponent(next)}`} replace />;
  }
  if (state.user.role !== "student") return <StudentsOnly />;
  return children;
}

function StudentsOnly() {
  usePageTitle("For students");
  return (
    <PageMessage
      asMain
      icon="lock"
      title="This area is for students"
      actions={
        <Link to="/" className={buttonClassName({ variant: "secondary" })}>
          Back to home
        </Link>
      }
    >
      <p>The career snapshot and the simulations are part of the student journey. Staff accounts don't take part in it.</p>
    </PageMessage>
  );
}
