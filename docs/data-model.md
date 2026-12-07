# SkillMirror — Data Model

| | |
|---|---|
| **Version** | 1.0 |
| **Date** | 22 November 2026 |
| **Related documents** | [rules-and-flows.md](rules-and-flows.md) · [business.md](business.md) · [stack.md](stack.md) |
| **Scope** | Version 1 (MVP) database schema. Created by migrations `backend/drizzle/0000_initial_schema.sql`, `0001_auth_tables.sql` (sign-in with Better Auth) and `0002_simulation_summary.sql` (overview text). |
| **Source of truth** | The Drizzle schema in `backend/src/db/schema/`. This document explains it; if they ever disagree, the schema wins and this document must be updated. |

Every table and field below comes from a rule or flow in [rules-and-flows.md](rules-and-flows.md). Nothing is stored "just in case".

---

## 1. Database diagram

```mermaid
erDiagram
    users ||--o{ snapshots : "completes"
    users ||--o{ submissions : "makes"
    users ||--o{ readiness_summaries : "owns"
    users |o--o{ simulation_versions : "approves (admin)"
    users |o--o{ reviews : "resolves (reviewer)"
    users ||--o{ submission_access_log : "accesses (admin)"
    users ||--o{ sessions : "signs in with"
    users ||--o{ accounts : "has password in"

    career_paths ||--o{ skill_areas : "has"
    career_paths ||--o{ simulations : "has"
    career_paths ||--o{ snapshots : "for"
    career_paths ||--o{ readiness_summaries : "for"

    skill_areas ||--o{ rubric_criteria : "measured by"
    skill_areas ||--o{ snapshot_ratings : "self-rated in"
    skill_areas ||--o{ next_steps : "targeted by"

    simulations ||--o{ simulation_versions : "versioned as"
    simulation_versions ||--o{ simulation_version_criteria : "rubric"
    rubric_criteria ||--o{ simulation_version_criteria : "used in"

    snapshots ||--o{ snapshot_ratings : "contains"

    simulation_versions ||--o{ submissions : "attempted on"
    submissions ||--o{ feedback_items : "receives"
    simulation_version_criteria ||--o{ feedback_items : "judged against"
    submissions ||--o{ reviews : "reviewed in"
    feedback_items |o--o{ reviews : "disputed in"
    submissions ||--o{ submission_access_log : "logged"

    readiness_summaries ||--o{ next_steps : "exactly 3"
    readiness_summaries ||--o{ share_links : "shared by"

    users {
        int id PK
        text email UK
        text role "student | content_author | administrator"
        timestamp age_confirmed_at
        timestamp terms_accepted_at
        timestamp deletion_requested_at "nullable"
        text name "library-required, always empty"
        text image "library-required, always NULL"
        bool email_verified "false until verification exists"
        timestamp created_at
        timestamp updated_at
    }
    sessions {
        int id PK
        text token UK
        int user_id FK
        timestamp expires_at
        text ip_address "always NULL"
        text user_agent "always NULL"
        timestamp created_at
        timestamp updated_at
    }
    accounts {
        int id PK
        int user_id FK
        text account_id
        text provider_id "credential"
        text password "library scrypt hash"
        text access_token "unused OAuth columns, NULL"
        timestamp created_at
        timestamp updated_at
    }
    verifications {
        int id PK
        text identifier
        text value
        timestamp expires_at
        timestamp created_at
        timestamp updated_at
    }
    career_paths {
        int id PK
        text name UK
    }
    skill_areas {
        int id PK
        int career_path_id FK
        text name
    }
    rubric_criteria {
        int id PK
        int skill_area_id FK
        text code UK "F-1, HT-1, ..."
        text name
    }
    simulations {
        int id PK
        int career_path_id FK
        text code "S1, S2, S3"
        text title
    }
    simulation_versions {
        int id PK
        int simulation_id FK
        int version_number
        text status "draft | published | retired"
        text summary "overview text"
        text brief
        text starter_url
        json required_deliverables
        int approved_by FK "nullable"
        timestamp published_at "nullable"
    }
    simulation_version_criteria {
        int simulation_version_id PK, FK
        int criterion_id PK, FK
        json level_descriptors
    }
    snapshots {
        int id PK
        int user_id FK
        int career_path_id FK
        text interests
        text goal "explore | internship | first_job"
        int weekly_hours
        timestamp completed_at
    }
    snapshot_ratings {
        int snapshot_id PK, FK
        int skill_area_id PK, FK
        int career_path_id FK
        int rating "1-4"
    }
    submissions {
        int id PK
        int user_id FK
        int simulation_id FK
        int simulation_version_id FK
        int attempt_number "1-3"
        text repo_url "nullable"
        text zip_path "nullable"
        json written_deliverables
        bool ai_used
        text ai_use_description "nullable"
        timestamp submitted_at
        timestamp evaluated_at "nullable"
    }
    feedback_items {
        int id PK
        int submission_id FK
        int simulation_version_id FK
        int criterion_id FK
        int level "0-3"
        text comment
    }
    reviews {
        int id PK
        int submission_id FK
        int feedback_item_id FK "nullable"
        text reason "reported | low_confidence | spot_check"
        timestamp created_at
        int reviewer_id FK "nullable"
        text response "nullable"
        timestamp resolved_at "nullable"
    }
    submission_access_log {
        int id PK
        int admin_id FK
        int submission_id FK
        text reason "quality_review | support | flagged"
        timestamp accessed_at
    }
    readiness_summaries {
        int id PK
        int user_id FK
        int career_path_id FK
        bool include_gap_analysis "default true"
        bool include_next_steps "default true"
        bool include_snapshot_answers "default false"
        bool include_full_feedback "default false"
        bool include_code "default false"
        timestamp generated_at
    }
    next_steps {
        int id PK
        int summary_id FK
        int career_path_id FK
        int position "1-3"
        text kind "gap | blind_spot | stretch"
        int skill_area_id FK
        text action
        text outcome
        text time_estimate
        text resource "nullable"
    }
    share_links {
        int id PK
        int summary_id FK
        text token_hash UK
        timestamp created_at
        timestamp expires_at "nullable = no expiry"
        timestamp revoked_at "nullable"
    }
```

