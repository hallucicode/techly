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

Never make a check pass by weakening it: don't delete or skip a test, loosen a rule or lower a pass mark. If a check is wrong, say so in the pull request.

## Commands

| Command                          | What it does                                                                  |
| -------------------------------- | ----------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile` | Installs exactly what the lockfile lists and turns on the git hooks           |
| `pnpm verify-fast`               | Types, lint and format, unit tests and the leak check. Offline, takes seconds |
| `pnpm test`                      | Unit tests only                                                               |
| `pnpm test:checks`               | Proves the checks catch planted mistakes. Run it after changing a check       |
| `pnpm fix`                       | Fixes formatting and simple lint problems                                     |

After every edit, a hook checks the file's format and lint, all types, and the related tests. If it reports a problem, fix that before going on.

## Code

- TypeScript only. Node 24 runs `.ts` files directly, so there's no build step: import with the `.ts` ending, and no `enum` or `namespace`.
- Apps go in `apps/`, shared code in `packages/`. A package is created by the first task that needs it.
- Unit tests go in the package's `test/` folder and never use the internet.

## Database

- Tables are defined in `packages/db/src/schema.ts`. After changing them, run `pnpm --filter @techly/db generate --name what_changed`, then `pnpm fix`, and commit the new migration. Never edit a migration that's already on `main`.
- A table with one reader's data has a `userId`. Shared tables never do.
- Tests start their own throwaway Postgres (`packages/db/test/postgres.ts`). They never use the real one.

## Packages

- Add them to this project with `pnpm add --save-exact`, never globally.
- Prefer no new package, then a small one. Say in the pull request what it's for.
- Versions must be at least 7 days old, and install scripts are blocked. Don't turn either off. Allowing a script needs the owner's yes.
