# T03 · Database schema

**Why:** every later task stores or reads something. Defining the tables once keeps them all in step.

## What it does

`packages/db` defines Techly's tables in TypeScript. Migrations are generated from those definitions, and `migrate()` brings any database up to date.

- **Shared** tables hold what's the same for every reader: sources, articles, stories, summaries, costs and job history.
- **Personal** tables hold what belongs to one reader: followed sources, interests, rules, taps, briefs and settings. Each has a user id.
- The design kept "your level for a source" and the final verdict in shared tables. They're personal, so they live in `source_follows` and `brief_items`.
- Taps (`events`) can be added but never changed or deleted. Undoing one adds a new event.
- An article remembers every source that carried it (`article_sources`). The design had room for only one.
- The database refuses rows that contradict each other, such as a brief that shows another reader's item.

## Not included

- Creating the real `techly` database and connecting to it: T04, the first task that needs it.
- The length of an embedding, and an index for it: T13, which chooses the model.
- Merging two stories: T13. Taps and briefs point at stories, so a story in use can't be deleted.
- Deleting a reader and their taps: needed before a public version. The rule that protects taps blocks it today.
- Running migrations from two programs at once: only one program may do it.
- Keyword search: T14. Job queue tables: T09, where pg-boss creates its own.

## Done when

All in `packages/db/test/`.

| Must be true                                     | Proven by                                                       |
| ------------------------------------------------ | --------------------------------------------------------------- |
| Migrations run on an empty database              | `migrations.test.ts`: an empty database gets every table        |
| Running them again changes nothing               | `migrations.test.ts`: running again changes nothing             |
| Migrations match the table definitions           | `migrations.test.ts`: the migrations build exactly the tables in the schema |
| Every core table exists                          | `schema.test.ts`: every table is listed as personal or shared   |
| Each personal table has a user id                | `schema.test.ts`: every personal table needs a real user        |
| Events are only ever added                       | `rules.test.ts`: an event can't be changed or deleted           |

## Risks

- **Security:** none. Tests use a throwaway Postgres in a temporary folder that nothing outside the laptop can reach, never the real one.
- **Cost:** none.
- **Data:** new tables only. No real data yet.
- **New packages:** drizzle-orm (table definitions), pg (connects to Postgres), and for development drizzle-kit (writes migrations) and @types/pg.
