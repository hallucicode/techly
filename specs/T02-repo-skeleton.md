# T02 · Repo skeleton

**Why:** Claude will build most of Techly alone. It needs checks that catch its mistakes in seconds, before there's an app to break.

## What it does

- One pnpm workspace for all apps and shared packages, with strict TypeScript, lint and unit tests.
- `pnpm verify-fast` runs every offline check at the same time and shows all failures in one report.
- After each edit, Claude sees format, lint, type and test problems in that file.
- Packages install only from the lockfile, after a 7-day wait, and can't run their own install scripts.

## Not included

- Running these checks on GitHub, and stopping Claude from finishing while they fail: T08.
- Apps and shared packages. The first task that needs one creates it.

## Done when

| Must be true                                     | Proven by                                                                      |
| ------------------------------------------------ | ------------------------------------------------------------------------------ |
| `pnpm verify-fast` passes on a fresh clone       | `packages/tools/setup-test/fresh-clone.test.ts`: a fresh clone passes          |
| It fails on a planted type error                 | same file: a type error fails                                                  |
| The leak check runs in it                        | same file: a leaked key fails, and isn't printed                               |
| Packages can't run install scripts unless listed | `packages/tools/test/packages.test.ts`: an unlisted install script doesn't run |
| New releases wait 7 days                         | same file: a version released yesterday is refused                             |
| Actions are pinned to exact versions             | same file: every GitHub action is pinned                                       |

## Risks

- **Security:** covers "A harmful package or action". Dependabot alerts are a GitHub setting, already on.
- **Cost:** none.
- **Data:** none.
- **New packages:** typescript, @types/node, vitest, vite (vitest needs it) and @biomejs/biome. 42 packages with everything they bring, about 150 MB on disk. All are for development only.
