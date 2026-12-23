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
