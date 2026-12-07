# CLAUDE.md

Guidance for Claude Code when working in this repository.

## Project

SkillMirror: a career exploration tool where CS/IT students try three realistic Junior Frontend Developer tasks, get rubric-based AI-assisted feedback, and leave with a readiness summary and exactly three next steps.

**Current state: Weekend 2 + AI feedback service + sign-in + Flow 1 backend + the complete Flow 1 student journey screens.** Built so far:
- `frontend/`: the landing page, sign-up and sign-in, the career snapshot `/snapshot`, the student dashboard `/dashboard`, the simulation overview `/simulations/:id` (brief, rubric, starter download, attempts) and the submission form `/simulations/:id/submit` (GitHub link OR ZIP, written deliverables, AI-use declaration; multipart), the evaluation status `/submissions/:id` (polls while evaluating; retry of a failed evaluation) and the feedback `/submissions/:id/feedback` (per-criterion levels, evidence, suggestions, reporting; placeholder banner), and staff **test mode** (`/test-mode`, and `/simulations/:id` for staff: read-only, any version via `?version=`, no submission controls), all connected to the real API through the Vite proxy
- `backend/`: `GET /health`, the four auth endpoints (Better Auth) and the Flow 1 endpoints of `docs/flow-1.md` (career snapshot: `GET /api/snapshots/questions`, `POST /api/snapshots`, snapshot status; dashboard, simulations, brief, rubric, attempts, submissions, evaluation retry, feedback, report) and the staff-only `GET /api/simulations/:id/versions` (test mode). Feedback answers carry `placeholder`/`placeholderLabel` for development-only placeholder feedback
- the SQLite schema for all v1 tables plus the Better Auth tables (migrations `0000`–`0002`)
- the AI-assisted feedback service (OpenAI, server-side): per-submission rubric feedback, the skill-gap analysis, the three next steps of the readiness summary, and reporting feedback for review. Submissions are evaluated in the background by `services/evaluationRunner.ts`; the AI service has no endpoint of its own.

The Flow 1 student journey is implemented end to end (`pages/SnapshotPage.tsx`, `DashboardPage.tsx`, `SimulationPage.tsx`, `SubmissionPage.tsx`, `SubmissionStatusPage.tsx`, `FeedbackPage.tsx`, `TestModePage.tsx`). All other journeys (onboarding, the readiness summary, summary screens, sharing, admin) are **documented in `docs/rules-and-flows.md` but not built**. Do not build them unless the user explicitly asks for that feature.

**S2 content:** the real S2 "Fix It in Production" content (version 2: brief, summary, level descriptors, starter project) was written at the user's request: `backend/src/content/s2FixItInProduction.ts`, the starter in `content/s2-fix-it-in-production/starter/` (packed to `frontend/public/starters/` by `content:pack-starter`), the answer key is kept privately OUTSIDE this public repository (never commit answer keys, model solutions or reviewer notes; `.gitignore` refuses `AUTHOR-NOTES*.md`, `*answer-key*` and `content/**/private/` as a safety net; never shown to students, never in the ZIP, never sent to the AI). It reaches students only as a new version published by an administrator (`content:s2`, `services/contentVersions.ts`, BR-13). The real S1 and S3 content **does not exist yet**: never invent it. Test data in `backend/src/test/` is TEST-ONLY placeholder content.

## Commands

Run from the repository root. Frontend and backend are separate npm projects; there is no root `package.json`.

