import { getTableColumns, getTableName, is } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { expect, test } from "vitest";
import { schema } from "../src/index.ts";

// Every table goes in one list. A new one fails the first test until someone decides
// whether it holds one reader's data.
const personal = [
  "briefs",
  "brief_items",
  "events",
  "interests",
  "rules",
  "settings",
  "source_follows",
];
const shared = [
  "article_sources",
  "articles",
  "eval_runs",
  "heartbeats",
  "job_runs",
  "llm_calls",
  "problems",
  "sources",
  "stories",
  "story_articles",
  "summaries",
  "users",
];

const tables = new Map<string, PgTable>(
  Object.values(schema).flatMap((t) => (is(t, PgTable) ? [[getTableName(t), t] as const] : [])),
);

test("every table is listed as personal or shared", () => {
  expect([...tables.keys()].sort()).toEqual([...personal, ...shared].sort());
});

test.each(personal)("every personal table needs a real user: %s", (name) => {
  const table = tables.get(name);
  if (!table) throw new Error(`no table called ${name}`);
  const { userId } = getTableColumns(table);
  if (!userId) throw new Error(`${name} has no userId`);
  expect(userId.notNull).toBe(true);
  const targets = getTableConfig(table).foreignKeys.map((key) => key.reference());
  const toUser = targets.find((r) => r.columns.some((c) => c === userId));
  expect(toUser && getTableName(toUser.foreignTable)).toBe("users");
});

test.each(shared.filter((name) => name !== "users"))("no reader's data in %s", (name) => {
  const table = tables.get(name);
  if (!table) throw new Error(`no table called ${name}`);
  expect(Object.keys(getTableColumns(table))).not.toContain("userId");
  const targets = getTableConfig(table).foreignKeys.map((key) => key.reference().foreignTable);
  expect(targets.map(getTableName)).not.toContain("users");
});
