import { BrowserRouter, Route, Routes } from "react-router";
import { AuthProvider } from "./auth/AuthProvider";
import { GuestOnly } from "./auth/GuestOnly";
import { RequireSimulationAccess } from "./auth/RequireSimulationAccess";
import { RequireSnapshot } from "./auth/RequireSnapshot";
import { RequireStaff } from "./auth/RequireStaff";
import { RequireStudent } from "./auth/RequireStudent";
import { SiteLayout } from "./components/SiteLayout";
import { DashboardPage } from "./pages/DashboardPage";
import { FeedbackPage } from "./pages/FeedbackPage";
import { LandingPage } from "./pages/LandingPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { SignInPage } from "./pages/SignInPage";
import { SignUpPage } from "./pages/SignUpPage";
import { SimulationPage } from "./pages/SimulationPage";
import { SubmissionPage } from "./pages/SubmissionPage";
import { SubmissionStatusPage } from "./pages/SubmissionStatusPage";
import { SnapshotPage } from "./pages/SnapshotPage";
import { TestModePage } from "./pages/TestModePage";

// One route per screen (src/pages/). Only screens that exist are routed. Student screens
// sit behind <RequireStudent>; those that need the career snapshot also behind
// <RequireSnapshot> (BR-1). Simulations: <RequireSimulationAccess> (students after the
// snapshot, staff in test mode); test mode: <RequireStaff>. Guards are navigation only: the API checks every request.
export default function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}

/** The session state and every route; tests render it inside a MemoryRouter. */
export function AppRoutes() {
  return (
    <AuthProvider>
      <Routes>
        <Route element={<SiteLayout />}>
          <Route index element={<LandingPage />} />
          <Route
            path="sign-in"
            element={
              <GuestOnly>
                <SignInPage />
              </GuestOnly>
            }
          />
          <Route
            path="sign-up"
            element={
              <GuestOnly>
                <SignUpPage />
              </GuestOnly>
            }
          />
          <Route
            path="snapshot"
            element={
              <RequireStudent>
                <SnapshotPage />
              </RequireStudent>
            }
          />
          <Route
            path="dashboard"
            element={
              <RequireStudent>
                <RequireSnapshot>
                  <DashboardPage />
                </RequireSnapshot>
              </RequireStudent>
            }
          />
          {/* Students (after the snapshot) and staff in read-only test mode. */}
          <Route
            path="simulations/:simulationId"
            element={
              <RequireSimulationAccess>
                <SimulationPage />
              </RequireSimulationAccess>
            }
          />
          {/* Students only (staff stay read-only): submitting, the evaluation status and feedback. */}
          <Route
            path="simulations/:simulationId/submit"
            element={
              <RequireStudent>
                <RequireSnapshot>
                  <SubmissionPage />
                </RequireSnapshot>
              </RequireStudent>
            }
          />
          <Route
            path="submissions/:submissionId"
            element={
              <RequireStudent>
                <RequireSnapshot>
                  <SubmissionStatusPage />
                </RequireSnapshot>
              </RequireStudent>
            }
          />
          <Route
            path="submissions/:submissionId/feedback"
            element={
              <RequireStudent>
                <RequireSnapshot>
                  <FeedbackPage />
                </RequireSnapshot>
              </RequireStudent>
            }
          />
          <Route
            path="test-mode"
            element={
              <RequireStaff>
                <TestModePage />
              </RequireStaff>
            }
          />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </AuthProvider>
  );
}
