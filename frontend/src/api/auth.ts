import { apiRequest } from "./client";

// The four authentication endpoints (backend routes/auth.ts). The role is always
// decided by the server: sign-up creates a student, and the frontend never sends a role.

export type UserRole = "student" | "content_author" | "administrator";

export type SessionUser = { id: number; email: string; role: UserRole };

export type SignInInput = { email: string; password: string };

/** The sign-up body is strict on the server: exactly these four fields. */
export type SignUpInput = { email: string; password: string; ageConfirmed: true; termsAccepted: true };

type UserResponse = { status: "ok"; user: SessionUser };

/** The signed-in user, or null when there is no valid session. */
export async function fetchCurrentUser(signal?: AbortSignal): Promise<SessionUser | null> {
  try {
    const { user } = await apiRequest<UserResponse>("GET", "/api/auth/me", { signal, allowUnauthorized: true });
    return user;
  } catch (error) {
    if ((error as { status?: number }).status === 401) return null;
    throw error;
  }
}

export async function signIn(input: SignInInput): Promise<SessionUser> {
  const { user } = await apiRequest<UserResponse>("POST", "/api/auth/sign-in", { body: input, allowUnauthorized: true });
  return user;
}

export async function signUp(input: SignUpInput): Promise<SessionUser> {
  const { user } = await apiRequest<UserResponse>("POST", "/api/auth/sign-up", { body: input });
  return user;
}

export async function signOut(): Promise<void> {
  await apiRequest("POST", "/api/auth/sign-out", { allowUnauthorized: true });
}

export const roleLabels: Record<UserRole, string> = {
  student: "Student",
  content_author: "Content author",
  administrator: "Administrator",
};