---

## 2. Tables and the rules they come from

### Users and content

| Table | Purpose | Key constraints | Source |
|---|---|---|---|
| **users** | Registered accounts: students and internal staff. Visitors and summary viewers have no account. Also Better Auth's user model. | `email` unique. `role` limited to student / content_author / administrator. Age confirmation and terms acceptance are required. `name`, `image`, `email_verified`, `created_at` and `updated_at` exist because the library requires them (see §2a). | §2 roles, BR-2, BR-12, Journey 1 |
| **career_paths** | Target roles. v1 has one: Junior Frontend Developer. | `name` unique. | §1 |
| **skill_areas** | The skill profile of a career path (8 areas in v1). | Unique per path. | §6 |
| **rubric_criteria** | Criteria such as F-1 or A-2. Each maps to exactly one skill area. | `code` unique. | §5, §6 |
| **simulations** | S1, S2 and S3. | Unique code per path. | §7 |
| **simulation_versions** | Versioned content of a simulation: overview summary, brief, starter files, required deliverables. | Unique version number per simulation. Status limited to draft / published / retired. **At most one published version per simulation** (partial unique index). A published version must have `published_at`. | BR-13 |
| **simulation_version_criteria** | The published rubric of one version, with level descriptors per criterion. | Composite primary key (version, criterion). | BR-3, §1 |

### Sign-in (Better Auth)

