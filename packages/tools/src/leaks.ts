import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type Result, root, run } from "./run.ts";

/**
 * Runs the leak check on everything that isn't committed yet, staged or not.
 * It works on a copy of git's index, so what you have staged doesn't change.
 */
export async function checkLeaks(repo = root): Promise<Result> {
  const dir = await mkdtemp(join(tmpdir(), "techly-leaks-"));
  try {
    const index = join(dir, "index");
    const current = await run("git", ["rev-parse", "--git-path", "index"], { cwd: repo });
    if (!current.ok) return current;
    await copyFile(resolve(repo, current.output), index);

    // This looks at file contents. The commit hook checks the author's email address.
    const env = {
      GIT_INDEX_FILE: index,
      GIT_AUTHOR_NAME: "check",
      GIT_AUTHOR_EMAIL: "check@users.noreply.github.com",
      GIT_COMMITTER_NAME: "check",
      GIT_COMMITTER_EMAIL: "check@users.noreply.github.com",
    };
    const added = await run("git", ["add", "--all"], { cwd: repo, env });
    if (!added.ok) return added;
    return await run("scripts/check-leaks.sh", ["staged"], { cwd: repo, env });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
