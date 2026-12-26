import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, expect, test, vi } from "vitest";
import { merge, open, reviewed as record, subagentFinished } from "../src/pr.ts";
import { root, run } from "../src/run.ts";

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
  const first = git("rev-parse", "HEAD");
  commit("second");
  const commitHere = git("rev-parse", "HEAD");
  const notYet = () => expect(record(["looks fine to me"], repo)).rejects.toThrow(/Nothing shows/);
  await notYet();
  await finish(`Reviewed commit ${commitHere}`, { agent_type: "general-purpose" });
  await finish(`Reviewed commit ${first}`);
  await expect(finish("Nothing serious.")).rejects.toThrow(/doesn't start with/);
  await notYet();
  await finish(`Reviewed commit ${commitHere}`);
  await record(["nothing serious"], repo);
});

test("the report's first line decides, however it's formatted", async () => {
  const id = git("rev-parse", "HEAD");
  for (const line of [
    `Reviewed commit \`${id}\``,
    `**Reviewed commit** ${id}`,
    `Reviewed commit: ${id}`,
    `# Reviewed commit ${id.slice(0, 9)}`,
  ]) {
    expect(await finish(`${line}\nNothing serious.`)).toBe(`Reviewed: ${id}`);
  }
  for (const report of [
    `I could not finish, so I can't say "Reviewed commit ${id}".`,
    `Not finished.\nReviewed commit ${id}`,
    "Reviewed commit abc",
  ]) {
    await expect(finish(report)).rejects.toThrow(/doesn't start with/);
  }
});

test("only what the subagent sent itself counts, not what it was told or read", async () => {
  const line = `Reviewed commit ${git("rev-parse", "HEAD")}`;
  const transcript = `${repo}.jsonl`;
  const told = { type: "user", message: { content: `Start your report with ${line}` } };
  const read = { type: "user", message: { content: [{ type: "tool_result", content: line }] } };
  const sent = (message: string) => ({
    type: "assistant",
    message: { content: [{ type: "tool_use", name: "SubagentHandback", input: { message } }] },
  });
  const finishWith = (...entries: object[]) => {
    writeFileSync(transcript, `${entries.map((entry) => JSON.stringify(entry)).join("\n")}\n`);
    return finish("Done.", { agent_transcript_path: transcript });
  };
  await expect(finishWith(told, read, sent("I read nothing."))).rejects.toThrow(/doesn't start/);
  await expect(finishWith(sent(line), sent("Not finished"))).rejects.toThrow(/doesn't start/);
  await expect(record(["fine"], repo)).rejects.toThrow(/Nothing shows/);
  await finishWith(told, read, sent(`${line}\nNothing serious.`));
  await record(["nothing serious"], repo);
});

test("a transcript that's still being saved doesn't lose a finished review", async () => {
  const id = git("rev-parse", "HEAD");
  const message = `Reviewed commit ${id}`;
  const sent = {
    type: "assistant",
    message: { content: [{ type: "tool_use", name: "SubagentHandback", input: { message } }] },
  };
  const transcript = `${repo}.jsonl`;
  const change = { agent_transcript_path: transcript };
  writeFileSync(transcript, `null\n\n${JSON.stringify(sent)}\n{"type":"assist`);
  expect(await finish("Done.", change)).toBe(`Reviewed: ${id}`);
  writeFileSync(transcript, '{"type":"assist');
  expect(await finish(message, change)).toBe(`Reviewed: ${id}`);
  await expect(finish("Done.", change)).rejects.toThrow(/doesn't start with/);
});

test("Claude Code notes a finished review, and the pnpm commands run the right action", async () => {
  const settings = JSON.parse(readFileSync(join(root, ".claude/settings.json"), "utf8"));
  const entry = settings.hooks.SubagentStop.find(
    (e: { matcher: string }) => e.matcher === "reviewer",
  );
  const id = git("rev-parse", "HEAD");
  const INPUT = JSON.stringify({
    agent_type: "reviewer",
    agent_id: "a1",
    last_assistant_message: `Reviewed commit ${id}`,
  });
  const command = `printf %s "$INPUT" | ${entry.hooks[0].command}`;
  const env = { CLAUDE_PROJECT_DIR: root, INPUT };
  expect(await run("sh", ["-c", command], { cwd: repo, env })).toEqual({
    ok: true,
    output: `Reviewed: ${id}`,
  });
  const { scripts } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  for (const [name, refusal] of [
    ["reviewed", "Say what the review found"],
    ["open", "hasn't been reviewed"],
    ["merge", "Give only the pull request's number"],
  ]) {
    const script = scripts[`pr:${name}`].replace("packages/", `${root}/packages/`);
    const result = await run("sh", ["-c", script], { cwd: repo });
    expect(result).toEqual({ ok: false, output: expect.stringContaining(refusal ?? "") });
  }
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
