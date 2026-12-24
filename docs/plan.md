# Dejapply: implementation plan

**Dejapply** (déjà vu + apply) is a web app to track job applications across LinkedIn, company sites, recruiters and email.

It should answer three questions quickly:

1. Have I already applied to this?
2. Where is each process, and what do I need to do next?
3. What happened this week?

## 1. Decisions

| Area | Decision |
|---|---|
| Name | Dejapply. Repo `dejapply`, packages `@dejapply/web`, `@dejapply/api` and `@dejapply/shared` |
| Repo | pnpm workspaces |
| Frontend | Vite, React, TypeScript |
| Routing and data | TanStack Router, TanStack Query |
| UI | Tintora, CSS Modules for app layout. No Tailwind |
| Drag and drop | dnd-kit |
| Forms and validation | React Hook Form, Zod schemas shared with the API |
| Backend | Node, Fastify, TypeScript |
| Database | Neon Postgres with Drizzle |
| Auth | Better Auth, GitHub only for the MVP |
| Hosting | Vercel Hobby, web and API in one project |
| Scheduled jobs | Vercel Schedules |
| Email | Resend, React Email |
| Tests | Vitest and Testing Library for unit tests, Fastify `inject` with a real Postgres for API tests, Playwright for smoke tests only |

### Who builds which UI

| Piece | Where | Needed by |
|---|---|---|
| Board, column, draggable card | This project | Phase 3 |
| Charts | This project (SVG with d3-scale) | Phase 8 |
| Date picker | Tintora `DateInput` | Phase 2 |
| File upload | Tintora `FileUpload`, `FileList`, `FilePreview` | Phase 7 |
| Command palette | **To be added to Tintora** | Phase 6 |
| New theme | **To be added to Tintora** | Phase 6 |

Neither Tintora addition blocks the MVP. Use the default Tintora theme and a normal search field until they ship. Style only with `--tintora-*` variables, so the new theme applies without changing app code.

## 2. Repo structure

```
apps/
  web/
    src/
      routes/
      features/
        board/
        positions/
        activities/
        search/
        settings/
        stats/
      lib/
  api/
    src/
      index.ts          # entry point, calls listen()
      build-server.ts   # creates the Fastify instance, used by tests
      auth/
      db/               # Drizzle schema, migrations
      modules/          # positions, steps, activities, settings, summary
      emails/
packages/
  shared/               # Zod schemas, types, pure logic
docs/
  changes/              # one report per pull request
  decisions/            # one file per big decision
vercel.json
CLAUDE.md
```

- Don't name any API file `src/app.ts` or `src/server.ts`. Vercel also treats those as possible entry points.
- Pure logic goes in `packages/shared` with unit tests: URL normalisation, duplicate scoring, move rules, summary period calculation.

## 3. Hosting setup

