// Rules the database itself enforces, whichever part of Techly writes to it.
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, expect, test } from "vitest";
import { connect, type Db, migrate, schema } from "../src/index.ts";
import { startPostgres, type TestPostgres } from "./postgres.ts";

let postgres: TestPostgres;
let db: Db;
let userId: string;
beforeAll(async () => {
  postgres = await startPostgres();
  db = connect(await postgres.empty());
  await migrate(db);
  userId = only(await db.insert(schema.users).values({}).returning()).id;
});
afterAll(() => postgres?.stop());

function only<T>(rows: T[]): T {
  const [row] = rows;
  if (rows.length !== 1 || row === undefined) throw new Error(`expected 1 row, got ${rows.length}`);
  return row;
}

/** The database's own message, which Drizzle keeps as the cause. */
async function refusal(query: PromiseLike<unknown>): Promise<string> {
  try {
    await query;
  } catch (error) {
    return error instanceof Error && error.cause instanceof Error
      ? error.cause.message
      : `${error}`;
  }
  return "it was allowed";
}

const newArticle = (url: string) => ({ url, title: "A title", publishedAt: new Date() });

test("an event can't be changed or deleted", async () => {
  const event = only(await db.insert(schema.events).values({ userId, kind: "like" }).returning());
  const onlyAdded = /events can only be added/;
  expect(await refusal(db.update(schema.events).set({ kind: "skip" }))).toMatch(onlyAdded);
  expect(await refusal(db.delete(schema.events))).toMatch(onlyAdded);
  expect(await refusal(db.execute(sql`truncate events`))).toMatch(onlyAdded);
  expect(await refusal(db.delete(schema.users))).toMatch(/foreign key/);
  expect(await db.select().from(schema.events)).toEqual([event]);
});

test("an undo names the event it undoes", async () => {
  const save = only(await db.insert(schema.events).values({ userId, kind: "save" }).returning());
  const undo = { userId, kind: "undo" } as const;
  expect(await refusal(db.insert(schema.events).values(undo))).toMatch(/events_undo/);
  await db.insert(schema.events).values({ ...undo, undoes: save.id });
  const twice = db.insert(schema.events).values({ ...undo, undoes: save.id });
  expect(await refusal(twice)).toMatch(/unique/);
});

test("the same article can't be stored twice", async () => {
  const article = newArticle("https://example.com/a");
  await db.insert(schema.articles).values(article);
  expect(await refusal(db.insert(schema.articles).values(article))).toMatch(/unique/);
});

test("an article is in one story at most", async () => {
  const article = only(
    await db.insert(schema.articles).values(newArticle("https://example.com/b")).returning(),
  );
  const story = { title: "A story", firstSeenAt: new Date(), lastArticleAt: new Date() };
  const [one, two] = await db.insert(schema.stories).values([story, story]).returning();
  if (!one || !two) throw new Error("expected 2 stories");
  await db.insert(schema.storyArticles).values({ storyId: one.id, articleId: article.id });
  const second = { storyId: two.id, articleId: article.id };
  expect(await refusal(db.insert(schema.storyArticles).values(second))).toMatch(/unique/);
});

test("there's one brief per reader per day", async () => {
  const brief = { userId, day: "2026-12-26", minutes: 15 };
  await db.insert(schema.briefs).values(brief);
  expect(await refusal(db.insert(schema.briefs).values(brief))).toMatch(/unique/);
});

test("new settings start with the owner's choices", async () => {
  const settings = only(await db.insert(schema.settings).values({ userId }).returning());
  expect(settings).toMatchObject({
    briefTime: "10:00:00",
    minutes: 15,
    monthlyCapUsd: 10,
    alertsPerDay: 2,
  });
});

test("a score outside 0 to 100 is refused", async () => {
  const article = only(
    await db.insert(schema.articles).values(newArticle("https://example.com/c")).returning(),
  );
  const story = { title: "S", firstSeenAt: new Date(), lastArticleAt: new Date() };
  const { id: storyId } = only(await db.insert(schema.stories).values(story).returning());
  const summary = {
    storyId,
    articleId: article.id,
    bullets: [],
    verdict: "read" as const,
    readWorth: 101,
    reason: "R",
    promptVersion: "v1",
    model: "m",
  };
  expect(await refusal(db.insert(schema.summaries).values(summary))).toMatch(/read_worth/);
  await db.insert(schema.summaries).values({ ...summary, readWorth: 100 });
});

test("articles can be found by meaning", async () => {
  const near = { ...newArticle("https://example.com/near"), embedding: [1, 0.1, 0] };
  const far = { ...newArticle("https://example.com/far"), embedding: [0, 0, 1] };
  await db.insert(schema.articles).values([far, near]);
  const found = await db
    .select({ url: schema.articles.url, embedding: schema.articles.embedding })
    .from(schema.articles)
    .where(sql`${schema.articles.embedding} is not null`)
    .orderBy(sql`${schema.articles.embedding} <=> ${"[1,0,0]"}::vector`);
  expect(found.map((a) => a.url)).toEqual([near.url, far.url]);
  expect(found[0]?.embedding).toEqual([1, 0.1, 0]);
});

test("a problem is open once, and can come back after it's fixed", async () => {
  const problem = { code: "source_dead", subject: "example" };
  await db.insert(schema.problems).values(problem);
  expect(await refusal(db.insert(schema.problems).values(problem))).toMatch(/unique/);
  await db.update(schema.problems).set({ fixedAt: new Date() });
  await db.insert(schema.problems).values(problem);
});
