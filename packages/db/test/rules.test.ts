// Rules the database itself enforces, whichever part of Techly writes to it.
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, expect, test } from "vitest";
import { connect, type Db, migrate, schema } from "../src/index.ts";
import { startPostgres, type TestPostgres } from "./postgres.ts";

let postgres: TestPostgres;
let db: Db;
let userId: string;
let storyId: string;
beforeAll(async () => {
  postgres = await startPostgres();
  db = connect(await postgres.empty());
  await migrate(db);
  userId = await newUser();
  storyId = await newStory();
}, 30_000);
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

const newUser = async () => only(await db.insert(schema.users).values({}).returning()).id;
const newStory = async () => {
  const story = { title: "A story", firstSeenAt: new Date(), lastArticleAt: new Date() };
  return only(await db.insert(schema.stories).values(story).returning()).id;
};
const newArticle = (url: string) => ({ url, title: "A title", publishedAt: new Date() });

test("an event can't be changed or deleted", async () => {
  const event = only(
    await db.insert(schema.events).values({ userId, storyId, kind: "like" }).returning(),
  );
  const onlyAdded = /events can only be added/;
  expect(await refusal(db.update(schema.events).set({ kind: "skip" }))).toMatch(onlyAdded);
  expect(await refusal(db.delete(schema.events))).toMatch(onlyAdded);
  expect(await refusal(db.execute(sql`truncate events`))).toMatch(onlyAdded);
  const user = db.delete(schema.users).where(eq(schema.users.id, userId));
  expect(await refusal(user)).toMatch(/foreign key/);
  expect(await db.select().from(schema.events)).toEqual([event]);
});

test("an undo names the event it undoes", async () => {
  const save = only(
    await db.insert(schema.events).values({ userId, storyId, kind: "save" }).returning(),
  );
  const undo = { userId, kind: "undo" } as const;
  expect(await refusal(db.insert(schema.events).values(undo))).toMatch(/events_undo/);
  await db.insert(schema.events).values({ ...undo, undoes: save.id });
  const twice = db.insert(schema.events).values({ ...undo, undoes: save.id });
  expect(await refusal(twice)).toMatch(/unique/);
});

test("a reader can't undo someone else's tap, or an undo itself", async () => {
  const like = only(
    await db.insert(schema.events).values({ userId, storyId, kind: "like" }).returning(),
  );
  const other = { userId: await newUser(), kind: "undo", undoes: like.id } as const;
  expect(await refusal(db.insert(schema.events).values(other))).toMatch(/foreign key/);
  const id = "00000000-0000-7000-8000-000000000001";
  const itself = db.insert(schema.events).values({ id, userId, kind: "undo", undoes: id });
  expect(await refusal(itself)).toMatch(/events_undo/);
  await db.insert(schema.events).values({ userId, kind: "undo", undoes: like.id });
});

test("an event that makes no sense is refused, because it could never be corrected", async () => {
  const add = (event: Omit<typeof schema.events.$inferInsert, "userId">) =>
    refusal(db.insert(schema.events).values({ userId, ...event }));
  expect(await add({ kind: "like" })).toMatch(/events_target/);
  expect(await add({ kind: "missed_this" })).toMatch(/events_target/);
  expect(await add({ kind: "read_time", storyId })).toMatch(/events_seconds/);
  expect(await add({ kind: "read_time", storyId, seconds: -1 })).toMatch(/events_seconds/);
  expect(await add({ kind: "like", storyId, seconds: 5 })).toMatch(/events_seconds/);
  expect(await add({ kind: "like", storyId, reason: "topic" })).toMatch(/events_reason/);
  const allowed = "it was allowed";
  expect(await add({ kind: "read_time", storyId, seconds: 5 })).toBe(allowed);
  expect(await add({ kind: "less_like_this", storyId, reason: "topic" })).toBe(allowed);
});

test("an article remembers every source that carried it", async () => {
  const article = only(
    await db.insert(schema.articles).values(newArticle("https://example.com/shared")).returning(),
  );
  const feeds = await db
    .insert(schema.sources)
    .values([
      { url: "https://example.com/feed", kind: "rss", name: "A blog" },
      { url: "https://example.org/feed", kind: "hacker_news", name: "Hacker News" },
    ])
    .returning();
  const seen = feeds.map((feed) => ({ articleId: article.id, sourceId: feed.id }));
  await db.insert(schema.articleSources).values(seen);
  expect(await refusal(db.insert(schema.articleSources).values(seen))).toMatch(/unique/);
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
  await db.insert(schema.storyArticles).values({ storyId, articleId: article.id });
  const second = { storyId: await newStory(), articleId: article.id };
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

test("a cost that isn't a number is refused, so the spending cap always works", async () => {
  const call = { purpose: "p", model: "m", promptVersion: "v1", inputTokens: 1, outputTokens: 1 };
  const add = (costUsd: number) => refusal(db.insert(schema.llmCalls).values({ ...call, costUsd }));
  expect(await add(Number.NaN)).toMatch(/llm_calls_cost/);
  expect(await add(-1)).toMatch(/llm_calls_cost/);
  expect(await add(0.000123)).toBe("it was allowed");
  const cap = db.update(schema.settings).set({ monthlyCapUsd: Number.NaN });
  expect(await refusal(cap)).toMatch(/settings_cap/);
});

const summaryOf = async (story: string, readWorth = 50) => {
  const url = `https://example.com/${crypto.randomUUID()}`;
  const article = only(await db.insert(schema.articles).values(newArticle(url)).returning());
  return {
    storyId: story,
    articleId: article.id,
    bullets: [],
    verdict: "read" as const,
    readWorth,
    reason: "R",
    promptVersion: "v1",
    model: "m",
  };
};

test("a score outside 0 to 100 is refused", async () => {
  const add = async (score: number) =>
    refusal(db.insert(schema.summaries).values(await summaryOf(storyId, score)));
  expect(await add(101)).toMatch(/read_worth/);
  expect(await add(100)).toBe("it was allowed");
});

test("a brief's stories agree with the brief and the summary", async () => {
  const brief = only(
    await db.insert(schema.briefs).values({ userId, day: "2026-12-27", minutes: 15 }).returning(),
  );
  const values = await summaryOf(await newStory());
  const elsewhere = only(await db.insert(schema.summaries).values(values).returning());
  const item = {
    userId,
    briefId: brief.id,
    storyId,
    position: 1,
    score: 50,
    seconds: 30,
    verdict: "gist" as const,
    why: "W",
  };
  const add = (change: Partial<typeof schema.briefItems.$inferInsert>) =>
    refusal(db.insert(schema.briefItems).values({ ...item, ...change }));
  expect(await add({ userId: await newUser() })).toMatch(/foreign key/);
  expect(await add({ summaryId: elsewhere.id })).toMatch(/foreign key/);
  expect(await add({ seconds: 0 })).toMatch(/brief_items_seconds/);
  expect(await add({})).toBe("it was allowed");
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
