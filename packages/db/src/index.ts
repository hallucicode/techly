import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate as applyMigrations } from "drizzle-orm/node-postgres/migrator";
import type pg from "pg";
import * as schema from "./schema.ts";

export type { Bullet } from "./schema.ts";
export { schema };

export const migrationsFolder = fileURLToPath(new URL("../migrations", import.meta.url));

export const connect = (pool: pg.Pool) => drizzle(pool, { schema, casing: "snake_case" });
export type Db = ReturnType<typeof connect>;

/** Brings the database up to date. Each migration runs once, so this is safe to repeat. */
export const migrate = (db: Db) => applyMigrations(db, { migrationsFolder });
