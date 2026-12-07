# SkillMirror

**See your career before you choose it.**

SkillMirror is a career exploration tool for Computer Science and IT students. Students try realistic Junior Frontend Developer tasks, get honest feedback against clear criteria, and leave with three concrete next steps.

This repository contains:

- a **website** (React + TypeScript + Vite): the landing page, sign-up and sign-in, the student's **career snapshot** (`/snapshot`), **dashboard** (`/dashboard`) and **simulation overview** (`/simulations/:id`: brief, full rubric, starter download, attempts), **submission** form, **evaluation status** and **feedback** screens, and a read-only **test mode** for content authors and administrators (`/test-mode`), all connected to the real API
- an **API** (Node.js + Express + TypeScript): `GET /health`, sign-up / sign-in / sign-out / me (Better Auth), and the signed-in backend of Flow 1 ([`docs/flow-1.md`](docs/flow-1.md)): career snapshot (see [Career snapshot API](#career-snapshot-api)), dashboard, simulations, brief and rubric, submissions, AI evaluation, feedback and reporting
- a **SQLite database** with the full v1 data model (better-sqlite3 + Drizzle ORM)
- an **AI-assisted feedback service** (OpenAI API, server-side only): rubric-based feedback per submission and the three next steps of the readiness summary; see [AI-assisted feedback](#ai-assisted-feedback)
- two **development-only scripts** that prepare a local database for Flow 1; see [Prepare a local database for Flow 1](#prepare-a-local-database-for-flow-1)

The whole Flow 1 student journey works in the browser: sign in → career snapshot → dashboard → S2 → submit → evaluation status → feedback. The rest of the product (readiness summary, sharing, admin) is documented in [`docs/`](docs/) but **not built yet**.

---

## Weekend 3 hand-in: Flow 1

**Flow 1** ([`docs/flow-1.md`](docs/flow-1.md)): a signed-in student completes the career snapshot, opens the S2 "Fix It in Production" simulation, reads its brief and rubric, submits their work, and gets AI-assisted, rubric-based feedback per criterion that they can report for human review or improve on in another attempt (at most three).

### Start the project: three commands

From the repository root, in Windows PowerShell (one-time set-up first: create `backend\.env` with `BETTER_AUTH_SECRET` and `DEV_ACCOUNT_PASSWORD`, see [step 1 below](#prepare-a-local-database-for-flow-1)):

```powershell
npm ci --prefix backend; npm ci --prefix frontend   # 1. install (once)
npm run dev --prefix backend                        # 2. Terminal 1: API on http://localhost:3000
npm run dev --prefix frontend                       # 3. Terminal 2: website on http://localhost:5173
```

Then, once, in a third terminal: `npm run db:seed-dev --prefix backend` (placeholder content, S1–S3, the published S2 version and the three test accounts). npm may warn that some install scripts were not run; that is expected, because `better-sqlite3` and `esbuild` use their bundled prebuilt binaries.

### Development test accounts

| Email | Role |
|---|---|
| `student@skillmirror.test` | Student (starts without a career snapshot) |
| `author@skillmirror.test` | Content author (read-only test mode) |
| `admin@skillmirror.test` | Administrator (read-only test mode) |

All three use the password **you** choose: put a local-only value (10–128 characters, never a real password) after `DEV_ACCOUNT_PASSWORD=` in `backend\.env`, which is git-ignored, then run the seed. No password is stored in this repository, and the seed never prints it. After changing it, run `npm run db:seed-dev --prefix backend -- --reset-dev-passwords`.

### ⚠ Development-only placeholder evaluator

The project has no OpenAI credits, so real AI feedback can't be generated. For the local demo, add `AI_EVALUATOR=dev-placeholder` to `backend\.env` and restart the API. Every feedback text then starts with **"PLACEHOLDER — development evaluation, not real AI feedback."**, and the feedback page shows a placeholder banner. This is **not** real feedback. The API refuses to start with this setting when `NODE_ENV=production`, and there is never a silent fallback between the real and the placeholder evaluator ([details](#placeholder-evaluator-development-only)).

### Tests and latest verified results

```powershell
npm test --prefix backend; npm run typecheck --prefix backend; npm run db:check --prefix backend
npm test --prefix frontend; npm run build --prefix frontend; npm run lint --prefix frontend
```

| Check | Result (7 December 2026) |
|---|---|
| Backend tests (node:test, in-memory database, no OpenAI calls) | **365 / 365 passed** |
| Backend typecheck, `db:check` | Passed |
| Frontend tests (Vitest + Testing Library, fake API) | **143 / 143 passed** |
| Frontend build (includes the TypeScript check), lint | Passed, no warnings |

Tests that cover the required points, for example:

| What | Test |
|---|---|
| Business rule: at most three evaluated attempts (BR-5) | `backend/src/routes/flow.test.ts`: "three evaluated attempts, then 409 attempt_limit; earlier attempts stay visible" |
| Business rule: a rejected submission uses no attempt (BR-5), a snapshot is required first (BR-1) | `flow.test.ts`: the 422 validation cases and "needs a completed snapshot (BR-1)" |
| Signed-out requests | `flow.test.ts`: "every Flow 1 endpoint answers 401 without a session"; `frontend/src/pages/SubmissionPage.test.tsx`: "signed out → sign-in, then back to the form" |
| Wrong role | `backend/src/routes/roles.test.ts` (the permission matrix with the three seeded accounts); `flow.test.ts`: "staff get 403 on student-only endpoints and cannot submit"; `testMode.test.ts`: students get 403 on the staff versions list |
| Another user's data | `flow.test.ts`: "another student's submission, feedback, retry and report answer exactly like a missing one" and "another student's attempts and dashboard show only their own data" |

---

## Requirements

| | Version |
|---|---|
| **Node.js** | **26 LTS (recommended)**. Minimum 22.12. Check with `node -v` |
| **npm** | Comes with Node.js |
| **Git** | Any recent version |

**Tested on:** Node.js v26.13.0, npm 11.20.0, Windows 11 Home, Windows PowerShell 5.1. Other versions from 22.12 upward meet every package's requirements but have not been tested.

If you use a Node version manager, the repository's [`.nvmrc`](.nvmrc) selects Node 26.

## Quick start: three commands

The frontend and backend are separate projects, each with its own `package.json`. Run every command **from the repository root** (the `SkillMirror` folder). `--prefix` tells npm which project to use, so you never need to `cd` into them.

First, clone the repository and go into it:

```powershell
git clone <repository-url> SkillMirror
cd SkillMirror
```

Then:

**1. Install both projects** (once, and again after pulling changes to a `package-lock.json`):

```powershell
npm ci --prefix backend; npm ci --prefix frontend
```

**2. Terminal 1: start the API.** This creates or updates the database first, then starts the server. It needs `BETTER_AUTH_SECRET` in `backend/.env` (see step 1 of [Prepare a local database for Flow 1](#prepare-a-local-database-for-flow-1)).

```powershell
npm run dev --prefix backend
```

**3. Terminal 2: start the website.** Open a **second** terminal in the same folder:

```powershell
npm run dev --prefix frontend
```

### Two terminals are required

Commands 2 and 3 each start a server that keeps running until you stop it with **Ctrl+C**. Run them in two separate terminal windows or tabs, both opened in the repository root. In VS Code, use **Terminal → New Terminal** twice, or the **Split Terminal** button.

### What you should see

| Open | Result |
|---|---|
| http://localhost:5173 | The SkillMirror landing page |
| http://localhost:5173/sign-up | Create a student account (needs the API running) |
| http://localhost:3000/health | `{"status":"ok","database":"ok"}` |

### Which terminal to use

| Terminal | Works as written? |
|---|---|
| **Windows PowerShell 5.1** (the default on Windows) | Yes, tested |
| PowerShell 7, Git Bash, macOS Terminal, Linux shells | Yes: the `;` in command 1 separates two commands in all of these |
| Windows Command Prompt (`cmd.exe`) | Command 1 only: `cmd` does not treat `;` as a separator. Run `npm ci --prefix backend` and `npm ci --prefix frontend` as two separate lines, or use PowerShell |

Do not use `&&` in Windows PowerShell 5.1. It is a syntax error there.

---

## Project structure

```
SkillMirror/
├── CLAUDE.md            Instructions for Claude Code
├── README.md            This file
├── docs/                Business, product rules, brand book, stack, data model
├── frontend/            Website: React + TypeScript + Vite
│   ├── public/brand/    Approved logo and icon (copies of docs/brand/logo)
│   └── src/
│       ├── pages/       One file per screen: landing, sign-in, sign-up, career snapshot, dashboard, simulation, submission, status, feedback, test mode
│       ├── components/  Reusable UI: form fields, rating scale, page states, landing page illustrations
│       ├── api/         The only code that calls the API (client.ts, auth.ts, flow.ts)
│       ├── auth/        Session state and route guards (RequireStudent, RequireSnapshot)
│       ├── flow/        Career snapshot wording and validation (same rules and messages as the API)
│       ├── hooks/       Small React hooks (scroll reveal, page title, loading an API resource)
│       ├── test/        TEST-ONLY helpers: a fake API and a router for the frontend tests
│       └── styles/      tokens.css (brand design tokens), global.css
└── backend/             API: Node.js + Express + TypeScript
    ├── .env.example     Template for backend/.env (secrets, git-ignored)
    ├── drizzle/         SQL migrations (committed)
    ├── data/            SQLite database file (created locally, not in Git)
    ├── scripts/         try-ai-feedback.ts (real OpenAI check), seed-dev.ts and complete-snapshot.ts (dev only)
    └── src/
        ├── routes/      HTTP endpoints (health only)
        ├── ai/          OpenAI client, prompts, output schemas and guardrails
        ├── services/    Evaluation, gap analysis and next steps (database + AI)
        ├── models/      Data model types inferred from the schema
        ├── test/        TEST-ONLY helpers and placeholder data for automated tests
        └── db/          Connection, migration runner, schema/
```

## Scripts

Run any of these from the repository root with `npm run <script> --prefix <project>`, for example `npm run build --prefix frontend`.

| Project | Script | What it does |
|---|---|---|
| backend | `dev` | Applies migrations, then starts the API and restarts it when files change |
| backend | `db:migrate` | Applies pending migrations to the database |
| backend | `db:generate` | Creates a new migration after a schema change (see below) |
| backend | `db:check` | Checks the migration files are consistent |
| backend | `db:seed-dev` | **Development only.** Adds placeholder simulation content and one [test account per role](#test-accounts-development-only) (see [below](#prepare-a-local-database-for-flow-1)). Options after `--`: `--no-accounts`, `--reset-dev-passwords`. Safe to run again |
| backend | `content:s2` | S2 content versions: `-- status`, `-- draft`, `-- publish --approver <administrator email>` (see [S2 content](#s2-content-fix-it-in-production)) |
| backend | `content:pack-starter` | Rebuilds the S2 starter ZIP in `frontend/public/starters/` from `content/s2-fix-it-in-production/starter/` |
| backend | `dev:complete-snapshot` | **Development only.** Gives an existing student a completed career snapshot: `-- <email>`. Safe to run again |
| backend | `typecheck` | Type-checks the backend |
| backend | `test` | Runs the automated tests (no OpenAI calls, no cost) |
| backend | `ai:check` | Checks that `OPENAI_API_KEY` works: **one free request, no text generation**. Add `-- --credits` to also detect missing credits |
| backend | `ai:try` | Optional: generates real feedback with test-only content. **Needs API credits** |
| frontend | `dev` | Starts the website with hot reload |
| frontend | `build` | Type-checks and builds the production site into `frontend/dist/` |
| frontend | `preview` | Serves the production build locally |
| frontend | `lint` | Lints the frontend with Oxlint |
| frontend | `test` | Runs the frontend tests (Vitest + Testing Library, fake API, no network) |

## Database

- The database is a single file, `backend/data/skillmirror.db`. It is created automatically and is **excluded from Git**.
- The schema is defined in `backend/src/db/schema/` and explained, with a diagram, in [`docs/data-model.md`](docs/data-model.md).
- **Reset the database:** stop the API, delete `backend/data/skillmirror.db` (plus any `-wal` / `-shm` files next to it), then start the API again.
- **Change the schema:** edit the files in `backend/src/db/schema/`, then run:

  ```powershell
  npm run db:generate --prefix backend -- --name describe_the_change
  ```

  Review the new SQL file in `backend/drizzle/` and commit it. Never edit a migration that has already been committed.

## Configuration

The API needs one setting, `BETTER_AUTH_SECRET` (below); everything else has a default. Settings come from environment variables or from an optional **`backend/.env`** file (git-ignored). Start from the template:

```powershell
Copy-Item backend\.env.example backend\.env
```

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | Port for the API |
| `DATABASE_PATH` | `data/skillmirror.db` | Database file, relative to `backend/` |
| `OPENAI_API_KEY` | (empty) | Secret key for AI-assisted feedback. Without it, AI features report "not available" and everything else works |
| `OPENAI_MODEL` | `gpt-5-mini` | OpenAI model used for feedback |
| `OPENAI_TIMEOUT_MS` | `90000` | Time limit per OpenAI request |
| `OPENAI_MAX_OUTPUT_TOKENS` | `8000` | Upper limit on the length of an AI answer |
| `AI_SPOT_CHECK_RATE` | `0.1` | Share of evaluations sent to a random human spot check (BR-6) |
| `BETTER_AUTH_SECRET` | (none, **required**) | Signs session cookies. At least 32 random characters. The API refuses to start without it. See `backend/.env.example` for the other sign-in and upload settings |
| `DEV_ACCOUNT_PASSWORD` | (empty) | **Development only.** Password of the three [test accounts](#test-accounts-development-only), 10–128 characters. Read only by `db:seed-dev`; the API never uses it. Never set it in production |

**Never commit `backend/.env`, never put the key in frontend code, and never use a `VITE_` variable for it**: anything prefixed `VITE_` is published to every visitor's browser.

```powershell
# Windows PowerShell
$env:PORT = "3001"; npm run dev --prefix backend
```

```bash
# Git Bash, macOS, Linux
PORT=3001 npm run dev --prefix backend
```

## Prepare a local database for Flow 1

**Development only.** The real S1–S3 content does not exist yet. To try Flow 1 locally, two scripts fill the gap (the second is optional now that the snapshot screen exists):

| Script | What it does |
|---|---|
| `db:seed-dev` | Adds the Junior Frontend Developer path with its 8 skill areas and 11 criteria (rules-and-flows §5/§6), S1–S3, and one **published S2 version** with its 8-criterion rubric. The brief, summary and level descriptors are **placeholders**: every text starts with "PLACEHOLDER — not real content.". The starter download is the real S2 starter ZIP (`/starters/s2-fix-it-in-production-v2.zip`); the seed also repairs the `example.com` link that earlier seeds stored. S1 and S3 show as "not available yet". If the path already exists, nothing changes. It also creates the three [test accounts](#test-accounts-development-only) |
| `dev:complete-snapshot` | Gives an **existing student** account a completed career snapshot (BR-1): placeholder answers and a self-rating of 2 for **every** skill area, saved in one transaction by the same service as `POST /api/snapshots` (`services/snapshots.ts`). It refuses unknown emails, staff accounts and accounts with a deletion request. If the student already has a snapshot, nothing changes |

Both refuse to run when `NODE_ENV=production`, and both can safely be run again. They write to the same database as the API (`DATABASE_PATH`), and the API does **not** need a restart.

All commands run from the repository root in Windows PowerShell:

```powershell
# 1. Once: create backend\.env and set BETTER_AUTH_SECRET and DEV_ACCOUNT_PASSWORD
Copy-Item backend\.env.example backend\.env
$b = New-Object byte[] 48; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b)
#    Paste the printed value after BETTER_AUTH_SECRET= in backend\.env.
#    Then choose a local-only password (10–128 characters) after DEV_ACCOUNT_PASSWORD=
#    and save the file.

# 2. Once: install
npm ci --prefix backend; npm ci --prefix frontend

# 3. Terminal 1: start the API (applies migrations; keep it running)
npm run dev --prefix backend

# 4. Terminal 2: start the website (keep it running)
npm run dev --prefix frontend

# 5. Terminal 3: add the placeholder content and the three test accounts
npm run db:seed-dev --prefix backend

# 6. In the browser: sign in at http://localhost:5173/sign-in
#    as student@skillmirror.test with your DEV_ACCOUNT_PASSWORD.
#    You land on the career snapshot (/snapshot). Save it, and you reach your
#    dashboard (/dashboard); "Open S2" shows the brief, rubric and starter download,
#    and "Submit attempt 1" leads to the form, the evaluation status and the feedback.
#    The snapshot can be saved only once.

# 7. Optional, Terminal 3: skip the snapshot screen by giving that student a placeholder one
npm run dev:complete-snapshot --prefix backend -- student@skillmirror.test

# 8. Optional, Terminal 3: publish the real S2 content (version 2). The seed created it as a
#    draft; an administrator approves it, which retires the placeholder version 1 (BR-13).
#    Flow 1 works without it, on version 1.
npm run content:s2 --prefix backend -- publish --approver admin@skillmirror.test

# 9. Optional, without OpenAI credits: in backend\.env set AI_EVALUATOR=dev-placeholder,
#    then restart the API (Terminal 1). See "Placeholder evaluator" below.
```

`--email student@skillmirror.test` works in step 7 too. Staff accounts (`author@`, `admin@`) land on **test mode** (`/test-mode`): a read-only preview of each simulation in which they can pick any version, including the S2 version 2 draft. They see "This area is for students" on `/snapshot` and `/dashboard`.

Signing up a new student at `http://localhost:5173/sign-up` still works as well. Without the website, that can also be done by calling the API directly. The `Origin` header is required, because the API refuses state-changing requests from unknown origins:

```powershell
$body = @{ email = "student@example.com"; password = "choose-a-long-password"; ageConfirmed = $true; termsAccepted = $true } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/auth/sign-up -Headers @{ Origin = "http://localhost:5173" } -ContentType "application/json" -Body $body
```

**Start again from scratch:** stop the API, delete `backend\data\skillmirror.db` (plus any `-wal` / `-shm` files) and the `backend\data\uploads\` folder, then repeat steps 3 to 7.

## Test accounts (development only)

`npm run db:seed-dev --prefix backend` creates one local account per role, so every role can be tried. The addresses use `.test`, a top-level domain reserved for testing (RFC 2606), so they can't belong to anyone.

| Email | Role | Starts with |
|---|---|---|
| `student@skillmirror.test` | Student | No career snapshot, so the snapshot can be tried first |
| `author@skillmirror.test` | Content author | — |
| `admin@skillmirror.test` | Administrator | — |

**Password:** all three use `DEV_ACCOUNT_PASSWORD` from `backend\.env` (10–128 characters; local only, never a real password). `backend\.env` is git-ignored, and the seed never prints the password. Sign in at `http://localhost:5173/sign-in`, or with the API:

```powershell
$body = @{ email = "author@skillmirror.test"; password = "<your DEV_ACCOUNT_PASSWORD>" } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/auth/sign-in -Headers @{ Origin = "http://localhost:5173" } -ContentType "application/json" -Body $body -SessionVariable s
Invoke-RestMethod -Uri http://localhost:3000/api/auth/me -WebSession $s
```

**How the accounts are made:** the email and role of each account are fixed in `backend/src/devtools/devAccounts.ts`; they are never read from arguments or the environment. The password is hashed with Better Auth's own function, separately for each account. Both seed commands refuse to run when `NODE_ENV=production`, including when it is set in `backend\.env`.

**What each role can do in v1** (checked by `backend/src/routes/roles.test.ts`):

| | Student | Content author / Administrator |
|---|---|---|
| Dashboard, career snapshot (questions, saving, status) | ✅ own only | ❌ 403 |
| Published S2 overview, brief and rubric | ✅ after the snapshot (otherwise 409 `snapshot_required`) | ✅ test mode, no snapshot needed |
| Draft versions and their rubrics | ❌ 404 (unless the student submitted against that version) | ✅ test mode |
| List of every version (`GET /api/simulations/:id/versions`) | ❌ 403 | ✅ test mode |
| Attempts and submitting | ✅ | ❌ 403, nothing is stored |
| A submission, its feedback, retrying the evaluation, reporting feedback | ✅ own only; another student's answers 404, like a missing record | ❌ 403 (no access to student data) |

Staff have one screen and one endpoint of their own: the read-only test mode and the versions list behind it. There are no admin tools in v1; publishing is done with `content:s2`.

**When you run the seed again:**

| Output | Meaning |
|---|---|
| `created` | The account was created |
| `unchanged` | The account exists with the right role and the current `DEV_ACCOUNT_PASSWORD` |
| `⚠ … exists as <role>` | The address exists with a different role (for example, someone signed up with it). The seed never changes roles |
| `⚠ … has a deletion request` | Left alone; it can't sign in |
| `⚠ … password differs from DEV_ACCOUNT_PASSWORD` | You changed the password in `.env`. Run `npm run db:seed-dev --prefix backend -- --reset-dev-passwords` to set the new one. This ends the account's sessions, and only touches the three test accounts if they still have their expected role |

- **No `DEV_ACCOUNT_PASSWORD`:** the content is still seeded, the accounts are skipped, and the seed prints what to do (exit code 1).
- **Content only:** `npm run db:seed-dev --prefix backend -- --no-accounts` (this doesn't need `BETTER_AUTH_SECRET` or `DEV_ACCOUNT_PASSWORD`).

## Career snapshot API

The career snapshot (Journey 1) is the student's self-perception: interests, a goal, weekly time and a self-rating for each skill area. It is not an assessment. A completed snapshot is required before any brief, rubric or submission (BR-1; otherwise 409 `snapshot_required`). The `/snapshot` screen uses these endpoints.

**Access:** both endpoints need a signed-in **student** (the `sm.session_token` session cookie). Without a session → 401 `unauthorized`; a content author or administrator → 403 `forbidden`. `POST` also needs an allowed `Origin` header, like every state-changing request (otherwise 403 `origin_not_allowed`). The student is always the one in the session: the body cannot name a user.

### `GET /api/snapshots/questions`

What the snapshot form needs. The skill areas come from the database.

```json
{
  "status": "ok",
  "careerPath": { "id": 1, "name": "Junior Frontend Developer" },
  "skillAreas": [{ "id": 1, "name": "HTML & semantics" }],
  "goals": ["explore", "internship", "first_job"],
  "completed": false
}
```

`completed` says whether this student has already saved a snapshot. The saved answers are never returned, here or by any other endpoint (BR-9). Before any content exists, `careerPath` is `null` and `skillAreas` is empty.

### `POST /api/snapshots`

Saves the snapshot: a JSON body with exactly these fields (any other field, `userId` included, is refused):

| Field | Rule |
|---|---|
| `interests` | Text, required. Trimmed; not blank; at most 2,000 characters |
| `goal` | `"explore"`, `"internship"` or `"first_job"` |
| `weeklyHours` | Whole number from 0 to 168 (a JSON number, not a string) |
| `ratings` | `[{ "skillAreaId": <id>, "rating": <1–4> }]`: exactly one entry for **every** skill area from `GET /api/snapshots/questions`, no duplicates, no other areas, whole numbers from 1 to 4, no other fields |

The snapshot and all its ratings are saved together in one transaction (`backend/src/services/snapshots.ts`): either everything is stored or nothing is.

| Response | When |
|---|---|
| **201** `{ "status": "ok", "completed": true, "completedAt": "<ISO date>" }` | Saved. The answers are not echoed back |
| **422** `validation_failed` | One or more fields are wrong. `errors` lists `{ field, message }`; a rating's field is `ratings.<skillAreaId>` (for example `ratings.3`), a field that is not allowed has its own name (for example `userId`). Nothing is stored |
| **409** `snapshot_exists` | This student already has a snapshot (one per student per career path). It cannot be changed; nothing is stored |
| **409** `snapshot_unavailable` | No career path or skill areas exist yet (run `db:seed-dev` in development) |
| **400** `invalid_json` / **413** `payload_too_large` | The body is not valid JSON, or is over 100 KB |
| **401** / **403** | See **Access** above |

Every error uses the API's one shape: `{ "status": "error", "code", "message", "errors"? }`.

## S2 content: "Fix It in Production"

S2 version 2 is real content: a junior frontend task at **Fernbrook Supply Co.**, a fictional online shop (BR-14). Customers report that product search and filters broke after a release. The student fixes the bugs in a small React app, makes the filters accessible, adds regression tests, and writes bug notes and a pull request description.

| Part | Where |
|---|---|
| Summary, brief, level descriptors for the 8 S2 criteria | `backend/src/content/s2FixItInProduction.ts` |
| Starter project (React + Vite + Vitest) | `content/s2-fix-it-in-production/starter/` |
| Starter ZIP that students download | `frontend/public/starters/s2-fix-it-in-production-v2.zip`, served by the website at `/starters/…` |
| Answer key and rubric mapping (authors only) | **Not in this repository** (it is public): kept privately by the content team. `.gitignore` refuses answer-key files under `content/` as a safety net |

**Versioning (BR-13).** Published versions are never edited:
1. `npm run content:s2 --prefix backend -- draft` creates the next version as a **draft**. It keeps the published rubric criteria; only the level descriptors are new.
2. `npm run content:s2 --prefix backend -- publish --approver <administrator email>` publishes it. Only an active administrator can approve. The previous version is retired in the same transaction.

`db:seed-dev` creates the draft but never publishes it. Earlier submissions keep the version they used.

## AI-assisted feedback

SkillMirror uses the OpenAI API on the **server only** to draft feedback. It assists human judgement and never replaces it.

**Per submission** (Journey 2): for each criterion of the published rubric of the exact simulation version, and only those, the AI returns:
- a level: Not yet demonstrated, Developing, Meets junior expectations or Strong
- evidence: what works and what is missing
- a "Try this" suggestion
- a confidence

There is **no total score, ranking, pass/fail result or readiness verdict**. Answers that contain one are rejected.

**Readiness summary** (Journey 3): after all three simulations, a separate step writes **exactly three next steps** from the skill-gap analysis (BR-8). Each step is tied to a gap or blind spot, with a "You're done when…" outcome and a time estimate.

**Safeguards:**
- Structured Outputs: strict JSON schemas, limited to the rubric's own criteria.
- Output validation, with one retry.
- Input size limits.
- Student text is passed as data, and the model is told never to follow instructions inside it.
- Low-confidence items and a random 10% go to the human review queue. Students can report any comment.
- `store: false`, and no names or email addresses are sent.

OpenAI states that API data is not used to train its models unless you opt in. Abuse-monitoring logs are kept for up to 30 days.

**Not available yet:**
- The AI service has no endpoint of its own. It runs in the background after a signed-in student submits S2 work, and only the owner can retry it or see the feedback.
- The real S1–S3 level descriptors, briefs and starter files are still to be written. The tests and `ai:try` use clearly labelled **TEST-ONLY placeholder content**.

### Placeholder evaluator (development only)

The OpenAI account currently has no credits, so real feedback cannot be generated. To try Flow 1 end to end locally, set this in `backend/.env` and restart the API:

```
AI_EVALUATOR=dev-placeholder
```

- **What it does:** gives deterministic example feedback for every rubric criterion. The level comes from simple visible signals, for example "is there a test file?" or "is there a `<label>`?"; it does not judge quality.
- **Labelling:** every comment and suggestion starts with **"PLACEHOLDER — development evaluation, not real AI feedback."**
- **Same path as real feedback:** the same rubric check, no-verdict guardrails (BR-4) and transaction. Invalid submissions are still rejected before storage, so they use no attempt.
- **Never in production:** the API **refuses to start** with this setting when `NODE_ENV=production`, and the evaluator also refuses each request there.
- **No fallback:** the default (`AI_EVALUATOR=openai`, or unset) always uses the real model. If the real model is unavailable, evaluation fails visibly and can be retried.

### Test it locally

```powershell
# 1. Automated tests: no API key needed, no cost
npm test --prefix backend
npm test --prefix frontend

# 2. Check that your API key works: no billing or credits needed
Copy-Item backend\.env.example backend\.env   # then edit OPENAI_API_KEY
npm run ai:check --prefix backend                 # 1 free request, no text generation
npm run ai:check --prefix backend -- --credits    # also detect missing credits (see below)
```

| `ai:check` result | Meaning |
|---|---|
| `OK (valid)` | OpenAI recognises the key. It also shows whether `OPENAI_MODEL` is available to it |
| `INVALID KEY` | HTTP 401: the key is wrong, incomplete or revoked |
| `NO CREDITS` | Only with `--credits`: the key is valid, but the account has no API credits. Feedback requests would be refused |
| `OK (valid_with_credits)` | Only with `--credits`: the key is valid and the account accepted a request |
| `NOT CONFIGURED` / `NO PERMISSION` / `TRY AGAIN` / `INCONCLUSIVE` | No key set / key not allowed for this project or model / temporary rate limit / network or OpenAI problem |

How it works:
- The key check lists the available models (`GET /v1/models`). That request is free, generates no text and works without credits.
- OpenAI has no endpoint that reports credits to an API key, so `--credits` sends **one** minimal request (`max_output_tokens: 16`, `store: false`). Without credits, OpenAI rejects it before generating anything, so it's free. With credits, it costs a tiny fraction of a cent.
- Neither mode retries, and the key is never printed.

```powershell
# 3. Optional, needs API credits: generate real feedback with test-only content
npm run ai:try --prefix backend
npm run ai:try --prefix backend -- --next-steps   # also the three next steps (4 more calls)
```

`ai:try` uses a temporary in-memory database and never touches `backend/data/skillmirror.db`.

## Troubleshooting

| Problem | Fix |
|---|---|
| `npm : File ... npm.ps1 cannot be loaded because running scripts is disabled` | PowerShell is blocking npm's launcher script. Run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once, or type `npm.cmd` instead of `npm` |
| `npm warn install-scripts ...` (esbuild, better-sqlite3) during install | Harmless. Recent npm versions ask before running install scripts. esbuild works without them, and better-sqlite3 uses the prebuilt binary included in its package, so nothing needs compiling |
| `4 moderate severity vulnerabilities` in the backend | These come from an old esbuild bundled inside **drizzle-kit**, a development-only tool; the advisory concerns esbuild's dev web server, which drizzle-kit does not use. `npm audit --omit=dev` reports 0. **Do not run `npm audit fix --force`**: it downgrades drizzle-kit and breaks migrations |
| `EADDRINUSE` / "Port 5173 is already in use" | Another program uses port 3000 or 5173. Stop it, or set `PORT` (API) as shown above. The website always uses 5173, because the API only accepts sign-in requests from `http://localhost:5173` (`ALLOWED_ORIGINS`) |
| `/health` returns `503` | The database is missing or not migrated. Run `npm run db:migrate --prefix backend` and check the API terminal for the error |
| `ai:try` says "AI-assisted feedback is not available right now" (`not_configured`) | `OPENAI_API_KEY` is missing or wrong in `backend/.env`. Create a key at platform.openai.com and paste it there |
| `ai:try` reports `quota_exhausted` | Your OpenAI account has **no API credits** left (`insufficient_quota` / `credit_balance_exhausted`). Add credits at platform.openai.com → Settings → Billing. These requests are not retried. Students only see "not available right now" |
| `ai:try` reports `rate_limited` | A **temporary** requests-per-minute or tokens-per-minute limit. SkillMirror already retried with back-off; wait a minute and try again |
| `EBADENGINE` / "Unsupported engine" warning | Your Node.js is older than 22.12. Install Node 26 LTS |

## Documentation

| Document | Contents |
|---|---|
| [docs/business.md](docs/business.md) | Problem, customers, market and business model |
| [docs/rules-and-flows.md](docs/rules-and-flows.md) | User roles, journeys, business rules and MVP scope |
| [docs/brand-book.md](docs/brand-book.md) | Logo, colours, typography and tone of voice |
| [docs/stack.md](docs/stack.md) | Technology stack |
| [docs/data-model.md](docs/data-model.md) | Database diagram, tables and integrity rules |
