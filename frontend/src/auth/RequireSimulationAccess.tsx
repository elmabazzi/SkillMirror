import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";
import { PageError } from "../components/PageError";
import { PageLoading } from "../components/PageStatus";
import { useAuth } from "./AuthContext";
import { RequireSnapshot } from "./RequireSnapshot";

/**
 * For the simulation screens, which students and staff can both open: students as
 * participants (after the career snapshot, BR-1), content authors and administrators in
 * read-only TEST MODE. Navigation only: the API checks the role and the version on every
 * request (a student can never read a draft).
 */
export function RequireSimulationAccess({ children }: { children: ReactNode }) {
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
  if (state.user.role === "student") return <RequireSnapshot>{children}</RequireSnapshot>;
  return children;
}
