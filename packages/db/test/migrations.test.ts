import { cp, mkdtemp, readdir, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import { getTableName, is } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, expect, test } from "vitest";
import { root, run } from "../../tools/src/run.ts";
import { connect, migrate, migrationsFolder, schema } from "../src/index.ts";
import { startPostgres, type TestPostgres } from "./postgres.ts";

let postgres: TestPostgres;
beforeAll(async () => {
  postgres = await startPostgres();
}, 30_000);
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

/** The order of columns and statements doesn't matter. The order of a type's values does. */
const inAnyOrder = (sql: string) =>
  sql
    .split(/;\n/)
    .map((statement) => {
      if (statement.includes("CREATE TYPE")) return statement.trim();
      const lines = statement.split("\n").map((line) => line.replace(/,$/, ""));
      return lines.sort().join("\n").trim();
    })
    .sort();

test("the migrations build exactly the tables in the schema", async () => {
  const migrated = await postgres.empty();
  await migrate(connect(migrated));
  await migrated.query("drop schema drizzle cascade");

  // The same tables, straight from schema.ts, plus the migrations written by hand.
  const direct = await postgres.empty();
  const byHand = (name: string) => readFile(join(migrationsFolder, `${name}.sql`), "utf8");
  const tables = await generateMigration(
    generateDrizzleJson({}),
    generateDrizzleJson(schema, undefined, undefined, "snake_case"),
  );
  await direct.query(await byHand("0000_vector_extension"));
  for (const statement of tables) await direct.query(statement);
  await direct.query(await byHand("0002_events_only_added"));

  const [actual, wanted] = [await postgres.structure(migrated), await postgres.structure(direct)];
  expect(inAnyOrder(actual)).toEqual(inAnyOrder(wanted));
});

test("no table change is waiting for a migration", async () => {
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
