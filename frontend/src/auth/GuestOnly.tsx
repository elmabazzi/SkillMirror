import type { ReactNode } from "react";
import { Navigate, useSearchParams } from "react-router";
import { PageLoading } from "../components/PageStatus";
import { useAuth } from "./AuthContext";
import { homePathFor, safeNextPath } from "./redirects";

const notices = {
  session: undefined, // already signed in when the page opened: no message
  "sign-in": "You're signed in.",
  "sign-up": "Your account is ready, and you're signed in.",
} as const;

/**
 * For the sign-in and sign-up pages. A signed-in user is sent on: to `?next=` if it is a
 * safe path on this site, otherwise to their role's home page. After using the form,
 * the next page shows a short confirmation.
 */
export function GuestOnly({ children }: { children: ReactNode }) {
  const { state } = useAuth();
  const [params] = useSearchParams();

  if (state.status === "loading") return <PageLoading>Checking whether you're signed in…</PageLoading>;

  if (state.status === "signed-in") {
    const to = safeNextPath(params.get("next")) ?? homePathFor(state.user.role);
    const notice = notices[state.via];
    return <Navigate to={to} replace state={notice ? { notice } : undefined} />;
  }

  return children;
}
