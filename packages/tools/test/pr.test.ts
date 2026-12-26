import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, expect, test, vi } from "vitest";
import { merge, open, reviewed as record, subagentFinished } from "../src/pr.ts";

const folder = mkdtempSync(join(tmpdir(), "techly-pr-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));
afterEach(() => vi.unstubAllEnvs());

let repo: string;
let calls: string;
const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: repo, encoding: "utf8", stdio: "pipe" }).trim();
const commit = (text: string) => {
  writeFileSync(join(repo, "a.txt"), text);
  git("add", "a.txt");
  git("commit", "-qm", text);
  return git("rev-parse", "HEAD");
};
const asked = () => (existsSync(calls) ? readFileSync(calls, "utf8").trim().split("\n") : []);
/** GitHub, as far as these tests go: it notes each call, and knows one pull request's commit. */
const github = (headRefOid: string, baseRefOid = "b".repeat(40)) => {
  vi.stubEnv("HEAD_OID", headRefOid);
  vi.stubEnv("BASE_OID", baseRefOid);
};

const finish = (message: string, change = {}) =>
  subagentFinished(
    JSON.stringify({
      agent_type: "reviewer",
      agent_id: "a1",
      last_assistant_message: message,
      ...change,
    }),
    repo,
  );
/** A subagent reads the current commit, then the review is recorded. */
const reviewed = async (found: string[], cwd: string) => {
  await finish(`Reviewed commit ${git("rev-parse", "HEAD")}\nNothing serious.`);
  return record(found, cwd);
};

beforeEach(() => {
  const dir = mkdtempSync(join(folder, "case-"));
  repo = join(dir, "repo");
  calls = join(dir, "calls");
  mkdirSync(join(dir, "bin"));
  const fake = `#!/bin/sh
echo "$*" >> "${calls}"
case "$*" in *headRefOid*) echo "$HEAD_OID" ;; *baseRefOid*) echo "$BASE_OID" ;; *) echo done ;; esac
`;
  writeFileSync(join(dir, "bin/gh"), fake, { mode: 0o755 });
  vi.stubEnv("PATH", `${join(dir, "bin")}:${process.env["PATH"]}`);
  execFileSync("git", ["init", "-q", "--bare", join(dir, "remote")]);
  execFileSync("git", ["init", "-q", repo]);
  git("symbolic-ref", "HEAD", "refs/heads/task");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@users.noreply.github.com");
  git("remote", "add", "origin", join(dir, "remote"));
  commit("first");
});

test("a pull request isn't opened, or even pushed, before a review", async () => {
  await expect(open(["--title", "x"], repo)).rejects.toThrow(/hasn't been reviewed/);
  expect(asked()).toEqual([]);
  expect(git("ls-remote", "origin")).toBe("");
});

test("after a review, the reviewed commit is pushed and opened", async () => {
  await reviewed(["nothing", "serious"], repo);
  await open(["--title", "x"], repo);
  expect(git("ls-remote", "origin")).toBe(`${git("rev-parse", "HEAD")}\trefs/heads/task`);
  expect(asked()).toEqual(["pr create --base main --head task --title x"]);
});

test("only a finished reviewer subagent makes a review count", async () => {
  const commitHere = git("rev-parse", "HEAD");
  const notYet = () =>
    expect(record(["looks fine to me"], repo)).rejects.toThrow(/No reviewer subagent/);
  await notYet();
  await finish(`Reviewed commit ${commitHere}`, { agent_type: "general-purpose" });
  await finish(`Reviewed commit ${"a".repeat(40)}`);
  await finish("Nothing serious.");
  await notYet();
  await finish(`Reviewed commit ${commitHere}`);
  await record(["nothing serious"], repo);
});

test("a report sent as a message is found in the subagent's transcript", async () => {
  const transcript = `${repo}.jsonl`;
  const report = `Reviewed commit ${git("rev-parse", "HEAD")}\nNothing serious.`;
  writeFileSync(transcript, JSON.stringify({ report }));
  await finish("Done.", { agent_transcript_path: transcript });
  await record(["nothing serious"], repo);
});

test("a change after the review needs another one", async () => {
  await reviewed(["nothing serious"], repo);
  commit("second");
  await expect(open([], repo)).rejects.toThrow(/hasn't been reviewed/);
  writeFileSync(join(repo, "a.txt"), "not committed");
  await expect(open([], repo)).rejects.toThrow(/Commit your changes/);
  await expect(reviewed(["nothing serious"], repo)).rejects.toThrow(/Commit your changes/);
});

test("a review needs a result", async () => {
  await expect(reviewed([" "], repo)).rejects.toThrow(/what the review found/);
});

test("only the current branch can be opened, and never main", async () => {
  await reviewed(["nothing serious"], repo);
  for (const other of [["--head", "x"], ["--head=x"], ["-Hx"], ["-R", "a/b"], ["--repo=a/b"]]) {
    await expect(open(other, repo)).rejects.toThrow(/current branch/);
  }
  git("branch", "-m", "main");
  await expect(open([], repo)).rejects.toThrow(/Start a branch/);
  expect(asked()).toEqual([]);
});

test("a pull request merges only if its commit on GitHub was reviewed", async () => {
  const commitHere = git("rev-parse", "HEAD");
  await reviewed(["nothing serious"], repo);
  github("a".repeat(40), commitHere);
  await expect(merge(["4"], repo)).rejects.toThrow(/aaaaaaa hasn't been reviewed/);
  expect(asked().filter((call) => call.startsWith("pr merge"))).toEqual([]);
  github(commitHere);
  await merge(["4"], repo);
  expect(asked().at(-1)).toBe(`pr merge 4 --merge --match-head-commit ${commitHere}`);
});

test("merging stops when it isn't clear what to merge", async () => {
  for (const args of [[], ["--auto", "4"], ["4", "--admin"], ["task"]]) {
    await expect(merge(args, repo)).rejects.toThrow(/number/);
  }
  github("no pull requests found");
  await expect(merge(["4"], repo)).rejects.toThrow(/Expected a commit/);
});
