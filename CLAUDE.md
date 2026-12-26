# Techly

A personal news brief for tech, AI and world news. It runs on one Mac laptop, for one person.

- `TASKS.md`: what to build, in order, and the rules every task follows
- `SECURITY.md`: threats, protections and set-up
- `specs/`: one short spec per task, from `specs/TEMPLATE.md`

This repo is public. Keys, personal data, article text and labels never go in it.

## Working on a task

1. Start a branch from `main`, named after the task, such as `t03-database-schema`.
2. Copy `specs/TEMPLATE.md` and fill it in.
3. Write the failing test, then the code.
4. Run `pnpm verify-fast`. The task isn't done until it passes.
5. In the same pull request, tick the task and update the count in `TASKS.md`.
6. Get it reviewed, then open the pull request.

Never make a check pass by weakening it: don't delete or skip a test, loosen a rule or lower a pass mark. If a check is wrong, say so in the pull request.

## Review

Before a pull request is opened, a separate Claude reads it. This applies to every pull request. The review always runs in a subagent, never in the main conversation: whoever wrote the change can't be its reviewer.

1. Commit, then start the `reviewer` subagent. Give it the branch and the spec, and nothing about how you built it. Don't write out the first line of its report for it.
2. Check each finding yourself. Fix the real ones, with a test where one was missing.
3. After a fix, commit and have a reviewer subagent read the new changes.
4. Run `pnpm pr:reviewed "what it found and what you did"`. It records the review of that exact commit.
5. Run `pnpm pr:open --title "…" --body "…"`. In the text, say what the review found and anything you chose not to fix, and why.
6. When the owner says to merge, run `pnpm pr:merge <number>`.

A review can be recorded only after a reviewer subagent's report starts by naming that commit, and the other two commands refuse a commit with no recorded review. Use only these. A hook catches the usual ways of writing `gh pr create` and `gh pr merge`, but `gh api` or an app button would skip the check. Never record a review that didn't happen.

## Commands

| Command                          | What it does                                                                  |
| -------------------------------- | ----------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile` | Installs exactly what the lockfile lists and turns on the git hooks           |
| `pnpm verify-fast`               | Types, lint and format, unit tests and the leak check. Offline, takes seconds |
| `pnpm test`                      | Unit tests only                                                               |
| `pnpm test:checks`               | Proves the checks catch planted mistakes. Run it after changing a check       |
| `pnpm pr:reviewed "result"`      | Records that the current commit was reviewed                                  |
| `pnpm pr:open`, `pnpm pr:merge`  | Opens or merges a reviewed pull request                                       |
| `pnpm fix`                       | Fixes formatting and simple lint problems                                     |

After every edit, a hook checks the file's format and lint, all types, and the related tests. If it reports a problem, fix that before going on.

## Code

- TypeScript only. Node 24 runs `.ts` files directly, so there's no build step: import with the `.ts` ending, and no `enum` or `namespace`.
- Apps go in `apps/`, shared code in `packages/`. A package is created by the first task that needs it.
- Unit tests go in the package's `test/` folder and never use the internet.

## Packages

- Add them to this project with `pnpm add --save-exact`, never globally.
- Prefer no new package, then a small one. Say in the pull request what it's for.
- Versions must be at least 7 days old, and install scripts are blocked. Don't turn either off. Allowing a script needs the owner's yes.
