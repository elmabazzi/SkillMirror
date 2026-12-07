import type { ReactNode } from "react";
import { Link, Navigate, useLocation } from "react-router";
import { buttonClassName } from "../components/buttonClassName";
import { PageError } from "../components/PageError";
import { PageMessage } from "../components/PageMessage";
import { PageLoading } from "../components/PageStatus";
import { usePageTitle } from "../hooks/usePageTitle";
import { useAuth } from "./AuthContext";

/**
 * For staff-only screens (content authors and administrators: simulation test mode).
 * Navigation only: the API checks the role on every request (students get 403).
 */
export function RequireStaff({ children }: { children: ReactNode }) {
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
  if (state.user.role === "student") return <StaffOnly />;
  return children;
}

function StaffOnly() {
  usePageTitle("For staff");
  return (
    <PageMessage
      asMain
      icon="lock"
      title="This area is for staff"
      actions={
        <Link to="/dashboard" className={buttonClassName({ variant: "secondary" })}>
          Go to your dashboard
        </Link>
      }
    >
      <p>Test mode lets content authors and administrators preview simulations. Your simulations are on your dashboard.</p>
    </PageMessage>
  );
}
