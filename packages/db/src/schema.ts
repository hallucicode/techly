// Every Techly table. After a change here, run `pnpm --filter @techly/db generate`.
// Personal tables start with userId. Shared ones never mention a reader.
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  check,
  customType,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  time,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

const id = () => uuid().primaryKey().default(sql`uuidv7()`);
const at = () => timestamp({ withTimezone: true });
const createdAt = () => at().notNull().defaultNow();
const usd = () => numeric({ precision: 12, scale: 6, mode: "number" });
/** Postgres counts NaN as bigger than any number, so only an upper limit keeps it out. */
const notNaN = (column: AnyPgColumn) => sql`${column} between 0 and 1000`;
const userId = () =>
  uuid()
    .notNull()
    .references(() => users.id);

/** An embedding. Its length is left open until T13 chooses the model. */
const vector = customType<{ data: number[]; driverData: string }>({
  dataType: () => "vector",
  toDriver: (value) => JSON.stringify(value),
  fromDriver: (value) => JSON.parse(value),
});

export const attentionLevel = pgEnum("attention_level", ["everything", "highlights", "breaking"]);
export const sourceKind = pgEnum("source_kind", ["rss", "hacker_news", "arxiv"]);
export const verdict = pgEnum("verdict", ["read", "gist", "skip"]);
export const interestKind = pgEnum("interest_kind", ["category", "topic"]);
export const eventKind = pgEnum("event_kind", [
  "like",
  "enough",
  "save",
  "less_like_this",
  "open",
  "read_time",
  "skip",
  "needed_more",
  "not_worth_it",
  "missed_this",
  "wrong_fact",
  "undo",
]);
export const dislikeReason = pgEnum("dislike_reason", [
  "topic",
  "already_knew",
  "low_quality",
  "summary_was_enough",
  "too_long",
]);
export const runStatus = pgEnum("run_status", ["running", "done", "failed"]);

export const users = pgTable("users", {
  id: id(),
  createdAt: createdAt(),
});

// ---- Shared: the news ----

export const sources = pgTable("sources", {
  id: id(),
  url: text().notNull().unique(),
  kind: sourceKind().notNull(),
  name: text().notNull(),
  usualLevel: attentionLevel().notNull().default("highlights"),
  etag: text(),
  lastModified: text(),
  checkedAt: at(),
  createdAt: createdAt(),
});

export const articles = pgTable(
  "articles",
  {
    id: id(),
    /** The article's one true address, without tracking codes. */
    url: text().notNull().unique(),
    title: text().notNull(),
    publishedAt: at().notNull(),
    text: text(),
    paywalled: boolean().notNull().default(false),
    minhash: integer().array(),
    embedding: vector(),
    embeddingModel: text(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.publishedAt)],
);

/** Every source that carried an article. Feeds drop old entries, so this can't be rebuilt later. */
export const articleSources = pgTable(
  "article_sources",
  {
    articleId: uuid()
      .notNull()
      .references(() => articles.id),
    sourceId: uuid()
      .notNull()
      .references(() => sources.id),
    seenAt: at().notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.articleId, t.sourceId] }), index().on(t.sourceId)],
);

export const stories = pgTable(
  "stories",
  {
    id: id(),
    title: text().notNull(),
    /** What made it score as it did, such as the number of sources. */
    signals: jsonb().$type<Record<string, number>>().notNull().default({}),
    importance: smallint(),
    firstSeenAt: at().notNull(),
    lastArticleAt: at().notNull(),
  },
  (t) => [
    index().on(t.lastArticleAt),
    check("stories_importance", sql`${t.importance} between 0 and 100`),
  ],
);

export const storyArticles = pgTable(
  "story_articles",
  {
    storyId: uuid()
      .notNull()
      .references(() => stories.id, { onDelete: "cascade" }),
    articleId: uuid()
      .notNull()
      .unique()
      .references(() => articles.id),
  },
  (t) => [primaryKey({ columns: [t.storyId, t.articleId] })],
);

/** A sentence in a summary, with the exact words in the article that support it. */
export type Bullet = { text: string; quote: string; articleId: string };