Added by migration `0001_auth_tables`. The shape of these tables is set by the authentication library, [Better Auth](https://www.better-auth.com/), and only the library writes them (plus the staff CLI scripts, which hash passwords with the library's own function). This is a deliberate exception to "every column traces back to a rule": a column the library requires but SkillMirror does not need is kept **empty**, never filled.

| Table | Purpose | Key constraints | Source |
|---|---|---|---|
| **sessions** | One row per signed-in browser session. | `token` unique. Cascades from `users`. `expires_at` later than `created_at`. `ip_address` and `user_agent` are always empty (IP tracking is off; a hook blanks the user agent). The library stores the session token itself, not a hash; the cookie is signed with `BETTER_AUTH_SECRET` and sessions end after a fixed time. | flow-1 step 1, BR-12 |
| **accounts** | The user's sign-in method. Only provider `credential` (email + password) is used; `password` is the library's scrypt hash. | Cascades from `users`. The OAuth token columns are part of the library's model and stay empty. | flow-1 step 1 |
| **verifications** | Required by the library at start-up. Will hold email-verification and password-reset tokens once those exist. | Stays empty until then (email verification and reset are deferred: no email provider yet). | Library requirement |

#### §2a. Library-required columns in `users`

| Column | Value in SkillMirror |
|---|---|
| `name` | Always `''`. Names are never collected (data minimisation). |
| `image` | Always `NULL`. |
| `email_verified` | Always false until email verification is built. |
| `created_at`, `updated_at` | The real time of each insert or update. The SQL default `0` exists only so the columns could be added to existing rows. |

These columns were added with `ALTER TABLE ... ADD COLUMN`, which in SQLite cannot add table `CHECK`s or expression defaults. Rebuilding `users` instead is unsafe: Drizzle runs migrations in a transaction, where `PRAGMA foreign_keys=OFF` has no effect, so dropping `users` would cascade-delete every student's data. The rules above are therefore enforced in code (§4).

### Student journey

| Table | Purpose | Key constraints | Source |
|---|---|---|---|
| **snapshots** | The career snapshot. | One per student per career path. Goal limited to explore / internship / first_job. | Journey 1, BR-1 |
| **snapshot_ratings** | Self-rating (1–4) for each skill area. | Rating between 1 and 4. The skill area must belong to the snapshot's career path (enforced, see §3). | Journey 1, §6 |
| **submissions** | One evaluated attempt at a simulation. Uploads rejected by automatic validation are never stored, so they never use an attempt. | **Attempt number 1–3, unique per student per simulation** (the limit counts across versions). Exactly one of `repo_url` / `zip_path`. A description is required when `ai_used` is true. The version must belong to the stated simulation. | Journey 2, BR-5, BR-11, BR-13 |
| **feedback_items** | Level (0–3) and comment for one rubric criterion of one submission. | One per criterion per submission. **The criterion must be in the rubric of the exact version used** (enforced, see §3). There is no total-score column anywhere in the database. | BR-3, BR-4 |
| **reviews** | Human review queue: disputed feedback, low-confidence results and random spot checks. | Reason limited to reported / low_confidence / spot_check. A `reported` review must name the feedback item. The item must belong to the same submission. | BR-6 |
| **submission_access_log** | Records every time an administrator opens a student's submission. | Reason limited to quality_review / support / flagged. | §2 permission matrix ("logged") |
| **readiness_summaries** | The student's readiness summary and the sections they choose to include. | One per student per career path. **Code, snapshot answers and full feedback default to "not included"**. | BR-7, BR-9 |
| **next_steps** | The three recommended next steps. | Position 1–3, unique per summary. Kind limited to gap / blind_spot / stretch. Outcome and time estimate are required. The skill area must belong to the summary's career path. | BR-8 |
| **share_links** | Revocable, optionally expiring links to a summary. | Only a **hash** of the token is stored, so a copy of the database file cannot open shared summaries. `expires_at` is empty (no expiry) or later than `created_at`. | BR-9, BR-12 |

---

## 3. Integrity rules enforced by the database

SQLite only enforces foreign keys when each connection turns them on. `backend/src/db/client.ts` runs `PRAGMA foreign_keys = ON` for every connection, and `/health` reports an error if it is off.

| Rule | How it is enforced |
|---|---|
| Feedback only uses criteria from the rubric of the **exact version** the submission used (BR-3, BR-13) | `feedback_items` stores `simulation_version_id`. Composite foreign key (`submission_id`, `simulation_version_id`) → `submissions(id, simulation_version_id)`, and composite foreign key (`simulation_version_id`, `criterion_id`) → `simulation_version_criteria`. |
| A submission's version belongs to its simulation | Composite foreign key (`simulation_version_id`, `simulation_id`) → `simulation_versions(id, simulation_id)`. |
| At most 3 evaluated attempts per simulation (BR-5) | `CHECK (attempt_number BETWEEN 1 AND 3)` and `UNIQUE (user_id, simulation_id, attempt_number)`. |
| A rating only uses skill areas of the snapshot's career path (§6) | `snapshot_ratings` stores `career_path_id`. Composite foreign keys to `snapshots(id, career_path_id)` and `skill_areas(id, career_path_id)`. |
| A next step only targets skill areas of the summary's career path (BR-8) | `next_steps` stores `career_path_id`. Composite foreign keys to `readiness_summaries(id, career_path_id)` and `skill_areas(id, career_path_id)`. |
| A disputed feedback item belongs to the reviewed submission (BR-6) | Composite foreign key (`feedback_item_id`, `submission_id`) → `feedback_items(id, submission_id)`. |
| Only one published version per simulation (BR-13) | Partial unique index on `simulation_id` where `status = 'published'`. |
| Deleting an account deletes all of the student's data (BR-12) | Every student-owned table, including `sessions` and `accounts`, cascades from `users` (`ON DELETE CASCADE`). |
| Never more than three next steps (BR-8) | `CHECK (position BETWEEN 1 AND 3)` and `UNIQUE (summary_id, position)`. |
| The submission access log is an audit trail (§2) | `submission_access_log.admin_id` has no cascade: an administrator account cannot be deleted while it has log entries. |

Each composite foreign key points at columns that have their own unique key (for example `UNIQUE (id, simulation_version_id)` on `submissions`). SQLite requires this, and rejects inserts with "foreign key mismatch" without it.

---

## 4. Rules enforced in application code

The database cannot check these on its own, because they depend on other rows existing. Each must be enforced by the feature that writes the data, when that feature is built. Rules marked **Implemented** already have code and tests in `backend/src/services/`.

| Rule | Required behaviour |
|---|---|
| **Exactly three next steps (BR-8)** | Next steps 1, 2 and 3 **must be inserted together in one transaction**: all three are saved, or none are. A readiness summary is **not complete**, and must not be shown or shared, **unless all three exist**. **Implemented** in `services/nextSteps.ts`: regenerating replaces all three in one transaction, and an invalid answer keeps the previous three. |
| **Complete snapshot (Journey 1)** | The snapshot and a rating for every skill area of the path are saved in one transaction. **Implemented** in `services/snapshots.ts` (`completeSnapshot`), used by `POST /api/snapshots` and by the development script `dev:complete-snapshot`:<br>• **Before the transaction**, the answers are checked against the database: the interests are not blank and have at most 2,000 characters after trimming; the goal is `explore`, `internship` or `first_job`; the weekly hours are a whole number from 0 to 168; there is exactly one rating for **every** skill area of the path, each a whole number from 1 to 4, and none for an area outside the path. Any problem → 422 `validation_failed` with one field error each (`ratings.<skillAreaId>` for ratings); nothing is written.<br>• **Inside the transaction**, the snapshot row and all its ratings are inserted together. If any insert fails, nothing is kept.<br>• **One snapshot per student per path:** an existing snapshot (checked inside the transaction, and backed by the unique key `snapshots_user_path_unique`) → 409 `snapshot_exists`, and the stored answers stay unchanged.<br>• **No content yet:** without a career path or skill areas → 409 `snapshot_unavailable`.<br>• The route rejects unknown body fields, so the user id comes only from the session. No endpoint returns the saved answers (BR-9). |
| **Snapshot first (BR-1)** | A submission can only be created when the student has a completed snapshot for that career path. |
| **Summary prerequisites (BR-7)** | A summary is generated only when the snapshot exists and all three simulations have at least one evaluated submission. **Implemented** for next-step generation in `services/gapAnalysis.ts`. |
| **Latest attempt counts (BR-5)** | The gap analysis uses the evaluated submission with the highest `attempt_number` for each simulation. Earlier attempts stay visible. **Implemented** in `services/gapAnalysis.ts`. |
| **AI feedback is all-or-nothing (Journey 2)** | Feedback for every rubric criterion, `evaluated_at` and review-queue rows are saved in one transaction, only after the AI answer passes validation. If evaluation fails, the submission stays unevaluated and can be evaluated again. **Implemented** in `services/evaluation.ts`. |
| **Active share link (BR-9, BR-12)** | A link works only if `revoked_at` is empty, `expires_at` is empty or in the future, and the owner has no `deletion_requested_at`. A deletion request also sets `revoked_at` on all of the student's links immediately. |
| **Expiry choices (BR-9)** | The student can choose 7, 30 or 90 days, or no expiry. |
| **Published versions are not edited (BR-13)** | Changes create a new version. Publishing it retires the previous one in the same transaction. **Implemented** in `services/contentVersions.ts`: a new version starts as a draft with the published version's criteria; only an active administrator can publish it (`approved_by`), and the previous published version is retired in the same transaction. Used by `npm run content:s2`. |
| **Students submit; staff test (§2)** | Only students make real submissions. Content authors and administrators use test mode. **Implemented** in the routes (`requireRole`); staff get 403 on every student-only endpoint. The whole matrix is tested with the development accounts of every role in `routes/roles.test.ts`. |
| **Snapshot first (BR-1), in the API** | **Implemented** in `services/submissions.ts` and `services/simulations.ts`: no submission, brief or rubric without a completed snapshot (409 `snapshot_required`). |
| **Submit only to the current version (BR-13)** | A submission must use the simulation's currently published version; otherwise 409 `version_changed`. Students can still read an older version they submitted against. **Implemented**. |
| **One evaluation at a time (BR-5)** | A new submission is refused while an earlier one for the same simulation is unevaluated (409 `evaluation_pending`); the student retries that evaluation instead (`POST /api/submissions/:id/evaluate`), so a failed evaluation never costs an attempt. **Implemented**. |
| **Validation before storage (BR-5)** | Every check, including reading the code archive within the AI size limits, runs before the row is inserted. `attempt_number` is assigned in the insert transaction. **Implemented**. |
| **Code archive kept for evaluation** | Each submission's code (uploaded ZIP or downloaded GitHub archive) is stored as `UPLOADS_PATH/<submission id>.zip`. `zip_path` holds that file name for uploads; for repository links `repo_url` is stored and the archive file exists by the same naming rule. **Account deletion (BR-12, not built yet) must delete these files too.** |
| **A published version has a summary** | `summary` was added by `ALTER TABLE` with default `''`; publishing (not built yet) must require a non-empty summary. |
| **Ownership** | Every student endpoint looks up records by (id, signed-in user id); another student's record answers 404. The snapshot endpoints only ever read and write the signed-in student's own snapshot. **Implemented**. |
| **Library-required user columns stay empty (§2a)** | `users.name` is always `''` and `users.image` always `NULL`; sign-up never accepts them (the sign-up body is strict). |
| **Roles are never client-supplied (§2)** | Sign-up always creates a `student`. The sign-up body is validated strictly, so any extra field, including `role`, is rejected before the library runs. Staff accounts are created only by a CLI script. |
| **No sign-in after a deletion request (BR-12)** | A user with `deletion_requested_at` cannot create a session, and existing sessions are rejected. |
| **Sessions store no IP address or user agent** | IP tracking is off in the library, and a session hook blanks `user_agent`. |

---

## 5. Calculated, not stored

| Value | Calculated from |
|---|---|
| Skill-gap analysis: strength, gap, blind spot, not assessed (§6) | Snapshot ratings and the feedback levels of the latest evaluated attempts |
| Attempts remaining (BR-5) | Count of the student's submissions for the simulation |
| Submission status (evaluating / evaluation failed / feedback ready) | `evaluated_at`, plus whether the server is evaluating it right now (in memory) |
| "What a strong submission looks like" | The `strong` level descriptor of the exact version's rubric |
| Anonymised usage statistics (§2) | Aggregate queries |

Rubric levels (0–3), roles, goals and statuses are fixed lists, enforced with `CHECK` constraints instead of lookup tables.

---

## 6. Deliberately not stored

| Not stored | Why |
|---|---|
| Student names or other profile details | No rule needs them (data minimisation) |
| Plain passwords | Only the library's scrypt hash is stored, in `accounts.password` |
| IP addresses and browser details of sessions | Not needed (data minimisation); the library's columns stay empty |
| Total scores or "employability" numbers | Forbidden by BR-4 |
| Uploads rejected by automatic validation | They do not use an attempt (BR-5) |
| Plain share-link tokens | Only a hash is stored (BR-9) |
| Raw AI answers, prompts or model confidence scores | Only the validated result is kept, mapped to existing columns (§7) |

---

## 7. How AI-assisted feedback maps to the tables

The OpenAI integration (`backend/src/ai/`, `backend/src/services/`) uses the existing schema. It added **no tables or columns**.

| AI output | Stored as | Rule |
|---|---|---|
| Level per rubric criterion (0–3) | `feedback_items.level` (one row per criterion of the exact version's rubric) | BR-3, BR-13 |
| Evidence and "Try this" suggestion | `feedback_items.comment`, formatted as `<evidence>\n\nTry this: <suggestion>` (brand book §8) | Journey 2 |
| Low confidence for a criterion | A `reviews` row with reason `low_confidence` and that `feedback_item_id` | BR-6 |
| Random sample (about 10%) | A `reviews` row with reason `spot_check` | BR-6 |
| Student reports a comment | A `reviews` row with reason `reported` (one open review per item) | BR-6 |
| Evaluation finished | `submissions.evaluated_at` | BR-5 |
| Three next steps of the summary | `next_steps` positions 1–3, with `kind`, `skill_area_id`, `action`, `outcome`, `time_estimate`, `resource` | BR-8 |

Never stored or produced: a total, overall or numeric score, a ranking, a pass/fail result or a readiness or hiring verdict (BR-4). The service rejects AI answers that contain one.
