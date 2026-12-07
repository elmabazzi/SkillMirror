import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";
import { getSnapshotStatus } from "../api/flow";
import { PageError } from "../components/PageError";
import { PageLoading } from "../components/PageStatus";
import { useApiResource } from "../hooks/useApiResource";

/**
 * BR-1: a student completes the career snapshot before anything else. Use inside
 * <RequireStudent>. Without a snapshot the student goes to /snapshot (a one-off notice,
 * such as "Your account is ready…", travels with them). The API refuses simulations
 * without a snapshot anyway (409 snapshot_required); this keeps the journey in order.
 */
export function RequireSnapshot({ children }: { children: ReactNode }) {
  const status = useApiResource(getSnapshotStatus);
  const location = useLocation();

  if (status.status === "loading") return <PageLoading>Loading your progress…</PageLoading>;
  if (status.status === "error") {
    return <PageError message={status.error} onRetry={status.reload} />;
  }
  if (!status.data.completed) return <Navigate to="/snapshot" replace state={location.state} />;
  return children;
}
