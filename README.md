# SkillMirror

**See your career before you choose it.**

SkillMirror is a career exploration tool for Computer Science and IT students. Students try realistic Junior Frontend Developer tasks, get honest feedback against clear criteria, and leave with three concrete next steps.

This repository contains:

- a **landing page** (React + TypeScript + Vite)
- an **API** (Node.js + Express + TypeScript): `GET /health`, sign-up / sign-in / sign-out / me (Better Auth), and the signed-in backend of Flow 1 ([`docs/flow-1.md`](docs/flow-1.md)): dashboard, simulations, brief and rubric, submissions, AI evaluation, feedback and reporting
- a **SQLite database** with the full v1 data model (better-sqlite3 + Drizzle ORM)
- an **AI-assisted feedback service** (OpenAI API, server-side only): rubric-based feedback per submission and the three next steps of the readiness summary; see [AI-assisted feedback](#ai-assisted-feedback)
- two **development-only scripts** that prepare a local database for Flow 1; see [Prepare a local database for Flow 1](#prepare-a-local-database-for-flow-1)

The Flow 1 **screens** are not built yet. The rest of the product (career snapshot screens, readiness summary, sharing, admin) is documented in [`docs/`](docs/) but **not built yet**.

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
│       ├── pages/       One file per screen (Weekend 2: LandingPage only)
│       ├── components/  Reusable UI, including the landing page illustrations
│       ├── hooks/       Small React hooks (scroll reveal)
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
| backend | `db:seed-dev` | **Development only.** Adds placeholder simulation content (see [below](#prepare-a-local-database-for-flow-1)). Safe to run again |
| backend | `dev:complete-snapshot` | **Development only.** Gives an existing student a completed career snapshot: `-- <email>`. Safe to run again |
| backend | `typecheck` | Type-checks the backend |
| backend | `test` | Runs the automated tests (no OpenAI calls, no cost) |
| backend | `ai:check` | Checks that `OPENAI_API_KEY` works: **one free request, no text generation**. Add `-- --credits` to also detect missing credits |
| backend | `ai:try` | Optional: generates real feedback with test-only content. **Needs API credits** |
| frontend | `dev` | Starts the website with hot reload |
| frontend | `build` | Type-checks and builds the production site into `frontend/dist/` |
| frontend | `preview` | Serves the production build locally |
| frontend | `lint` | Lints the frontend with Oxlint |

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

**Development only.** The real S1–S3 content and the career snapshot screens do not exist yet. To try Flow 1 locally, two scripts fill the gap:

| Script | What it does |
|---|---|
| `db:seed-dev` | Adds the Junior Frontend Developer path with its 8 skill areas and 11 criteria (rules-and-flows §5/§6), S1–S3, and one **published S2 version** with its 8-criterion rubric. The brief, summary, level descriptors and starter link are **placeholders**: every text starts with "PLACEHOLDER — not real content.", and the starter link points to `example.com`. S1 and S3 show as "not available yet". If the path already exists, nothing changes |
| `dev:complete-snapshot` | Gives an **existing student** account a completed career snapshot (BR-1): placeholder answers and a self-rating of 2 for **every** skill area, saved in one transaction. It refuses unknown emails, staff accounts and accounts with a deletion request. If the student already has a snapshot, nothing changes |

Both refuse to run when `NODE_ENV=production`, and both can safely be run again. They write to the same database as the API (`DATABASE_PATH`), and the API does **not** need a restart.

All commands run from the repository root in Windows PowerShell:

```powershell
# 1. Once: create backend\.env and set BETTER_AUTH_SECRET
Copy-Item backend\.env.example backend\.env
$b = New-Object byte[] 48; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b)
#    Paste the printed value after BETTER_AUTH_SECRET= in backend\.env and save it.

# 2. Once: install
npm ci --prefix backend

# 3. Terminal 1: start the API (applies migrations; keep it running)
npm run dev --prefix backend

# 4. Terminal 2: add the placeholder content
npm run db:seed-dev --prefix backend

# 5. Terminal 2: sign up a test student. Until the sign-up page exists, call the API directly:
$body = @{ email = "student@example.com"; password = "choose-a-long-password"; ageConfirmed = $true; termsAccepted = $true } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/auth/sign-up -Headers @{ Origin = "http://localhost:5173" } -ContentType "application/json" -Body $body

# 6. Terminal 2: give that student a completed snapshot
npm run dev:complete-snapshot --prefix backend -- student@example.com
```

The password must have at least 10 characters. Step 5 sets `Origin`, because the API refuses state-changing requests from unknown origins. `--email student@example.com` works in step 6 too.

**Start again from scratch:** stop the API, delete `backend\data\skillmirror.db` (plus any `-wal` / `-shm` files) and the `backend\data\uploads\` folder, then repeat steps 3 to 6.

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

### Test it locally

```powershell
# 1. Automated tests: no API key needed, no cost
npm test --prefix backend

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
| `EADDRINUSE` / port already in use | Another program uses port 3000 or 5173. Stop it, or set `PORT` (API) as shown above. Vite picks the next free port automatically and prints it |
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
