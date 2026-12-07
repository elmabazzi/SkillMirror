# SkillMirror — Flow 1: Complete a Job Simulation

## 1. Flow overview

**Selected journey:** Journey 2 — Completing a job simulation and receiving feedback.

**Selected simulation:** S2 — Fix It in Production.

**Goal:** A registered student who has completed the career snapshot can complete the S2 job simulation, submit their work, receive AI-assisted rubric-based feedback, and choose to report the feedback, revise their work, or continue.

**Preconditions:**
- The user is signed in.
- The user's role is `student`.
- The student has completed the career snapshot for the Junior Frontend Developer career path.
- S2 has an available published version.

## 2. Roles involved

| Role | Permissions in this flow |
|---|---|
| Visitor | Cannot access the student dashboard or submit work. |
| Student | Can access their own dashboard, start S2, submit work and view their own feedback. |
| Summary viewer | Cannot access or submit simulations. |
| Content author | Can access simulation content in test mode, but cannot make real student submissions. |
| Administrator | Can access authorised administrative functions and review flagged feedback. |

All student data and submissions must remain private. Students can only access their own records.

## 3. Screens and steps

### Step 1 — Sign in

**Screen:** Sign-in page.

The student enters their email and password. The backend verifies their credentials and creates an authenticated session.

If the credentials are incorrect, the student sees an error message. If successful, they are redirected to the dashboard.

**Role:** Visitor / Student.

**Endpoints:**
- `POST /api/auth/sign-in`
- `GET /api/auth/me`

### Step 2 — Dashboard

**Screen:** Student dashboard.

The dashboard displays the student's progress and available simulations.

Before allowing the student to start a simulation, the backend checks whether their career snapshot is completed.

If the snapshot is incomplete, the student is redirected to the career snapshot page.

**Role:** Student.

**Endpoints:**
- `GET /api/dashboard`
- `GET /api/snapshots/status`

**Business rules:** BR-1.

### Step 3 — Select S2

**Screen:** Simulation overview.

The student selects S2 — Fix It in Production.

The page displays the simulation description, its current published version and availability.

**Role:** Student.

**Endpoints:**
- `GET /api/simulations`
- `GET /api/simulations/:simulationId`

**Business rules:** BR-1, BR-13.

### Step 4 — Read the simulation brief and rubric

**Screen:** Simulation instructions.

The student sees:
- The fictional workplace scenario.
- The task description and acceptance criteria.
- The starter repository or downloadable files.
- Required written deliverables.
- The published rubric and its level descriptions.
- A suggested time-box, with no countdown timer.

The student must be able to see the rubric before starting the task.

**Role:** Student.

**Endpoints:**
- `GET /api/simulations/:simulationId/versions/:versionId`
- `GET /api/simulations/:simulationId/versions/:versionId/rubric`

**Business rules:** BR-3, BR-13, BR-14.

### Step 5 — Prepare and submit the work

**Screen:** Submission form.

The student works in their own code editor and then submits:
- A repository link or ZIP file.
- Required written deliverables, such as bug notes and a PR description.
- An AI-tool-use declaration explaining whether and how AI tools were used.

The student cannot submit both a repository link and a ZIP file.

**Role:** Student.

**Endpoint:**
- `POST /api/simulations/:simulationId/submissions`

**Business rules:** BR-1, BR-5, BR-11, BR-13.

### Step 6 — Automatic validation

**Screen:** Submission validation result.

The backend checks that:
- The required files and written deliverables are present.
- The submission format and file size are valid.
- The student has not exceeded the three evaluated attempts.
- The simulation version belongs to the selected simulation.
- The student has a completed career snapshot.
- The student is submitting their own work.

If validation fails, the student receives an explanation and can correct the submission.

A submission rejected by automatic validation does not consume an attempt.

**Role:** Student.

**Endpoint:**
- `POST /api/simulations/:simulationId/submissions`

**Business rules:** BR-1, BR-5, BR-11, BR-13.

### Step 7 — AI-assisted evaluation

**Screen:** Evaluation/loading state.

After successful validation, the backend evaluates the submission against the published rubric.

Feedback must include a level and evidence-based comment for each criterion in the exact published rubric version used by the submission.

The evaluation must be saved only after the complete AI response passes validation.

If evaluation fails, the submission remains unevaluated and can be evaluated again without losing its attempt.

**Role:** Student (evaluation is performed by the backend).

**Endpoint:**
- `GET /api/submissions/:submissionId`
- `GET /api/submissions/:submissionId/feedback`