`vercel.json`:

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "services": {
    "web": { "root": "apps/web/" },
    "api": { "root": "apps/api/" }
  },
  "rewrites": [
    { "source": "/api/(.*)", "destination": { "service": "api" } },
    { "source": "/(.*)", "destination": { "service": "web" } }
  ],
  "schedules": {
    "hourly": {
      "schedule": "0 * * * *",
      "path": "/api/cron/hourly"
    }
  }
}
```

- Web and API share a domain, so there is no CORS and session cookies just work.
- The `/api` prefix is kept, so Fastify routes must start with `/api`.
- Schedules send `POST` with `Authorization: Bearer <CRON_SECRET>`. Return 401 if the secret is missing or wrong.
- Vercel Services and Schedules are both in **beta**. Tasks 0.6 and 0.7 prove they work with this repo before anything is built on them.
- **Fallback for Services:** two Vercel projects, with the web project rewriting `/api/*` to the API.
- **Fallback for Schedules:** a GitHub Actions scheduled workflow calling the same endpoint.
- Use Neon's pooled connection string and a driver that supports interactive transactions. Moves need them.
- Use separate Neon branches for development and production.

### Environment variables

```
DATABASE_URL
BETTER_AUTH_SECRET
BETTER_AUTH_URL
GITHUB_CLIENT_ID
GITHUB_CLIENT_SECRET
ALLOWED_GITHUB_ID      # numeric account ID, not the username
CRON_SECRET            # random, at least 16 characters
RESEND_API_KEY
EMAIL_FROM
```

Use separate GitHub OAuth apps for local and production.

## 4. Core rules

### Steps and columns

- A **step** is a board column: Applied, Recruiter call, Code assignment, Technical interview, Cultural fit, Offer.
- A **position step** is one stage in one position's process. Each position has its own ordered list.
- The same step can appear twice in one position, for example two technical interviews. Each entry can have its own label.
- Columns have one global order. A position's own order appears on its card as "Step 2 of 5".

### Moving a card

Each position has a `processMode`:

| Mode | Meaning | Allowed columns |
|---|---|---|
| `open` (default) | Process not known yet | All |
| `defined` | Steps are known | Only steps in this position's list |

- Moves can go forwards or backwards, and can skip steps.
- While dragging, dim invalid columns and refuse the drop.
- The API enforces the same rule and returns `422 INVALID_STEP`.
- In `open` mode, moving to a step that isn't in the list appends it. The real process gets recorded along the way.
- If the target column appears more than once in the list, choose the first matching entry after the current one. If there is none, choose the last matching entry.
- To advance between two entries in the same column, use "Next step" in the card menu.
- The current step can't be removed from a position's list. Move the card first.
- Reordering within a column changes only the rank and logs nothing.
- Every card also has a "Move to" menu, for keyboard and mobile use.

### Closing a position

- Outcomes: `rejected`, `withdrawn`, `ghosted`, `offer_accepted`, `offer_declined`, plus an optional reason.
- An outcome is not a column. The position keeps its last step, so stats can show where processes end.
- Closed positions leave the board but stay in search, duplicate checks and stats. They can be reopened.
- **Archiving** hides a position from normal lists. Archived positions still count in duplicate checks.

### Duplicate check

Runs while filling in the form. It **warns and never blocks**.

| Level | Rule |
|---|---|
| Exact | Same normalised URL |
| Likely | Same company or end client, and a similar title |
| Possible | Same agency and a similar title, or same company with a different title |

- Compare the entered company against both `company` and `endClient` on existing positions, and the reverse.
- Normalise URLs: lowercase the host, drop `www.`, the hash, the trailing slash and known tracking parameters such as `utm_*`.
- Do **not** drop all query parameters. Some job boards keep the job ID there.
- For LinkedIn, reduce to the job ID from `/jobs/view/<id>` or `currentJobId`.
- Normalise company names: lowercase, trim, drop suffixes such as B.V., Ltd, Inc and GmbH.
- Compare titles with Postgres `pg_trgm`. Start at a similarity of 0.5 and tune it with real data.
- Show company, title, source, date applied and current status in the warning, with a link.

### Activity log

- Logged automatically: created, applied, step changed, closed, reopened.
- Logged manually: call, email, interview, assignment, note.
- `occurredAt` is editable, so a call can be logged a day later. `createdAt` is not.
- A change and its activity are saved in the same transaction.
- After a drag, a toast offers **Undo**. It restores the previous step and removes that activity.

## 5. Data model

All app tables have `id` (uuid), `createdAt` and `updatedAt`. All user data has a `userId`, and every query filters on it.

Better Auth owns `user`, `session`, `account` and `verification`.

### MVP

**steps**

| Column | Notes |
|---|---|
| userId | |
| name | |
| color | Tintora token name |
| sortOrder | Column order |
| isDefault | Included in new positions |
| archivedAt | Steps in use are archived, not deleted |

**positions**

| Column | Notes |
|---|---|
| userId | |
| title, titleNormalized | |
| company, companyNormalized | Nullable, because recruiters may hide it |
| endClient, endClientNormalized | Nullable |
| recruiterName, recruiterAgency | Nullable |
| url, urlNormalized | Nullable |
| source | `linkedin_easy_apply`, `linkedin`, `company_site`, `recruiter`, `email`, `referral`, `job_board`, `other` |
| location, workMode, salaryText | Nullable |
| jobDescription | Pasted snapshot |
| appliedOn | Date |
| processMode | `open` or `defined` |
| currentPositionStepId | FK to position_steps, nullable |
| boardRank | Fractional index, sorted within the column |
| outcome, outcomeReason, closedAt | Null while active |
| lastActivityAt | Updated with each activity |
| archivedAt | |

At least one of `company` or `recruiterAgency` is required.

Indexes: `(userId, urlNormalized)`, `(userId, companyNormalized)`, `(userId, closedAt, archivedAt)`, and a trigram index on `titleNormalized`.

**position_steps**

| Column | Notes |
|---|---|
| positionId, stepId | |
| label | Optional, e.g. "System design" |
| sortOrder | |
| enteredAt, completedAt | |

**activities**

| Column | Notes |
|---|---|
| userId, positionId | |
| type | See the activity log rules |
| occurredAt | |
| body | Optional note |
| meta | jsonb, e.g. `{ fromStepId, toStepId }` |

**user_settings**

| Column | Notes |
|---|---|
| userId | Unique |
| timezone | Default `Europe/Amsterdam` |
| summaryEnabled | |
| summaryWeekday, summaryHour | Local time |
| summaryEmail | |
| quietAfterDays | Default 10, used from phase 6 |

**summary_runs**

| Column | Notes |
|---|---|
| userId, periodStart, periodEnd | Unique on `(userId, periodEnd)` |
| status | `pending`, `sent`, `failed` |
| sentAt, error | |

### Version 2

- **positions**: add `nextAction`, `nextActionDueOn`, `isWishlist`
- **contacts**: name, role, company, email, phone, linkedinUrl, notes
- **position_contacts**: positionId, contactId
- **documents**: name, kind (`cv`, `cover_letter`, `other`), version, mimeType, size, content (`bytea`)
- **position_documents**: positionId, documentId
- **process_templates** and **process_template_steps**

Limit documents to 4 MB, which stays under Vercel's request size limit. Never select `content` in list queries.

### Version 3

- **api_tokens**: name, tokenHash, lastUsedAt, revokedAt (browser extension)
- **calendar_events**: positionId, provider, externalId, startsAt, endsAt

## 6. API

Every route needs a session, except auth and cron. Errors use `{ code, message, details? }`.

### MVP

| Method | Path | Purpose |
|---|---|---|
| * | `/api/auth/*` | Better Auth |
| GET | `/api/me` | Current user and settings |
| GET | `/api/board` | Columns and active positions |
| GET | `/api/positions` | List, with `q`, `status`, `source`, `cursor` |
| POST | `/api/positions` | Create |
| POST | `/api/positions/check-duplicates` | Matches for a draft |
| GET | `/api/positions/:id` | Detail with steps and activities |
| PATCH | `/api/positions/:id` | Edit |
| PUT | `/api/positions/:id/steps` | Set process mode and ordered steps |
| POST | `/api/positions/:id/move` | Move or reorder |
| POST | `/api/positions/:id/undo-move` | Undo the last move |
| POST | `/api/positions/:id/close` | Set outcome |
| POST | `/api/positions/:id/reopen` | |
| POST | `/api/positions/:id/archive` | |
| POST | `/api/positions/:id/activities` | Add manual activity |
| PATCH, DELETE | `/api/activities/:id` | Manual activities only |
| GET | `/api/activities` | Global feed, by date range |
| GET | `/api/steps` | List columns |
| PATCH | `/api/settings` | |
| GET | `/api/settings/summary/preview` | Summary content as data |
| POST | `/api/settings/summary/test` | Send a summary now |
| POST | `/api/cron/hourly` | Protected by `CRON_SECRET`. Returns `{ sent, skipped, failed }` |

Move body: `{ stepId?, positionStepId?, beforeId?, afterId? }`. Send `positionStepId` to pick a specific entry when a step repeats.

### Version 2 and 3

CRUD for `/api/steps`, `/api/contacts`, `/api/documents` and `/api/templates`, plus `/api/stats`, `/api/export`, `/api/tokens` and `/api/autofill`.

## 7. Screens

| Route | Content |
|---|---|
| `/login` | GitHub button |
| `/` | Board |
| `/positions` | Table with search and filters, including closed |
| `/positions/new` | Form with live duplicate warning |
| `/positions/:id` | Details, steps, activity timeline |
| `/activity` | Everything, grouped by day |
| `/settings` | Weekly summary, timezone, theme |
| `/stats` | Version 2 |

**Card:** title, company (or "via agency"), source, step progress and days since last activity.

**Useful Tintora components:** `TextField`, `Textarea`, `Select`, `Combobox`, `DateInput`, `Stepper`, `Drawer`, `Modal`, `Toast`, `Menu`, `Tag`, `Table`, `SettingsRow`, `EmptyState`, `Skeleton`.

## 8. Weekly summary

1. The hourly schedule calls `/api/cron/hourly`.
2. For each user with the summary on, work out the most recent scheduled time in their timezone.
3. If that time was less than 24 hours ago and has no `sent` run, claim it by inserting or updating a `summary_runs` row.
4. Build the summary for the previous 7 days, send it, and mark the run as `sent`.

This handles missed runs, because a later hour catches up. It also handles repeated runs, because of the unique constraint. Pass the run ID to Resend as the idempotency key.

- Vercel's free plan can start a run up to 15 minutes late, so show the time in settings as "around 09:00".
- Only send when `VERCEL_ENV` is `production`, except for the test button.
- Resend can email your own account address without a verified domain. Sending to anyone else needs one.

**Email content:** new applications, step changes, calls and interviews, outcomes, and active positions with no activity this week. From version 2, also next week's due actions. In a quiet week, send a short version.

## 9. Access and security

- Compare the GitHub **numeric account ID** with `ALLOWED_GITHUB_ID`. Usernames can change.
- Reject other accounts at sign-in, before creating a user.
- Check it again in the Fastify auth hook on every request, so a stray session can't get in.
- When opening to more users, replace this check with an allowlist or open sign-up. Data is already separated by `userId`.
- Render job descriptions and notes as plain text, never as HTML.
- Only allow `http` and `https` in position links.

## 10. Tasks

One task is one pull request. Work from top to bottom, unless a task says otherwise.

- Every task includes its unit or API tests, even when not listed.
- Tasks that only add tables are tested through the first endpoint that uses them.
- Tick the task in the same pull request that completes it.
- If a task looks larger than 300 lines, split it into `2.6a` and `2.6b` before starting.

### MVP

#### Phase 0: Foundations

- [x] **0.1 Workspace.** pnpm workspaces, base TypeScript config, lint, formatting, `CLAUDE.md`, `docs/` folders, pull request template, `.gitignore` for `.env*` files, `.env.example`, and a Gitleaks pre-commit hook.
  *Done when:* lint and type checking run from the root, and committing a fake token is blocked.
- [x] **0.2 Shared package.** `packages/shared` with its build, Vitest and a `HealthResponse` schema.
  *Done when:* the schema is tested and can be imported from the built package.
- [ ] **0.3 API skeleton.** `build-server.ts`, `index.ts`, `GET /api/health`, `pnpm dev:api`. Add the Fastify decision record.
  *Done when:* an `inject` test checks the response against the shared schema.
- [ ] **0.4 Web skeleton.** Vite, TanStack Router, one page using a Tintora component, `/api` proxy, `pnpm dev:web`.
  *Done when:* the page renders locally and has a component test.
- [ ] **0.5 CI.** Type checking, lint, tests, coverage minimums, secret scan, `docs/changes/` check, ruleset on `main`. Turn on GitHub secret scanning and push protection.
  *Done when:* a pull request with a failing test can't be merged.
- [ ] **0.6 Deploy.** `vercel.json` with both services. Add the hosting decision record.
  *Done when:* the live site and `/api/health` work, and refreshing a nested URL works. If not, switch to the two-project fallback now.
- [ ] **0.7 Schedule.** `POST /api/cron/hourly` with the secret check, returning zeros.
  *Done when:* a wrong secret returns 401 and a scheduled run appears in the production logs. If not, switch to the GitHub Actions fallback now.
- [ ] **0.8 Database.** Drizzle, local Postgres in Docker, Neon branches, migration commands, database check in `/api/health`. Production migrations run during the production build. Add the Drizzle and Neon decision records.
  *Done when:* the live health check reports the database as connected.
- [ ] **0.9 API test setup.** Migrate a clean Postgres locally and in CI, with a reset between tests.
  *Done when:* the health test runs against real Postgres in CI.
- [ ] **0.10 Data fetching.** TanStack Query and a small typed API client that validates with shared schemas. Show the health status on the page.
  *Done when:* loading, success and error states are tested.
- [ ] **0.11 Smoke test setup.** Playwright locally and in CI, with one test that the app loads.
  *Done when:* it runs on every pull request.

#### Phase 1: Login

- [ ] **1.1 Better Auth.** Auth tables and the `/api/auth/*` handler in Fastify. Add the decision record.
  *Done when:* the session endpoint responds with no session.
- [ ] **1.2 GitHub sign-in.** OAuth apps for local and production, and the account ID check before a user is created.
  *Done when:* your account gets in, and another account is refused with no user row.
- [ ] **1.3 Protected routes.** Auth hook that repeats the ID check on every request, `GET /api/me`, and a helper that creates sessions in tests.
  *Done when:* no session returns 401, and a session for a disallowed account returns 403.
- [ ] **1.4 First login defaults.** `steps` and `user_settings` tables, filled on first login. `/api/me` returns settings.
  *Done when:* logging in twice doesn't duplicate the steps.
- [ ] **1.5 Login page.** GitHub button, plus an error message for refused accounts.
- [ ] **1.6 App shell.** Navigation, route guard, sign-out.
  *Done when:* a signed-out visitor is sent to `/login`, then returned to the page they wanted.
- [ ] **1.7 Sign-in smoke test.** Test-only session that can't be enabled in production.
  *Done when:* a test proves that the test login is unavailable in production mode.

#### Phase 2: Positions and duplicate check

*Data and API*

- [ ] **2.1 Position schemas.** Shared schemas and enums for create, edit and read.
  *Done when:* a position with neither company nor agency is rejected, and only `http` and `https` links pass.
- [ ] **2.2 Position tables.** `positions` and `position_steps`, with indexes and `pg_trgm`.
- [ ] **2.3 Activity table.** `activities`. It comes this early so every change is logged from the first position.
- [ ] **2.4 URL normaliser.** Pure function in `packages/shared`.
  *Done when:* two LinkedIn URLs for the same job match, and job IDs in query parameters are kept.
- [ ] **2.5 Name normalisers.** Company and title.
  *Done when:* "Acme B.V." and "acme" match.
- [ ] **2.6 Create.** `POST /api/positions`. Saves the position, its steps, its board rank, and the created and applied activities in one transaction.
- [ ] **2.7 Read one.** `GET /api/positions/:id` with steps and activities.
  *Done when:* another user's position returns 404.
- [ ] **2.8 Edit.** `PATCH /api/positions/:id`. Normalised fields stay in sync.
- [ ] **2.9 List.** `GET /api/positions` with search, filters and cursor paging.
- [ ] **2.10 Archive.** `POST /api/positions/:id/archive`. Archived positions leave the default list.
- [ ] **2.11 Position steps.** `GET /api/steps` and `PUT /api/positions/:id/steps`.
  *Done when:* repeated steps work, and removing the current step is refused.
- [ ] **2.12 Duplicate scoring. Felipe writes this.** Pure function that returns exact, likely, possible or no match, with the reason.
- [ ] **2.13 Duplicate endpoint.** `POST /api/positions/check-duplicates`. Postgres finds candidates and 2.12 scores them.
  *Done when:* matches by URL, similar title and end client all work, including closed and archived positions.

*Screens*

- [ ] **2.14 Create form, main fields.** Title, company, link, source, date applied.
- [ ] **2.15 Create form, other fields.** Recruiter, agency, end client, location, work mode, salary, job description.
- [ ] **2.16 Step picker.** Choose and order the steps, including repeats, or leave the process open.
- [ ] **2.17 Duplicate warning.** Checks while typing, with a delay, and shows matches with links.
  *Done when:* old responses can't replace newer ones, and saving is never blocked.
- [ ] **2.18 Positions table.** List with loading, empty and error states.
- [ ] **2.19 Search and filters.** Kept in the URL.
  *Done when:* a refresh keeps the filters.
- [ ] **2.20 Detail page.** All fields and the step progress.
- [ ] **2.21 Edit and archive.** Reuses the create form.
- [ ] **2.22 Create smoke test.** Add a position and find it in the table.

#### Phase 3: Board

- [ ] **3.1 Board endpoint.** `GET /api/board` with columns and active positions in order.
- [ ] **3.2 Board layout.** Columns and simple cards, no dragging yet.
- [ ] **3.3 Card.** Source, "Step 2 of 5" and days since last activity.
- [ ] **3.4 Move rules. Felipe writes this.** Pure function in `packages/shared`: is the move valid, and which position step does it land on?
  *Done when:* open and defined modes, repeated steps, skips and backward moves are tested.
- [ ] **3.5 Move endpoint.** `POST /api/positions/:id/move` between columns, using 3.4.
  *Done when:* a valid move adds one activity, and an invalid one returns 422 and changes nothing.
- [ ] **3.6 Ranking.** `beforeId` and `afterId` in the move endpoint.
  *Done when:* reordering within a column adds no activity.
- [ ] **3.7 Drag between columns.** dnd-kit. The board refreshes after the server responds.
- [ ] **3.8 Optimistic updates. Felipe writes this.** The card moves at once and goes back if the request fails.
  *Done when:* failure and two quick moves in a row are tested.
- [ ] **3.9 Drag within a column.** The order survives a refresh.
- [ ] **3.10 Invalid columns.** Dim them while dragging and refuse the drop.
- [ ] **3.11 Card menu.** "Move to" and "Next step".
- [ ] **3.12 Keyboard dragging.** Including screen reader announcements.
- [ ] **3.13 Close and reopen endpoints.** Outcome and optional reason, logged as activities.
- [ ] **3.14 Close and reopen screens.** Dialog from the card and detail page.
- [ ] **3.15 Move smoke test.** Move a card and refresh.

#### Phase 4: Activities

- [ ] **4.1 Add activity endpoint.** Manual types only, with an editable date.
- [ ] **4.2 Edit and delete endpoints.** Automatic activities are refused.
  *Done when:* `lastActivityAt` is correct after a delete.
- [ ] **4.3 Timeline.** On the detail page, newest first.
- [ ] **4.4 Activity form.** Add, edit and delete from the timeline.
- [ ] **4.5 Feed endpoint.** `GET /api/activities` by date range.
- [ ] **4.6 Activity page.** Grouped by day in the user's timezone.
- [ ] **4.7 Undo endpoint.** `POST /api/positions/:id/undo-move`.
  *Done when:* undo restores the step and rank and removes the activity, and returns 409 if the position has moved again.
- [ ] **4.8 Undo toast.** Shown after a move.

#### Phase 5: Weekly summary

- [ ] **5.1 Settings endpoint.** `PATCH /api/settings` with timezone validation.
- [ ] **5.2 Settings page.** Weekly summary and timezone.
- [ ] **5.3 Appearance.** Dark, light or system, stored in the browser.
- [ ] **5.4 Summary period.** Pure function: the latest scheduled time and the 7 days before it.
  *Done when:* both daylight saving changes are tested.
- [ ] **5.5 Summary content.** Collects the week's data and returns a typed object. Exposed as `GET /api/settings/summary/preview`.
- [ ] **5.6 Email template.** React Email, including the quiet-week version.
- [ ] **5.7 Send a test.** Resend client, `POST /api/settings/summary/test` and its button.
  *Done when:* the email arrives in your inbox.
- [ ] **5.8 Hourly job.** `summary_runs` table, claim, send and record the result.
  *Done when:* calling it twice returns `sent: 1` then `sent: 0`, a missed hour is caught up, and a failed send is retried.

### Version 2

Review the tasks of each phase before starting it. What you learn from using the app may change them.

#### Phase 6: Staying on top

- [ ] **6.1 Next action API.** `nextAction` and `nextActionDueOn`.
- [ ] **6.2 Next action screens.** Edit it on the detail page and show it on the card, with overdue marked.
- [ ] **6.3 Quiet rule.** Pure function plus the `quietAfterDays` setting.
- [ ] **6.4 Quiet flag.** On cards, with a table filter.
- [ ] **6.5 Reminder email.** Due actions and quiet positions, sent by the hourly job at most once a day.
- [ ] **6.6 Due actions in the weekly summary.**
- [ ] **6.7 Wishlist API.** `isWishlist`, with `appliedOn` optional for these positions.
- [ ] **6.8 Wishlist column.** Moving a card out sets `appliedOn` and logs "applied".
- [ ] **6.9 Command palette search.** Cmd+K finds positions. *Needs the Tintora component.*
- [ ] **6.10 Command palette actions.** New position, go to page, move a card.
- [ ] **6.11 New theme.** *Needs the Tintora theme.*

#### Phase 7: Richer records

- [ ] **7.1 Contacts API.**
- [ ] **7.2 Contacts page.**
- [ ] **7.3 Link contacts to positions.** API and detail page.
- [ ] **7.4 Document upload API.** 4 MB limit and file type check.
- [ ] **7.5 Document download API.** Only for the owner.
- [ ] **7.6 Documents page.** Upload, versions and preview.
- [ ] **7.7 Attach documents to a position.** Shows which CV was sent.
- [ ] **7.8 Custom steps API.** Create, rename, reorder and archive.
- [ ] **7.9 Custom steps settings.**
- [ ] **7.10 Templates API.**
- [ ] **7.11 Templates settings.**
- [ ] **7.12 Use a template.** In the step picker.

#### Phase 8: Insight

- [ ] **8.1 CSV export.** Endpoint and button. Escape values that spreadsheets could run as formulas.
- [ ] **8.2 PDF export.** Activity log for a date range.
- [ ] **8.3 Stats API, volume.** Applications per week and response rate by source. Define "response" in a decision record first.
- [ ] **8.4 Stats API, process.** Time per step and where processes end.
- [ ] **8.5 Chart base.** Axes, scales, tooltip and a text alternative.
- [ ] **8.6 Stats page and applications per week.**
- [ ] **8.7 Response rate by source.**
- [ ] **8.8 Time per step.**
- [ ] **8.9 Where processes end.**

### Version 3

#### Phase 9: Opening up

- [ ] **9.1 Google login.**
- [ ] **9.2 LinkedIn login.**
- [ ] **9.3 Apple login.**
- [ ] **9.4 Account linking.** Rules for one person using two providers.
- [ ] **9.5 Sign-up policy.** Replaces the single account ID check.
- [ ] **9.6 Data separation review.** Test every endpoint with a second user.
- [ ] **9.7 Rate limits.**
- [ ] **9.8 Account deletion.**
- [ ] **9.9 Privacy page.**
- [ ] **9.10 Verified email domain and unsubscribe link.**

#### Phase 10: Less typing

- [ ] **10.1 Tokens API.** Create, list and revoke. Store only the hash.
- [ ] **10.2 Tokens settings.**
- [ ] **10.3 Extension skeleton.** Connects with a token.
- [ ] **10.4 Read the page.** Title, company, link and description from the open tab, when the user clicks.
- [ ] **10.5 Save from the extension.** Includes the duplicate warning.
- [ ] **10.6 Autofill API.** Structured result from a pasted description, with a usage limit.
- [ ] **10.7 Autofill review.** Nothing is saved until the user confirms.
- [ ] **10.8 Connect a calendar.**
- [ ] **10.9 Create interview events.**
- [ ] **10.10 Keep events in sync.** Handles changed and deleted events.

## 11. Costs to watch

| Item | Free until |
|---|---|
| Vercel Hobby | Personal, non-commercial use only |
| Neon | 1 GB storage and 100 compute hours a month per project |
| Resend | 100 emails a day |
| AI autofill | Paid per use from the start |
| Apple login | Needs a paid Apple Developer membership |

The hourly job wakes the database 24 times a day. That fits the free compute allowance, but don't run it more often without checking usage.

## 12. Rules for Claude Code

Copy this whole section into `CLAUDE.md`.

### Project rules

- Work on one task from section 10 of `plan.md` at a time. Take the first unticked one unless Felipe names another. Stop when it is done, and never start the next one unasked.
- Use a Tintora component when one exists. Check its Storybook before building UI: https://felipevlourenco.github.io/tintora/
- If a generic component is missing from Tintora, stop and ask instead of building it here.
- No Tailwind and no hardcoded colours. Use CSS Modules with `--tintora-*` variables.
- Define request and response types once, as Zod schemas in `packages/shared`.
- Filter every query on user data by `userId`.
- Save a change and its activity in the same transaction.
- Generate migrations with Drizzle. Never edit one that has been applied.
- Check the current docs for Better Auth, Vercel Services and Vercel Schedules before configuring them.

### Before writing code

1. Read the task and the plan sections it depends on. If it won't fit in one small pull request, propose a split and stop.
2. Present the goal, the proposed approach, at least one real alternative with its trade-offs, and the files that will change.
3. Ask Felipe which option he would choose and why, before giving a recommendation.
4. Wait for his approval. Write no code until then.
5. If the approach has to change during the work, stop and explain before continuing.

For trivial changes such as a typo or copy fix, one sentence and a yes is enough.

### Branches and pull requests

- One concern per branch and pull request, small enough to review in about 15 minutes.
- Keep it under 300 changed lines, not counting tests, lockfiles, generated files and `docs/`.
- Name the branch after the task, for example `2.4-url-normaliser`.
- Tick the task in `plan.md` in the same pull request.
- Never commit to `main`. Never merge a pull request. Felipe reviews and merges.
- Use the report below as the pull request description.

### Secrets check before every commit

1. Review the full staged diff with `git diff --staged`. Look for API keys, tokens, passwords, OAuth secrets, database URLs, private keys, session cookies and real personal data.
2. Run `gitleaks git --pre-commit --staged --redact --verbose`. The pre-commit hook runs it too.
3. Commit only if both are clean, and record the result in the report under "Tests".

- Check every file type, including tests, fixtures, snapshots, logs, screenshots, `docs/` and commit messages.
- Never commit a `.env` file. Only `.env.example` is allowed, with names and obviously fake values.
- Never put a secret in a variable starting with `VITE_`. Vite includes those in the public browser code.
- Never print a secret in the terminal, a report or a pull request.
- Stage files by name. Don't use `git add .` or `git add -A`.
- Never use `--no-verify`. Never add a Gitleaks exception without Felipe's approval.
- If Gitleaks isn't installed, stop and say so. Don't commit without it.

If a secret is found:

- **Not committed yet:** remove it, move it to an environment variable and check again.
- **Already committed or pushed:** stop and tell Felipe which secret and where, without showing its value. He must revoke and replace it. Deleting it in a new commit isn't enough, because it stays in the Git history.

### Parts Felipe writes himself

- Duplicate scoring (2.12)
- Move rules (3.4)
- Optimistic updates on the board (3.8)

For these, don't write the implementation, even as an example. Instead:

1. Agree on the inputs, outputs and edge cases together.
2. Set up the types and an empty function.
3. Give hints when asked, starting with the smallest useful one.
4. Review the finished code as a strict senior reviewer: correctness, edge cases, complexity, naming.

Only write the solution if Felipe explicitly asks for it.

### After every change

End each task with this report and save it as `docs/changes/<task>-short-name.md` in the same pull request. A task is not finished without it.

```md
## What changed
- `path/to/file.ts`: what is different now

## Why
For each change:
- The problem it solves
- How it works, including any concept or library feature it relies on
- The alternatives considered, and why this one was chosen
- The trade-offs or limits

## Tests
- Unit tests added or changed, and what each one proves
- The commands run and their results, including the secrets check

## How to test it manually
1. Terminal 1: `pnpm dev:api`
2. Terminal 2: `pnpm dev:web`
3. Open http://localhost:5173 and sign in
4. Go to the board page
5. The exact action to take
6. Expected: what should happen
7. Also try: one invalid or edge case, and its expected result

## Interview questions
3 to 5 questions an interviewer could ask about this change. No answers here.
```

- Explain **every** change, including config, dependencies, types and small refactors. The owner uses this project to prepare for technical interviews and must be able to defend each decision.
- Be specific. "Improves performance" is not a reason. Say what was slow and why this fixes it.
- Don't include unrelated changes. If something else needs fixing, mention it and leave it.
- Manual steps must work from a fresh start. Include any setup, migration or test data they need.

### Interview practice

- Mix the questions: why this choice, how it works underneath, what breaks at scale, what you would do differently.
- After the report, ask the questions one at a time and wait for each answer.
- Challenge weak or vague answers with a follow-up. Don't just agree.
- Then add a short "Review notes" section to the report: what was solid, what to study, and a strong version of any weak answer.
- Felipe can say "skip" to do this later. List skipped reports at the start of the next session.

### Decision records

For any choice that is hard to reverse or likely to come up in an interview, such as a library, data model or auth approach, add `docs/decisions/NNN-title.md` with:

- Context
- Options considered
- Decision and reasons
- Consequences, including the downsides
- When to reconsider it

Don't rewrite old decisions. Add a new one that replaces it.

### Testing rules

**Unit tests**

- Every component, hook, utility and function has unit tests, in a `*.test.ts(x)` file next to it.
- Config files, types and plain re-exports don't need tests.
- Test behaviour through public exports and what the user sees, not implementation details. Cover a private helper through the function that uses it.
- Cover the normal case, edge cases and errors.
- For a bug fix, first write a test that fails because of the bug.

**API tests**

- Every endpoint has API tests that send a request and check the status and response body.
- Run them with Fastify `inject` against a real Postgres with all migrations applied. **Never mock the database.** Otherwise the tests only prove what the mock returns.
- There are no separate database tests. Check saved data through the API: after a write, read it back with a `GET`.
- Cover success, invalid input, no session, and another user's data (which returns 404).
- Always cover these:
  - The duplicate check finds an existing position by URL, by similar title and by end client.
  - A valid move changes the position and adds exactly one activity.
  - A rejected move returns 422, and a `GET` shows that nothing changed.
  - Calling the hourly job twice returns `sent: 1`, then `sent: 0`.
- Replace only external services, such as Resend and GitHub.

**Smoke tests**

- Playwright is only for smoke tests of the main paths: the app loads, sign-in works, a position can be created, a card can be moved. Detailed cases belong in unit or API tests.
- Smoke tests use a test-only session that can't be enabled in production. They never sign in to GitHub.

**Always**

- Run type checking, lint, unit tests and API tests before reporting. Never skip, delete or weaken a test to make it pass.

### Automatic checks

These are enforced by CI, not only by this file. A pull request can't be merged unless all of them pass:

- Type checking and lint
- Unit and API tests
- Coverage of at least 90% in `packages/shared` and 80% in `apps/*`
- Smoke tests
- Gitleaks scan of all commits in the pull request
- A new file in `docs/changes/`, unless the pull request has the `trivial` label

Set this up with a GitHub ruleset on `main`: require a pull request and passing checks. Leave required approvals at 0, because GitHub doesn't let you approve your own pull request. On the free plan, rulesets need a **public** repository. If it is public, never commit real application data, including in test fixtures and screenshots.

Coverage is a minimum, not a goal. Don't add tests without useful assertions to reach it.
