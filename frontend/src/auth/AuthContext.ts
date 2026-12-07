import { createContext, useContext } from "react";
import type { SessionUser, SignInInput, SignUpInput } from "../api/auth";

// Who is signed in, as the API reports it (GET /api/auth/me). The session itself is an
// HttpOnly cookie; this state only mirrors it for the interface, and every protected
// API request is still checked by the server.

export type AuthState =
  | { status: "loading" }
  | { status: "signed-out" }
  /** `via`: an existing session, or the form the user just used in this tab. */
  | { status: "signed-in"; user: SessionUser; via: "session" | "sign-in" | "sign-up" }
  /** The session could not be checked (API unreachable). */
  | { status: "error"; message: string };

export type AuthContextValue = {
  state: AuthState;
  signIn: (input: SignInInput) => Promise<SessionUser>;
  signUp: (input: SignUpInput) => Promise<SessionUser>;
  signOut: () => Promise<void>;
  /** Checks the session again (e.g. after "Try again"). */
  refresh: () => void;
};

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside <AuthProvider>");
  return value;
}