**Business rules:** BR-3, BR-4, BR-5, BR-6, BR-13.

### Step 8 — View feedback

**Screen:** Feedback page.

The student sees:
- A level for each rubric criterion.
- Evidence-linked comments and suggestions.
- Notes describing what a strong submission looks like.
- A clear label: "AI-assisted feedback — an estimate, not a grade".
- The number of evaluated attempts used and attempts remaining.
- An option to report a feedback item.
- An option to revise and resubmit or continue.

The platform must not show a total score, pass/fail result, hiring recommendation or job-ready verdict.

**Role:** Student.

**Endpoints:**
- `GET /api/submissions/:submissionId/feedback`
- `POST /api/feedback/:feedbackItemId/report`

**Business rules:** BR-4, BR-5, BR-6.

### Step 9 — Report feedback or continue

**Screen:** Feedback actions.

The student can report a specific feedback item if they disagree with it. The backend creates a review request for human review.

Alternatively, the student can return to revise their work if attempts remain, or continue to the next simulation.

**Role:** Student.

**Endpoints:**
- `POST /api/feedback/:feedbackItemId/report`
- `GET /api/simulations/:simulationId/attempts`

**Business rules:** BR-5, BR-6.

## 4. Security and access rules

- All student endpoints require authentication.
- Every endpoint is closed by default.
- Only users with the `student` role can make real submissions.
- Students can only view, report or modify their own submission-related data.
- Database queries must filter student-owned records using the authenticated user's ID.
- The backend must reject requests that attempt to access another student's submission by changing an ID in the URL.
- Content authors and administrators can use simulation test mode but cannot make real student submissions.
- Visitor users cannot access protected student pages or APIs.

## 5. Main business rules

| Rule | Required behaviour |
|---|---|
| BR-1 | A completed career snapshot is required before submission. |
| BR-3 | The published rubric must be visible before the student starts. |
| BR-4 | AI feedback must be labelled as an estimate; no total score or hiring verdict. |
| BR-5 | Maximum three evaluated submissions per student per simulation. |
| BR-6 | Students can report feedback for human review. |
| BR-11 | Each submission requires an AI-tool-use declaration. |
| BR-13 | Each submission and its feedback must refer to the exact simulation version used. |
| BR-14 | Simulation scenarios must use fictional companies, people and data. |

## 6. Completion criteria

The flow is complete when a student can sign in, access S2 after completing the career snapshot, read the task and rubric, submit valid work, receive rubric-based AI feedback, and report feedback or choose to revise.

The system must prevent unauthorised access, enforce the three-attempt limit, and ensure that students cannot access another student's data.

## 7. Implementation (Weekend 3)

The flow is implemented end to end. Screens (frontend routes) and the steps above:

| Step | Screen | Route |
|---|---|---|
| 1 | Sign-in | `/sign-in` (students then go to `/dashboard`) |
| 2 | Career snapshot, when missing (BR-1) | `/snapshot` (`GET /api/snapshots/questions`, `POST /api/snapshots`) |
| 2 | Dashboard | `/dashboard` |
| 3–4 | Simulation overview, brief, rubric and starter download | `/simulations/:simulationId` |
| 5–6 | Submission form; validation errors are shown on the form, and a rejected submission uses no attempt | `/simulations/:simulationId/submit` |
| 7 | Evaluation status (asks the API again while evaluating) | `/submissions/:submissionId` |
| 8–9 | Feedback, reporting, "Submit another attempt" | `/submissions/:submissionId/feedback` |

Endpoints added during implementation, beyond those listed in the steps:

- `POST /api/submissions/:submissionId/evaluate`: retries a failed evaluation of the student's own submission (step 7). It never creates a submission or uses another attempt.
- `GET /api/simulations/:simulationId/versions`: content authors and administrators only (students get 403). It lists every version for the read-only test mode (`/test-mode`, and `/simulations/:simulationId?version=<id>`), which has no submission controls.

Scope notes:

- Summary viewers have no part in this flow; the readiness summary and sharing are not built yet.
- Reported feedback items are stored as review requests (`reviews` table). There is no reviewer screen yet.
- "Continue to the next simulation": S1 and S3 have no published content yet, so the dashboard shows them as "not available yet".
- Real AI feedback needs OpenAI credits. Local demos use the development-only placeholder evaluator (`AI_EVALUATOR=dev-placeholder`, see the README), which the API refuses in production.
