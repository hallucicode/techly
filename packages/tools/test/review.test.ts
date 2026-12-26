import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, expect, test } from "vitest";
import { problemWith, pullRequestCommands, record } from "../src/review.ts";
import { root, run } from "../src/run.ts";

const folder = mkdtempSync(join(tmpdir(), "techly-review-"));
let repo: string;
const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();
const commit = (text: string) => {
  writeFileSync(join(repo, "a.txt"), text);
  git("add", "a.txt");
  git("commit", "-qm", text);
  return git("rev-parse", "HEAD");
};

beforeEach(() => {
  repo = mkdtempSync(join(folder, "repo-"));
  git("init", "-q");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@users.noreply.github.com");
  commit("first");
});
afterAll(() => rmSync(folder, { recursive: true, force: true }));

const create = "gh pr create --title x";

test.each([
  ["gh pr create --title x", "create"],
  ["gh pr new", "create"],
  ["gh pr merge 4 --merge", "merge"],
  ["cd /x && /opt/homebrew/bin/gh pr merge", "merge"],
  ["PATH=/usr/bin:$PATH gh pr create", "create"],
  ["if true; then gh pr merge 4; fi", "merge"],
  ["git push\ngh pr create", "create"],
  ["url=$(gh pr create)", "create"],
  ["gh -R a/b pr merge 4", "merge"],
])("%s is checked", (command, action) => {
  expect(pullRequestCommands(command).map((c) => c.action)).toEqual([action]);
});

test.each(["gh pr view 4", "git commit -m 'explain gh pr create'", "pnpm test", "gh pr list"])(
  "%s is left alone",
  async (command) => {
    expect(pullRequestCommands(command)).toEqual([]);
    expect(await problemWith(command, repo)).toBeUndefined();
  },
);

test("a pull request can't be opened before a review", async () => {
  expect(await problemWith(create, repo)).toMatch(/hasn't been reviewed/);
  await record("nothing serious", repo);
  expect(await problemWith(create, repo)).toBeUndefined();
});

test("a change after the review needs another one", async () => {
  await record("nothing serious", repo);
  commit("second");
  expect(await problemWith(create, repo)).toMatch(/hasn't been reviewed/);
});

test("the branch being opened is the one that counts", async () => {
  git("branch", "other");
  await record("nothing serious", repo);
  commit("second");
  expect(await problemWith(`${create} --head other`, repo)).toBeUndefined();
  expect(await problemWith(`${create} --head=missing`, repo)).toMatch(/can't tell/);
});

test("merging checks the version on GitHub, not the one here", async () => {
  const reviewed = git("rev-parse", "HEAD");
  await record("nothing serious", repo);
  const asked: (string | undefined)[] = [];
  const onGitHub = (sha: string | undefined) => async (pullRequest: string | undefined) => {
    asked.push(pullRequest);
    return sha;
  };
  expect(await problemWith("gh pr merge 4 --merge", repo, onGitHub(reviewed))).toBeUndefined();
  const newer = "a".repeat(40);
  expect(await problemWith("gh pr merge --merge", repo, onGitHub(newer))).toMatch(/reviewed/);
  expect(await problemWith("gh pr merge 4", repo, onGitHub(undefined))).toMatch(/can't tell/);
  expect(asked).toEqual(["4", undefined, "4"]);
});

test("commands that only read commits are fine", async () => {
  await record("nothing serious", repo);
  expect(await problemWith(`git merge-base a b; ${create}`, repo)).toBeUndefined();
});

test("a commit in the same command is refused, because nobody reviewed it", async () => {
  await record("nothing serious", repo);
  expect(await problemWith(`git commit -qam more && ${create}`, repo)).toMatch(/separate command/);
});

test("a review needs a result and a committed change", async () => {
  await expect(record("  ", repo)).rejects.toThrow(/what the review found/);
  writeFileSync(join(repo, "a.txt"), "not committed");
  await expect(record("nothing serious", repo)).rejects.toThrow(/commit/);
});

test("the hook blocks with exit code 2 and says why", async () => {
  const hook = (command: string) => {
    const input = JSON.stringify({ tool_input: { command }, cwd: repo });
    const script = 'printf %s "$INPUT" | node "$HOOK"; echo "exit $?"';
    const env = { INPUT: input, HOOK: join(root, "packages/tools/src/review.ts") };
    return run("sh", ["-c", script], { env });
  };
  expect((await hook(create)).output).toMatch(/hasn't been reviewed[\s\S]*exit 2$/);
  expect((await hook("pnpm test")).output).toBe("exit 0");
});
