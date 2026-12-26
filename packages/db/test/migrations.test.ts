import { cp, mkdtemp, readdir, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { getTableName, is } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, expect, test } from "vitest";
import { root, run } from "../../tools/src/run.ts";
import { connect, migrate, migrationsFolder, schema } from "../src/index.ts";
import { startPostgres, type TestPostgres } from "./postgres.ts";

let postgres: TestPostgres;
beforeAll(async () => {
  postgres = await startPostgres();
});
afterAll(() => postgres?.stop());

test("an empty database gets every table", async () => {
  const pool = await postgres.empty();
  await migrate(connect(pool));
  const { rows } = await pool.query<{ name: string }>(
    "select table_name as name from information_schema.tables where table_schema = 'public'",
  );
  const defined = Object.values(schema).flatMap((t) => (is(t, PgTable) ? [getTableName(t)] : []));
  expect(defined.length).toBeGreaterThan(0);
  expect(rows.map((r) => r.name).sort()).toEqual(defined.sort());
});

test("running again changes nothing", async () => {
  const pool = await postgres.empty();
  const applied = () => pool.query("select * from drizzle.__drizzle_migrations order by id");
  await migrate(connect(pool));
  const before = { structure: await postgres.structure(pool), applied: (await applied()).rows };
  await migrate(connect(pool));
  const after = { structure: await postgres.structure(pool), applied: (await applied()).rows };
  expect(before.structure).toContain("CREATE TABLE public.articles");
  expect(after).toEqual(before);
});

test("the migrations match the schema", async () => {
  // Generating from the current tables must find nothing left to write.
  const copy = await mkdtemp(join(tmpdir(), "techly-migrations-"));
  try {
    await cp(migrationsFolder, copy, { recursive: true });
    const before = await readdir(copy);
    const cwd = join(root, "packages/db");
    const args = ["generate", "--dialect=postgresql", "--casing=snake_case"];
    // drizzle-kit only understands paths relative to where it runs.
    args.push("--schema=src/schema.ts", `--out=${relative(cwd, await realpath(copy))}`);
    const result = await run("node_modules/.bin/drizzle-kit", args, { cwd });
    expect(result.output).toContain("No schema changes");
    expect(await readdir(copy)).toEqual(before);
  } finally {
    await rm(copy, { recursive: true, force: true });
  }
});
