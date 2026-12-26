// Opens and merges pull requests, but only when their exact commit has been reviewed.
//
//   pnpm pr:reviewed "what the review found"   records a review of the current commit
//   pnpm pr:open --title "…" --body "…"        pushes this branch and opens its pull request
//   pnpm pr:merge 4                            merges pull request 4
//
// The review runs in the `reviewer` subagent, which hasn't seen how the change was made. When it
// finishes, a hook notes which commit it read, and only that commit can be recorded as reviewed.
// This stops a review from being forgotten or done by the author. It isn't a security barrier.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { text } from "node:stream/consumers";
import { run } from "./run.ts";

const isCommit = /^[0-9a-f]{40}$/;

async function must(command: string, args: string[], cwd: string) {
  const result = await run(command, args, { cwd });
  if (!result.ok) throw new Error(result.output || `${command} failed`);
  return result.output;
}

async function currentCommit(cwd: string) {
  const changes = await must("git", ["status", "--porcelain", "--untracked-files=no"], cwd);
  if (changes) throw new Error("Commit your changes first. A review covers a commit.");
  return must("git", ["rev-parse", "--verify", "HEAD"], cwd);
}

/** Kept inside .git, so every worktree sees it and it's never committed. */
async function recordOf(commit: string, cwd: string, kind: "read" | "reviewed" = "reviewed") {
  if (!isCommit.test(commit)) throw new Error(`Expected a commit, got: ${commit}`);
  const git = await must("git", ["rev-parse", "--git-common-dir"], cwd);
  return join(resolve(cwd, git), "techly-reviews", `${commit}.${kind}`);
}

async function mustBeReviewed(commit: string, cwd: string) {
  if (existsSync(await recordOf(commit, cwd))) return;
  const short = commit.slice(0, 7);
  throw new Error(`Commit ${short} hasn't been reviewed. Follow "Review" in CLAUDE.md first.`);
}

function save(file: string, content: string) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${content}\n`);
}

/** One line of a transcript. The last one can be cut off if it's still being saved. */
function entryIn(line: string) {
  try {
    return JSON.parse(line) ?? {};
  } catch {
    return {};
  }
}

/** The last message a subagent sent with a tool. Anything it was told or read is left out. */
function lastMessageSent(transcript: string) {
  let last = "";
  for (const line of transcript.split("\n")) {
    const { type, message } = entryIn(line);
    if (type !== "assistant" || !Array.isArray(message?.content)) continue;
    for (const { type: kind, input } of message.content) {
      if (kind === "tool_use" && typeof input?.message === "string") last = input.message;
    }
  }
  return last;
}

/**
 * Runs when the reviewer subagent finishes. Only a report that starts by naming its commit
 * counts: the same words further down, or in what the reviewer read, prove nothing.
 */
export async function subagentFinished(input: string, cwd: string) {
  const { agent_type, agent_id, last_assistant_message, agent_transcript_path } = JSON.parse(input);
  if (agent_type !== "reviewer") return "Not a review";
  const sent = existsSync(agent_transcript_path ?? "")
    ? lastMessageSent(readFileSync(agent_transcript_path, "utf8"))
    : "";
  // The report is either the closing message or one it sent just before that.
  for (const report of [last_assistant_message ?? "", sent]) {
    const id = /^[\s*`#]*Reviewed commit[\s*`:]+([0-9a-f]{7,40})\b/i.exec(report)?.[1];
    if (!id) continue;
    const commit = await must("git", ["rev-parse", "--verify", `${id}^{commit}`], cwd);
    save(await recordOf(commit, cwd, "read"), `subagent ${agent_id}`);
    return `Reviewed: ${commit}`;
  }
  throw new Error("The report doesn't start with \"Reviewed commit <id>\", so it doesn't count.");
}

export async function reviewed(args: string[], cwd: string) {
  const found = args.join(" ").trim();
  if (!found) throw new Error("Say what the review found.");
  const commit = await currentCommit(cwd);
  if (!existsSync(await recordOf(commit, cwd, "read"))) {
    const short = commit.slice(0, 7);
    throw new Error(
      `Nothing shows that a reviewer subagent read commit ${short}. Either none has, its report didn't start with "Reviewed commit <id>" for this commit, or the hook that notes it failed.`,
    );
  }
  save(await recordOf(commit, cwd), found);
  return `Recorded the review of ${commit.slice(0, 7)}`;
}

export async function open(args: string[], cwd: string) {
  if (args.some((arg) => /^(--head|--repo|-H|-R)/.test(arg))) {
    throw new Error("This always opens the current branch. Switch to the branch you want first.");
  }
  const commit = await currentCommit(cwd);
  const branch = await must("git", ["symbolic-ref", "--short", "HEAD"], cwd);
  if (branch === "main") throw new Error("Start a branch first.");
  await mustBeReviewed(commit, cwd);
  await must("git", ["push", "--quiet", "--set-upstream", "origin", `HEAD:${branch}`], cwd);
  return must("gh", ["pr", "create", "--base", "main", "--head", branch, ...args], cwd);
}

export async function merge(args: string[], cwd: string) {
  const [number, ...rest] = args;
  if (!number || !/^\d+$/.test(number) || rest.length > 0) {
    throw new Error("Give only the pull request's number, such as: pnpm pr:merge 4");
  }
  const query = ["pr", "view", number, "--json", "headRefOid", "--jq", ".headRefOid"];
  const commit = await must("gh", query, cwd);
  await mustBeReviewed(commit, cwd);
  // GitHub refuses if anything was pushed since.
  await must("gh", ["pr", "merge", number, "--merge", "--match-head-commit", commit], cwd);
  return `Merged pull request ${number}`;
}

if (import.meta.main) {
  const [name = "", ...args] = process.argv.slice(2);
  const action = { reviewed, open, merge }[name];
  try {
    if (name === "subagent-finished") {
      console.log(await subagentFinished(await text(process.stdin), process.cwd()));
      process.exit();
    }
    if (!action) throw new Error("Use pnpm pr:reviewed, pnpm pr:open or pnpm pr:merge.");
    console.log(await action(args, process.cwd()));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