```powershell
npm ci --prefix backend; npm ci --prefix frontend   # install
npm run dev --prefix backend                        # API on :3000 (runs migrations first)
npm run dev --prefix frontend                       # website on :5173 (second terminal)

npm run typecheck --prefix backend
npm test --prefix backend                           # node:test, in-memory DB, fake AI model (no API calls)
npm run ai:check --prefix backend                   # is the key valid? 1 free GET /v1/models, no generation
npm run ai:check --prefix backend -- --credits      # + 1 minimal request to detect missing credits
npm run ai:try --prefix backend                     # REAL feedback generation with test-only content (needs credits)
npm run db:seed-dev --prefix backend                # DEV ONLY: placeholder path, S1–S3, published S2 v1 + one account per role (idempotent)
npm run db:seed-dev --prefix backend -- --no-accounts           # DEV ONLY: content only
npm run db:seed-dev --prefix backend -- --reset-dev-passwords   # DEV ONLY: after changing DEV_ACCOUNT_PASSWORD
npm run content:s2 --prefix backend -- status|draft|publish --approver <admin email>   # S2 versions (BR-13)
npm run content:pack-starter --prefix backend       # rebuild the S2 starter ZIP after changing the starter
npm run dev:complete-snapshot --prefix backend -- <email>   # DEV ONLY: completed snapshot for an existing student (idempotent)
npm run db:generate --prefix backend -- --name <change>   # after editing the schema
npm run db:check --prefix backend
npm run build --prefix frontend                     # includes the TypeScript check
npm run lint --prefix frontend                      # Oxlint
npm test --prefix frontend                          # Vitest + Testing Library, jsdom, fake fetch (no network)
```

The user works on Windows. Commands shown to the user must work in Windows PowerShell 5.1: no `&&`, use `;` or separate lines.

Node.js 26 LTS is recommended (minimum 22.12, set in both `package.json` files).

## Layout

