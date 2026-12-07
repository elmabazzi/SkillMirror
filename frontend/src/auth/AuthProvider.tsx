import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import * as authApi from "../api/auth";
import { ApiError, setUnauthorizedListener } from "../api/client";
import { AuthContext, type AuthContextValue, type AuthState } from "./AuthContext";

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: "loading" });
  const [check, setCheck] = useState(0);

  // Ask the API who is signed in: on first load and whenever refresh() is called.
  useEffect(() => {
    const controller = new AbortController();
    authApi
      .fetchCurrentUser(controller.signal)
      .then((user) => setState(user ? { status: "signed-in", user, via: "session" } : { status: "signed-out" }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState({ status: "error", message: error instanceof ApiError ? error.message : "Something went wrong." });
      });
    return () => controller.abort();
  }, [check]);

  // Any request answering 401 means the session ended (expired, or signed out in another tab).
  useEffect(() => {
    setUnauthorizedListener(() => setState({ status: "signed-out" }));
    return () => setUnauthorizedListener(null);
  }, []);

  const signIn = useCallback(async (input: authApi.SignInInput) => {
    const user = await authApi.signIn(input);
    setState({ status: "signed-in", user, via: "sign-in" });
    return user;
  }, []);

  const signUp = useCallback(async (input: authApi.SignUpInput) => {
    const user = await authApi.signUp(input); // the API signs the new student in
    setState({ status: "signed-in", user, via: "sign-up" });
    return user;
  }, []);

  const signOut = useCallback(async () => {
    try {
      await authApi.signOut();
    } catch (error) {
      // 401: the session had already ended, which is what signing out wants.
      if (!(error instanceof ApiError && error.status === 401)) throw error;
    }
    setState({ status: "signed-out" });
  }, []);

  const refresh = useCallback(() => {
    setState({ status: "loading" });
    setCheck((n) => n + 1);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ state, signIn, signUp, signOut, refresh }),
    [state, signIn, signUp, signOut, refresh],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