export const summaries = pgTable(
  "summaries",
  {
    id: id(),
    storyId: uuid()
      .notNull()
      .references(() => stories.id, { onDelete: "cascade" }),
    articleId: uuid()
      .notNull()
      .references(() => articles.id),
    bullets: jsonb().$type<Bullet[]>().notNull(),
    /** Judged on content alone. The reader's own verdict is in brief_items. */
    verdict: verdict().notNull(),
    readWorth: smallint().notNull(),
    reason: text().notNull(),
    /** Did every sentence pass the source check? Empty until it's been checked. */
    checkPassed: boolean(),
    promptVersion: text().notNull(),
    model: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    // Also serves lookups by story, and lets a brief item prove its summary is about its story.
    unique().on(t.storyId, t.id),
    check("summaries_read_worth", sql`${t.readWorth} between 0 and 100`),
  ],
);

// ---- Personal: one reader's choices, taps and briefs ----

export const sourceFollows = pgTable(
  "source_follows",
  {
    userId: userId(),
    sourceId: uuid()
      .notNull()
      .references(() => sources.id),
    level: attentionLevel().notNull().default("highlights"),
    muted: boolean().notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.sourceId] })],
);

export const interests = pgTable(
  "interests",
  {
    id: id(),
    userId: userId(),
    kind: interestKind().notNull(),
    /** A category's name, or the reader's own words. */
    text: text().notNull(),
    muted: boolean().notNull().default(false),
    embedding: vector(),
    embeddingModel: text(),
    createdAt: createdAt(),
  },
  (t) => [unique().on(t.userId, t.kind, t.text)],
);

export const rules = pgTable(
  "rules",
  {
    id: id(),
    userId: userId(),
    /** What the reader typed, and the filter it became. */
    text: text().notNull(),
    filter: jsonb().$type<Record<string, unknown>>().notNull(),
    active: boolean().notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.userId)],
);

/** Every tap. Rows are only ever added: a trigger in the migrations refuses anything else. */
export const events = pgTable(
  "events",
  {
    id: id(),
    userId: userId(),
    kind: eventKind().notNull(),
    storyId: uuid().references(() => stories.id),
    articleId: uuid().references(() => articles.id),
    reason: dislikeReason(),
    /** Only for read_time. */
    seconds: integer(),
    /** Only for undo: the event it cancels, which must be the same reader's. */
    undoes: uuid().unique(),
    createdAt: createdAt(),
  },
  (t) => [
    index().on(t.userId, t.createdAt),
    unique().on(t.id, t.userId),
    foreignKey({ columns: [t.undoes, t.userId], foreignColumns: [t.id, t.userId] }),
    // A wrong row could never be corrected, so it's refused.
    check(
      "events_undo",
      sql`(${t.kind} = 'undo') = (${t.undoes} is not null) and ${t.undoes} is distinct from ${t.id}`,
    ),
    check(
      "events_target",
      sql`${t.kind} in ('undo', 'missed_this') or num_nonnulls(${t.storyId}, ${t.articleId}) > 0`,
    ),
    check(
      "events_seconds",
      sql`(${t.kind} = 'read_time') = (${t.seconds} is not null) and coalesce(${t.seconds}, 0) >= 0`,
    ),
    check("events_reason", sql`${t.reason} is null or ${t.kind} = 'less_like_this'`),
  ],
);

export const briefs = pgTable(
  "briefs",
  {
    id: id(),
    userId: userId(),
    day: date().notNull(),
    minutes: smallint().notNull(),
    /** The job run that built it. */
    jobRunId: uuid().references(() => jobRuns.id),
    deliveredAt: at(),
    createdAt: createdAt(),
  },
  (t) => [unique().on(t.userId, t.day), unique().on(t.id, t.userId)],
);