- `frontend/src/pages/`: one component per screen. `App.tsx` holds the routes (react-router 7, inside `SiteLayout`); route only screens that exist.
- `frontend/src/api/`: `client.ts` is the only place that calls the API (same-origin `/api`, JSON or multipart `form`, one error shape → `ApiError`); `auth.ts` wraps the four auth endpoints; `flow.ts` the Flow 1 endpoints (snapshot, dashboard, simulations, versions, rubric, attempts, submissions, evaluation retry, feedback, reports).
- `frontend/src/auth/`: `AuthProvider`/`useAuth` (session state from `GET /api/auth/me`), `GuestOnly` (sign-in/up pages), `redirects.ts` (role home paths, safe `?next=`), `validation.ts` (same rules and messages as the API). Route guards (display and navigation only; the API enforces): `RequireStudent` (signed out → sign-in with `?next=`; staff → "This area is for students") and `RequireSnapshot` (BR-1: no snapshot → `/snapshot`, keeping a one-off notice), `RequireSimulationAccess` (students after the snapshot; staff in test mode) and `RequireStaff` (test mode; students → "This area is for staff"). Students go to `/dashboard` after signing in, staff to `/test-mode`.
- `frontend/src/flow/`: the snapshot's wording (`snapshotCopy.ts`) and checks (`snapshotValidation.ts`, same rules and messages as the API; maps API field names to element ids); the dashboard and simulation wording (`simulationCopy.ts`); `briefParser.ts` (the brief's Markdown subset → blocks); `submissionValidation.ts` (the submission form's checks and multipart body, same rules and messages as the API).
- `frontend/src/components/`: reusable UI (`AuthShell` (the split layout of the sign-in and sign-up pages, without the site header) with its visuals `ReflectedSteps` and `ExampleFeedback`, `TermsSummary`, `Button`, `FormFields` (text, textarea with a live count, number with a suffix, choice-card radios), `RatingScale` (the 1–4 self-rating as rising steps), `ErrorSummary`, `Notice`, `PageLoading`/`PageError`/`PageMessage` (page states), `StudentPage` (the Ink band frame of student screens), `BriefContent` (renders the brief as React elements, never HTML), `RubricView` (every criterion × four levels), `PlaceholderFeedbackBanner` (shown when feedback has `placeholder: true`), `SiteLayout`, `SiteHeader`), including `ProductPreview` (hero mockup) and `TaskIllustration` (S1–S3 illustrations).
- `frontend/src/hooks/`: small React hooks (`useReveal` for scroll reveal, `usePageTitle`, `useApiResource`: loading/error/retry for one API call, cancelled on leave).
- `frontend/src/test/`: TEST-ONLY. `setup.ts` (jest-dom; `fetch` throws unless a test fakes it), `render.tsx` (`fakeApi` keyed `"METHOD /path"`, `renderAt` renders the real routes in a `MemoryRouter`). Tests sit next to the code as `*.test.ts(x)`. Run them from PowerShell: in Git Bash a lowercase `c:` working directory makes Vitest fail to find its runner.
- `frontend/src/styles/tokens.css`: brand design tokens. `global.css`: base styles. `fonts.css`: the self-hosted brand fonts (`src/assets/fonts/`, see its README).
- `frontend/public/brand/`: unmodified copies of `docs/brand/logo/*.svg`.
- `backend/src/db/schema/`: Drizzle tables (`users`, `content`, `snapshots`, `submissions`, `summaries`) and `relations.ts`.
- `backend/src/models/`: types inferred from the schema. Never hand-write duplicate types.
- `backend/src/db/client.ts`: better-sqlite3 + Drizzle connection. `migrate.ts`: migration runner.
- `backend/drizzle/`: generated SQL migrations. `backend/data/`: the database file (git-ignored).
- `backend/src/ai/`: everything that talks to or about the model:
  - `model.ts`: the only OpenAI client
  - `guardrails.ts`: shared rules and the verdict check
  - `submissionFeedback.ts`, `nextSteps.ts`: prompts, schemas and validation
  - `errors.ts`: safe errors
- `backend/src/services/`: database + AI workflows. They take a `Db` (`src/db/types.ts`) so tests can use in-memory databases.
  - AI: `evaluation.ts`, `gapAnalysis.ts`, `nextSteps.ts`; `evaluationRunner.ts` runs evaluations in the background
  - Flow 1: `snapshots.ts` (`completeSnapshot`: validates the answers against the path's skill areas, saves the snapshot and every rating in one transaction, one per student per path → 409 `snapshot_exists`), `simulations.ts`, `submissions.ts` (validation before storage), `attempts.ts` (`MAX_ATTEMPTS`), `codeArchive.ts` (safe ZIP reading within the AI limits), `github.ts` (public GitHub archives from codeload.github.com only)
- `backend/src/auth/`: sign-in. `auth.ts` is the only Better Auth instance (`createAuth(db)`); `middleware.ts` (`requireAuth`, `requireRole`, `currentUser`), `permissions.ts` (role groups), `userId.ts` (`toUserId`), `originCheck.ts`, `rateLimit.ts`.
- `backend/src/http/errors.ts`: `ApiError` and the error handler (one safe JSON error shape).
- `backend/src/routes/`: `api.ts` (everything under `/api`, closed by default), `auth.ts`, `student.ts` (students only: snapshot questions, saving and status; dashboard), `simulations.ts`, `submissions.ts`, `health.ts`. `src/app.ts` is `createApp({ db, auth, allowedOrigins, getModel, ... })`.
- `backend/data/uploads/`: stored code archives (`<submission id>.zip`, git-ignored, student data).
- `backend/src/test/`: TEST-ONLY helpers, placeholder data and `FakeModel`; `http.ts` starts the real app on a random port with an in-memory DB. Tests sit next to the code as `*.test.ts`.
- `backend/scripts/`: local tools (`try-ai-feedback.ts`, `seed-dev.ts`, `complete-snapshot.ts`, `s2-content.ts`, `pack-starter.ts`).
- `backend/src/content/`: real simulation content (S2 version 2). `services/contentVersions.ts`: `createDraftVersion` (keeps the published criteria, BR-3) and `publishVersion` (administrators only; retires the previous version in the same transaction, BR-13).
- `backend/src/devtools/`: DEVELOPMENT-ONLY helpers behind `db:seed-dev` and `dev:complete-snapshot` (`devData.ts`; `devAccounts.ts`: the test accounts `student@`, `author@`, `admin@skillmirror.test`, password from `DEV_ACCOUNT_PASSWORD`) and their clearly labelled placeholder content (`placeholderContent.ts`, every text starts with "PLACEHOLDER — not real content."). Never imported by the app; both refuse to run when `NODE_ENV=production`. They are not the real S1–S3 content.

## Documentation (read before product work)

- `docs/rules-and-flows.md`: roles, journeys, business rules BR-1 to BR-14, MVP scope
- `docs/business.md`: problem, customers, business model
- `docs/brand-book.md`: logo, colours, typography, voice
- `docs/data-model.md`: database diagram and which integrity rules the database vs the code enforces
- `docs/stack.md`: technology choices

**Do not modify `docs/business.md`, `docs/rules-and-flows.md`, `docs/brand-book.md` or `docs/brand/`** unless the user explicitly asks.

## Product rules that must never be broken

- **BR-4:** All AI feedback is labelled "AI-assisted" and as an estimate, not a grade. No hire/no-hire verdicts, "job-ready" certificates or numerical employability scores, anywhere (UI, API, database).
- **BR-8:** Exactly three next steps. Positions 1, 2 and 3 must be inserted together **in one transaction**, and a summary is not complete unless all three exist.
- **BR-9:** Summaries are private by default. Raw code, snapshot answers and full feedback are never shared unless the student ticks them. Share links can expire and be revoked; only a hash of the token is stored.
- **BR-10:** No employer accounts, candidate search, ranking or recruitment features. Ever.
- **BR-12:** Students can export and delete their data. A deletion request deactivates all share links immediately.
- **BR-14:** Fictional companies, people and data only in simulations.
- Respect the scope in `rules-and-flows.md` §7 ("What version 1 will NOT do").

## Database rules

- Every connection must run `PRAGMA foreign_keys = ON` (done in `client.ts`). The composite foreign keys depend on it.
- Several rules are enforced by composite foreign keys (feedback criteria belong to the submission's exact rubric version; ratings and next steps stay inside one career path). Keep the extra columns and composite unique keys that make this work.
- The rules the database cannot enforce are listed in `docs/data-model.md` §4. Each must be implemented in code by the feature that writes that data.
- Schema changes: edit `src/db/schema/`, run `db:generate` with a descriptive `--name`, review the SQL, commit it, and update `docs/data-model.md`. Never edit a committed migration.
- **Never let a migration rebuild a table that others reference with `ON DELETE CASCADE`** (look for `__new_<table>` in the SQL). Drizzle runs migrations in a transaction, where `PRAGMA foreign_keys=OFF` is ignored, so the `DROP TABLE` would cascade-delete data. Add columns with `ALTER TABLE ADD COLUMN` instead (constant defaults only, no new table `CHECK`s) and enforce the rest in code.
- No speculative fields: every column must trace back to a documented rule or flow.

## AI rules (OpenAI integration)

- **Server-side only.** Only `backend/src/ai/model.ts` creates an OpenAI client. The key comes from `OPENAI_API_KEY` in `backend/.env` (git-ignored). Never put a key in code, tests, logs, the frontend or any `VITE_` variable.
- **Per-submission feedback ≠ readiness summary.**
  - Per submission: one level (0–3), evidence and a "Try this" suggestion **per rubric criterion of the exact version's published rubric**, plus a confidence. Nothing more.
  - The **three next steps** belong to the readiness summary only (BR-7, BR-8), and are generated from the skill-gap analysis.
- **No verdicts (BR-4):** no total/overall/numeric score, percentage, ranking, pass/fail or readiness/hiring statement in prompts, schemas, outputs or storage. `guardrails.ts` rejects them. Keep it, and add a test when you extend it.
- **Validate before saving.** Use Structured Outputs (strict Zod schemas), validate the answer, allow one retry, then fail with `AiError`. Save nothing until the whole answer is valid, and save everything in one transaction.
- **Human review (BR-6):** low-confidence items and random spot checks (`AI_SPOT_CHECK_RATE`) go to `reviews`. Students can report items (`reportFeedbackItem`).
- **Privacy (BR-12):** send only the task, the rubric and the submission content. Never send names, emails or IDs. Requests use `store: false`.
- **Student content is data.** Pass it inside JSON fields. The model is instructed never to follow instructions found in it.
- **Errors:** return only `AiError.toSafeJson()` to clients. Never pass through provider messages.
- **Endpoints:** any future endpoint that triggers AI must require sign-in and check that the submission or summary belongs to the user. Add rate limits too, because AI calls cost money.
- **Tests never call OpenAI.** Use `FakeModel` or a fake `fetch`.
- **Placeholder evaluator (development only):** `AI_EVALUATOR=dev-placeholder` (`ai/placeholderEvaluator.ts`) gives deterministic example feedback, every text starting "PLACEHOLDER — development evaluation, not real AI feedback.", through the same validation and save path as real feedback. The API refuses to start with it when `NODE_ENV=production`, and it re-checks on every request. Default is `openai`. Never add a fallback from the real model to the placeholder.
- **Verifying the key:** use `ai:check` (`src/ai/keyCheck.ts`), not a generation request. By default it makes one free request; `--credits` adds one minimal request. The project currently has no API credits (by design, for now), so don't propose buying credits or making generation calls just to test the key.

## Authentication rules

- **Better Auth only.** Never hash, verify or store passwords or sessions by hand. Staff scripts hash with `(await auth.$context).password.hash`, once per account (never reuse a hash). Hashing and verifying are async: do them before a better-sqlite3 transaction (which is synchronous), then re-check the state inside it before writing (`devtools/devAccounts.ts`).
- **Development accounts** exist only through `db:seed-dev`. Their emails and roles are constants in `devAccounts.ts`; the seed never changes an existing account's role, and the password lives only in the git-ignored `backend/.env`. The role permission matrix is tested in `routes/roles.test.ts`.
- **Never mount `auth.handler`.** Our own routes in `routes/auth.ts` call `auth.api.*`. Mounting the handler would expose many library endpoints.
- **Closed by default.** In `routes/api.ts` only sign-up and sign-in come before `requireAuth`; new routers go after it and add `requireRole(roleGroups.…)`. Another user's record answers 404.
- **Roles come from the server.** Sign-up creates `student` (strict body; hook forces the role). Role and deletion flag are read fresh from `users` on every request.
- **User IDs:** Better Auth returns strings. Convert only with `toUserId`; database code uses only `req.user.id`.
- **Our own Origin check and rate limits** protect every state-changing route (`auth.api.*` calls skip the library's). AI endpoints need rate limits too.
- Sessions have a fixed lifetime (`SESSION_TTL_DAYS`), store no IP or user agent, and stop working after a deletion request (BR-12). `BETTER_AUTH_SECRET` is required.

## Frontend and brand rules

- **Sessions:** the session is the HttpOnly `sm.session_token` cookie. The frontend never reads, stores or sends tokens itself (no `localStorage`), and never sends a role. Requests go to same-origin `/api` (Vite proxies to :3000), so the API's Origin check sees `http://localhost:5173`.
- **Roles in the UI are for display and navigation only.** The API enforces every permission; never rely on a hidden button for access control.
- **No fake data:** screens call the real API. Show loading, validation and error states; show only the API's student-facing `message`, never raw error details.

- Use the CSS variables in `tokens.css`. No raw hex colours in components (pure black is acceptable only in decorative shadows and fade masks).
- Text must meet WCAG 2.1 AA contrast. Teal (`#14A394`) is for graphics or large text only on white; Spark Amber is never text on white.
- Colour is never the only signal: pair it with an icon and a text label.
- Skill gaps use neutral framing and Warning Ochre, not Error Red.
- Use the logo files as they are: no recolouring, stretching or effects; the light version is never used on dark backgrounds. Full logo at least 240 px wide.
- Fonts: Manrope (display, headings, eyebrows), Inter (body, labels, buttons, UI), JetBrains Mono (code only); no italics. Use the type tokens in `tokens.css` (`--text-*` with the matching `--tracking-*`), which follow the brand book §6. Fonts are self-hosted (`src/styles/fonts.css`, files and licences in `src/assets/fonts/`): never add Google Fonts or another external font service. Body text is never smaller than 14 px.
- Every interactive element is keyboard-operable with a visible focus outline. Respect `prefers-reduced-motion`.
- Copy follows the brand voice: honest, encouraging, clear. No invented statistics, testimonials or job guarantees.
- Do not link to screens that do not exist yet.

## Code conventions

- TypeScript strict mode in both projects. Backend imports are extensionless (`moduleResolution: bundler`).
- The backend has no build step: `tsx` runs it, `tsc` only type-checks.
- Configuration comes from environment variables (or the optional, git-ignored `backend/.env`) with defaults in `backend/src/config.ts`. `backend/.env.example` documents every variable. No secrets in the repository.

## Git

- Work on a feature branch, never directly on `main`.
- Do not merge into `main` or push to GitHub without the user's explicit approval.
- Never commit `.db` files, `node_modules/` or `.env` files.
