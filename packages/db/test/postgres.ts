// A throwaway Postgres for tests: its own server in a temporary folder, deleted afterwards.
// It has no network address, so it needs no password, and it never touches the real database.
import { type ChildProcess, spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { run } from "../../tools/src/run.ts";

// macOS Postgres refuses to start without a locale.
const env = { LC_ALL: "C" };
const user = "techly_test";

export type TestPostgres = {
  /** Creates an empty database and connects to it. */
  empty: () => Promise<pg.Pool>;
  /** Everything about the database's structure, as SQL. */
  structure: (pool: pg.Pool) => Promise<string>;
  stop: () => Promise<void>;
};

export async function startPostgres(): Promise<TestPostgres> {
  const dir = await mkdtemp(join(tmpdir(), "techly-pg-"));
  const data = join(dir, "data");
  const pools: pg.Pool[] = [];
  let server: ChildProcess | undefined;

  const must = async (command: string, args: string[]) => {
    const result = await run(command, args, { env });
    if (!result.ok) throw new Error(`${command} failed:\n${result.output}`);
    return result.output;
  };
  // If the tests are interrupted, the server and its folder go with them.
  const kill = () => {
    server?.kill("SIGQUIT");
    rmSync(dir, { recursive: true, force: true });
  };
  const interrupted = () => process.exit(1);

  async function stop() {
    await Promise.all(pools.map((pool) => pool.end()));
    if (server && server.exitCode === null && server.signalCode === null) {
      const closed = new Promise((resolve) => server?.once("close", resolve));
      server.kill("SIGINT");
      await closed;
    }
    process.off("exit", kill);
    process.off("SIGTERM", interrupted);
    await rm(dir, { recursive: true, force: true });
  }

  try {
    await must("initdb", ["-D", data, "-U", user, "-A", "trust", "-E", "UTF8", "--no-sync"]);
    const settings = ["listen_addresses=", `unix_socket_directories=${dir}`, "fsync=off"];
    server = spawn("postgres", ["-D", data, ...settings.flatMap((s) => ["-c", s])], {
      env: { ...process.env, ...env },
      stdio: "ignore",
    });
    process.on("exit", kill);
    process.on("SIGTERM", interrupted);
    server.on("error", () => {});
    await waitUntilReady(dir);
  } catch (error) {
    await stop();
    throw error;
  }

  const connect = (database: string) => {
    const pool = new pg.Pool({ host: dir, user, database });
    // pool.end() returns before its connections have closed, so stopping the server can reach one.
    pool.on("error", () => {});
    pools.push(pool);
    return pool;
  };
  const admin = connect("postgres");
  let count = 0;

  return {
    stop,
    async empty() {
      const name = `test_${++count}`;
      await admin.query(`create database ${name}`);
      return connect(name);
    },
    async structure(pool) {
      const args = ["-h", dir, "-U", user, "--schema-only", pool.options.database ?? ""];
      const dump = await must("pg_dump", args);
      // pg_dump puts a random key on these lines.
      return dump.replace(/^\\(un)?restrict .*$/gm, "");
    },
  };
}

async function waitUntilReady(host: string) {
  for (let tries = 0; tries < 200; tries++) {
    if ((await run("pg_isready", ["-h", host], { env })).ok) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("the test Postgres didn't start within 10 seconds");
}
