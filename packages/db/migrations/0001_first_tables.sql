CREATE TYPE "public"."attention_level" AS ENUM('everything', 'highlights', 'breaking');--> statement-breakpoint
CREATE TYPE "public"."dislike_reason" AS ENUM('topic', 'already_knew', 'low_quality', 'summary_was_enough', 'too_long');--> statement-breakpoint
CREATE TYPE "public"."event_kind" AS ENUM('like', 'enough', 'save', 'less_like_this', 'open', 'read_time', 'skip', 'needed_more', 'not_worth_it', 'missed_this', 'wrong_fact', 'undo');--> statement-breakpoint
CREATE TYPE "public"."interest_kind" AS ENUM('category', 'topic');--> statement-breakpoint
CREATE TYPE "public"."run_status" AS ENUM('running', 'done', 'failed');--> statement-breakpoint
CREATE TYPE "public"."source_kind" AS ENUM('rss', 'hacker_news', 'arxiv');--> statement-breakpoint
CREATE TYPE "public"."verdict" AS ENUM('read', 'gist', 'skip');--> statement-breakpoint
CREATE TABLE "article_sources" (
	"article_id" uuid NOT NULL,
	"source_id" uuid NOT NULL,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "article_sources_article_id_source_id_pk" PRIMARY KEY("article_id","source_id")
);
--> statement-breakpoint
CREATE TABLE "articles" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"url" text NOT NULL,
	"title" text NOT NULL,
	"published_at" timestamp with time zone NOT NULL,
	"text" text,
	"paywalled" boolean DEFAULT false NOT NULL,
	"minhash" integer[],
	"embedding" vector,
	"embedding_model" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "articles_url_unique" UNIQUE("url")
);
--> statement-breakpoint
CREATE TABLE "brief_items" (
	"user_id" uuid NOT NULL,
	"brief_id" uuid NOT NULL,
	"story_id" uuid NOT NULL,
	"summary_id" uuid,
	"position" smallint NOT NULL,
	"score" smallint NOT NULL,
	"seconds" integer NOT NULL,
	"must_know" boolean DEFAULT false NOT NULL,
	"verdict" "verdict" NOT NULL,
	"why" text NOT NULL,
	CONSTRAINT "brief_items_brief_id_story_id_pk" PRIMARY KEY("brief_id","story_id"),
	CONSTRAINT "brief_items_briefId_position_unique" UNIQUE("brief_id","position"),
	CONSTRAINT "brief_items_score" CHECK ("brief_items"."score" between 0 and 100),
	CONSTRAINT "brief_items_seconds" CHECK ("brief_items"."seconds" > 0)
);
--> statement-breakpoint
CREATE TABLE "briefs" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"day" date NOT NULL,
	"minutes" smallint NOT NULL,
	"job_run_id" uuid,
	"delivered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "briefs_userId_day_unique" UNIQUE("user_id","day"),
	CONSTRAINT "briefs_id_userId_unique" UNIQUE("id","user_id")
);
--> statement-breakpoint
CREATE TABLE "eval_runs" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"name" text NOT NULL,
	"commit" text NOT NULL,
	"prompt_version" text,
	"model" text,
	"score" numeric(6, 4) NOT NULL,
	"pass_mark" numeric(6, 4) NOT NULL,
	"passed" boolean NOT NULL,
	"cost_usd" numeric(12, 6) DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "eval_runs_cost" CHECK ("eval_runs"."cost_usd" between 0 and 1000)
);
--> statement-breakpoint
CREATE TABLE "events" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" "event_kind" NOT NULL,
	"story_id" uuid,
	"article_id" uuid,
	"reason" "dislike_reason",
	"seconds" integer,
	"undoes" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "events_undoes_unique" UNIQUE("undoes"),
	CONSTRAINT "events_id_userId_unique" UNIQUE("id","user_id"),
	CONSTRAINT "events_undo" CHECK (("events"."kind" = 'undo') = ("events"."undoes" is not null) and "events"."undoes" is distinct from "events"."id"),
	CONSTRAINT "events_target" CHECK ("events"."kind" in ('undo', 'missed_this') or num_nonnulls("events"."story_id", "events"."article_id") > 0),
	CONSTRAINT "events_seconds" CHECK (("events"."kind" = 'read_time') = ("events"."seconds" is not null) and coalesce("events"."seconds", 0) >= 0),
	CONSTRAINT "events_reason" CHECK ("events"."reason" is null or "events"."kind" = 'less_like_this')
);
--> statement-breakpoint
CREATE TABLE "heartbeats" (
	"part" text PRIMARY KEY NOT NULL,
	"seen_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "interests" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" "interest_kind" NOT NULL,
	"text" text NOT NULL,
	"muted" boolean DEFAULT false NOT NULL,
	"embedding" vector,
	"embedding_model" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "interests_userId_kind_text_unique" UNIQUE("user_id","kind","text")
);
--> statement-breakpoint
CREATE TABLE "job_runs" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"job" text NOT NULL,
	"parent_id" uuid,
	"status" "run_status" DEFAULT 'running' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"items" integer DEFAULT 0 NOT NULL,
	"error" text
);
--> statement-breakpoint
CREATE TABLE "llm_calls" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"job_run_id" uuid,
	"purpose" text NOT NULL,
	"model" text NOT NULL,
	"prompt_version" text NOT NULL,
	"input_tokens" integer NOT NULL,
	"cached_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer NOT NULL,
	"cost_usd" numeric(12, 6) NOT NULL,
	"batch" boolean DEFAULT false NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "llm_calls_cost" CHECK ("llm_calls"."cost_usd" between 0 and 1000)
);
--> statement-breakpoint
CREATE TABLE "problems" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"code" text NOT NULL,
	"subject" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"fixed_at" timestamp with time zone,
	"tried" text[] DEFAULT '{}' NOT NULL,
	CONSTRAINT "problems_code_subject_fixedAt_unique" UNIQUE NULLS NOT DISTINCT("code","subject","fixed_at")
);
--> statement-breakpoint
CREATE TABLE "rules" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"text" text NOT NULL,
	"filter" jsonb NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"brief_time" time DEFAULT '10:00' NOT NULL,
	"days" smallint[] DEFAULT '{1,2,3,4,5,6,7}' NOT NULL,
	"minutes" smallint DEFAULT 15 NOT NULL,
	"alerts_per_day" smallint DEFAULT 2 NOT NULL,
	"monthly_cap_usd" numeric(6, 2) DEFAULT 10 NOT NULL,
	CONSTRAINT "settings_days" CHECK ("settings"."days" <@ '{1,2,3,4,5,6,7}'::smallint[]),
	CONSTRAINT "settings_minutes" CHECK ("settings"."minutes" > 0),
	CONSTRAINT "settings_alerts" CHECK ("settings"."alerts_per_day" between 0 and 2),
	CONSTRAINT "settings_cap" CHECK ("settings"."monthly_cap_usd" between 0 and 1000)
);
--> statement-breakpoint
CREATE TABLE "source_follows" (
	"user_id" uuid NOT NULL,
	"source_id" uuid NOT NULL,
	"level" "attention_level" DEFAULT 'highlights' NOT NULL,
	"muted" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "source_follows_user_id_source_id_pk" PRIMARY KEY("user_id","source_id")
);
--> statement-breakpoint
CREATE TABLE "sources" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"url" text NOT NULL,
	"kind" "source_kind" NOT NULL,
	"name" text NOT NULL,
	"usual_level" "attention_level" DEFAULT 'highlights' NOT NULL,
	"etag" text,
	"last_modified" text,
	"checked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sources_url_unique" UNIQUE("url")
);
--> statement-breakpoint
CREATE TABLE "stories" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"title" text NOT NULL,
	"signals" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"importance" smallint,
	"first_seen_at" timestamp with time zone NOT NULL,
	"last_article_at" timestamp with time zone NOT NULL,
	CONSTRAINT "stories_importance" CHECK ("stories"."importance" between 0 and 100)
);
--> statement-breakpoint
CREATE TABLE "story_articles" (
	"story_id" uuid NOT NULL,
	"article_id" uuid NOT NULL,
	CONSTRAINT "story_articles_story_id_article_id_pk" PRIMARY KEY("story_id","article_id"),
	CONSTRAINT "story_articles_articleId_unique" UNIQUE("article_id")
);
--> statement-breakpoint
CREATE TABLE "summaries" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"story_id" uuid NOT NULL,
	"article_id" uuid NOT NULL,
	"bullets" jsonb NOT NULL,
	"verdict" "verdict" NOT NULL,
	"read_worth" smallint NOT NULL,
	"reason" text NOT NULL,
	"check_passed" boolean,
	"prompt_version" text NOT NULL,
	"model" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "summaries_storyId_id_unique" UNIQUE("story_id","id"),
	CONSTRAINT "summaries_read_worth" CHECK ("summaries"."read_worth" between 0 and 100)
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "article_sources" ADD CONSTRAINT "article_sources_article_id_articles_id_fk" FOREIGN KEY ("article_id") REFERENCES "public"."articles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "article_sources" ADD CONSTRAINT "article_sources_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brief_items" ADD CONSTRAINT "brief_items_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brief_items" ADD CONSTRAINT "brief_items_story_id_stories_id_fk" FOREIGN KEY ("story_id") REFERENCES "public"."stories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brief_items" ADD CONSTRAINT "brief_items_brief_id_user_id_briefs_id_user_id_fk" FOREIGN KEY ("brief_id","user_id") REFERENCES "public"."briefs"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brief_items" ADD CONSTRAINT "brief_items_story_id_summary_id_summaries_story_id_id_fk" FOREIGN KEY ("story_id","summary_id") REFERENCES "public"."summaries"("story_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "briefs" ADD CONSTRAINT "briefs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "briefs" ADD CONSTRAINT "briefs_job_run_id_job_runs_id_fk" FOREIGN KEY ("job_run_id") REFERENCES "public"."job_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_story_id_stories_id_fk" FOREIGN KEY ("story_id") REFERENCES "public"."stories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_article_id_articles_id_fk" FOREIGN KEY ("article_id") REFERENCES "public"."articles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_undoes_user_id_events_id_user_id_fk" FOREIGN KEY ("undoes","user_id") REFERENCES "public"."events"("id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interests" ADD CONSTRAINT "interests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_runs" ADD CONSTRAINT "job_runs_parent_id_job_runs_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."job_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "llm_calls" ADD CONSTRAINT "llm_calls_job_run_id_job_runs_id_fk" FOREIGN KEY ("job_run_id") REFERENCES "public"."job_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rules" ADD CONSTRAINT "rules_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settings" ADD CONSTRAINT "settings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_follows" ADD CONSTRAINT "source_follows_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_follows" ADD CONSTRAINT "source_follows_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_articles" ADD CONSTRAINT "story_articles_story_id_stories_id_fk" FOREIGN KEY ("story_id") REFERENCES "public"."stories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_articles" ADD CONSTRAINT "story_articles_article_id_articles_id_fk" FOREIGN KEY ("article_id") REFERENCES "public"."articles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "summaries" ADD CONSTRAINT "summaries_story_id_stories_id_fk" FOREIGN KEY ("story_id") REFERENCES "public"."stories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "summaries" ADD CONSTRAINT "summaries_article_id_articles_id_fk" FOREIGN KEY ("article_id") REFERENCES "public"."articles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "article_sources_source_id_index" ON "article_sources" USING btree ("source_id");--> statement-breakpoint
CREATE INDEX "articles_published_at_index" ON "articles" USING btree ("published_at");--> statement-breakpoint
CREATE INDEX "events_user_id_created_at_index" ON "events" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "job_runs_job_started_at_index" ON "job_runs" USING btree ("job","started_at");--> statement-breakpoint
CREATE INDEX "job_runs_parent_id_index" ON "job_runs" USING btree ("parent_id");--> statement-breakpoint
CREATE INDEX "llm_calls_created_at_index" ON "llm_calls" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "llm_calls_job_run_id_index" ON "llm_calls" USING btree ("job_run_id");--> statement-breakpoint
CREATE INDEX "rules_user_id_index" ON "rules" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "stories_last_article_at_index" ON "stories" USING btree ("last_article_at");