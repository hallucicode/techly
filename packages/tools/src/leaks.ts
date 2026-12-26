import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type Result, root, run } from "./run.ts";

// These look at file contents. The commit hook checks the author's email address.
const author = {
  GIT_AUTHOR_NAME: "check",
  GIT_AUTHOR_EMAIL: "check@users.noreply.github.com",
  GIT_COMMITTER_NAME: "check",
  GIT_COMMITTER_EMAIL: "check@users.noreply.github.com",
};

/** Looks at everything GitHub doesn't have yet: files as they are now, what's staged, and commits. */
export async function checkLeaks(repo = root): Promise<Result> {
  const check = (mode: string, env = {}) =>
    run("scripts/check-leaks.sh", [mode], { cwd: repo, env: { ...author, ...env } });
  const results = await Promise.all([
    withEverythingStaged(repo, (index) => check("staged", { GIT_INDEX_FILE: index })),
    check("staged"),
    check("unpushed"),
  ]);
  const failed = results.filter((r) => !r.ok);
  const shown = failed.length > 0 ? failed : results;
  const lines = new Set(shown.flatMap((r) => r.output.split("\n")));
  return { ok: failed.length === 0, output: [...lines].join("\n") };
}

/** Uses a copy of git's index, so what you have staged doesn't change. */
async function withEverythingStaged(repo: string, check: (index: string) => Promise<Result>) {
  const dir = await mkdtemp(join(tmpdir(), "techly-leaks-"));
  try {
    const index = join(dir, "index");
    const current = await run("git", ["rev-parse", "--git-path", "index"], { cwd: repo });
    if (!current.ok) return current;
    await copyFile(resolve(repo, current.output), index);
    const env = { GIT_INDEX_FILE: index };
    const added = await run("git", ["add", "--all"], { cwd: repo, env });
    return added.ok ? await check(index) : added;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