export const briefItems = pgTable(
  "brief_items",
  {
    userId: userId(),
    briefId: uuid().notNull(),
    storyId: uuid()
      .notNull()
      .references(() => stories.id),
    summaryId: uuid(),
    position: smallint().notNull(),
    score: smallint().notNull(),
    /** How long it takes to read. */
    seconds: integer().notNull(),
    mustKnow: boolean().notNull().default(false),
    verdict: verdict().notNull(),
    /** The "Why this?" line. */
    why: text().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.briefId, t.storyId] }),
    unique().on(t.briefId, t.position),
    // The item belongs to the brief's own reader, and its summary is about its own story.
    foreignKey({
      columns: [t.briefId, t.userId],
      foreignColumns: [briefs.id, briefs.userId],
    }).onDelete("cascade"),
    foreignKey({
      columns: [t.storyId, t.summaryId],
      foreignColumns: [summaries.storyId, summaries.id],
    }),
    check("brief_items_score", sql`${t.score} between 0 and 100`),
    check("brief_items_seconds", sql`${t.seconds} > 0`),
  ],
);

export const settings = pgTable(
  "settings",
  {
    userId: userId().primaryKey(),
    briefTime: time().notNull().default("10:00"),
    /** 1 is Monday, 7 is Sunday. */
    days: smallint().array().notNull().default([1, 2, 3, 4, 5, 6, 7]),
    minutes: smallint().notNull().default(15),
    alertsPerDay: smallint().notNull().default(2),
    monthlyCapUsd: numeric({ precision: 6, scale: 2, mode: "number" }).notNull().default(10),
  },
  (t) => [
    check("settings_days", sql`${t.days} <@ '{1,2,3,4,5,6,7}'::smallint[]`),
    check("settings_minutes", sql`${t.minutes} > 0`),
    check("settings_alerts", sql`${t.alertsPerDay} between 0 and 2`),
    check("settings_cap", notNaN(t.monthlyCapUsd)),
  ],
);

// ---- Shared: how Techly itself is doing. No article text or keys in these. ----

export const jobRuns = pgTable(
  "job_runs",
  {
    id: id(),
    job: text().notNull(),
    /** The run that started this one, so a brief's whole history can be followed. */
    parentId: uuid().references((): AnyPgColumn => jobRuns.id),
    status: runStatus().notNull().default("running"),
    startedAt: at().notNull().defaultNow(),
    endedAt: at(),
    items: integer().notNull().default(0),
    error: text(),
  },
  (t) => [index().on(t.job, t.startedAt), index().on(t.parentId)],
);

export const llmCalls = pgTable(
  "llm_calls",
  {
    id: id(),
    jobRunId: uuid().references(() => jobRuns.id),
    purpose: text().notNull(),
    model: text().notNull(),
    promptVersion: text().notNull(),
    inputTokens: integer().notNull(),
    cachedTokens: integer().notNull().default(0),
    outputTokens: integer().notNull(),
    costUsd: usd().notNull(),
    batch: boolean().notNull().default(false),
    error: text(),
    createdAt: createdAt(),
  },
  (t) => [
    index().on(t.createdAt),
    index().on(t.jobRunId),
    check("llm_calls_cost", notNaN(t.costUsd)),
  ],
);

export const evalRuns = pgTable(
  "eval_runs",
  {
    id: id(),
    /** What was scored, such as "grouping", and on which code and prompt. */
    name: text().notNull(),
    commit: text().notNull(),
    promptVersion: text(),
    model: text(),
    score: numeric({ precision: 6, scale: 4, mode: "number" }).notNull(),
    passMark: numeric({ precision: 6, scale: 4, mode: "number" }).notNull(),
    passed: boolean().notNull(),
    costUsd: usd().notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [check("eval_runs_cost", notNaN(t.costUsd))],
);

export const heartbeats = pgTable("heartbeats", {
  part: text().primaryKey(),
  seenAt: at().notNull(),
});

export const problems = pgTable(
  "problems",
  {
    id: id(),
    code: text().notNull(),
    /** What it's about, such as a source's id. */
    subject: text(),
    startedAt: at().notNull().defaultNow(),
    fixedAt: at(),
    tried: text().array().notNull().default([]),
  },
  (t) => [
    // The same problem is open once, however often it's noticed.
    unique().on(t.code, t.subject, t.fixedAt).nullsNotDistinct(),
  ],
);
