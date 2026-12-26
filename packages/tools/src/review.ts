// A pull request can't be opened or merged until its exact version has been reviewed.
// Claude Code runs this before each shell command. It stops a review from being forgotten.
// It isn't a security barrier: Claude writes the record itself, after the review.
//
//   pnpm reviewed "what the review found"   records a review of the current commit
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { text } from "node:stream/consumers";
import { run } from "./run.ts";

type PullRequestCommand = { action: "create" | "merge"; args: string[] };
type FindHead = (pullRequest: string | undefined, cwd: string) => Promise<string | undefined>;

// The start of a command: a new line, after ; & | ( or then, and past any VAR=value.
const start = String.raw`(?:^|[;&|(\n]|\b(?:then|do|else)\s)\s*(?:\w+=\S*\s+)*(?:\S*/)?`;
const pullRequest = new RegExp(
  String.raw`${start}gh\s+(?:(?:-R|--repo)[ =]\S+\s+)?pr\s+(create|new|merge)\b([^;&|\n)]*)`,
  "g",
);
const newCommit = new RegExp(
  String.raw`${start}git\s+(?:-\S+\s+)*(?:commit|merge|rebase|cherry-pick|revert|pull|am|reset)(?![\w-])`,
);

export function pullRequestCommands(command: string): PullRequestCommand[] {
  return [...command.matchAll(pullRequest)].map(([, action, args = ""]) => ({
    action: action === "merge" ? "merge" : "create",
    args: args.split(/\s+/).filter(Boolean),
  }));
}

const sha = (output: string) => /\b[0-9a-f]{40}\b/.exec(output)?.[0];

async function commitOf(ref: string, cwd: string) {
  const result = await run("git", ["rev-parse", "--verify", `${ref}^{commit}`], { cwd });
  return result.ok ? sha(result.output) : undefined;
}

const headOnGitHub: FindHead = async (pullRequest, cwd) => {
  const args = ["pr", "view", ...(pullRequest ? [pullRequest] : []), "--json", "headRefOid"];
  const result = await run("gh", args, { cwd });
  return result.ok ? sha(result.output) : undefined;
};

function branchToOpen(args: string[]): string {
  const at = args.findIndex((arg) => /^(--head|-H)(=|$)/.test(arg));
  const branch = args[at]?.split("=")[1] ?? args[at + 1];
  return at === -1 || !branch ? "HEAD" : branch;
}

/** Kept inside .git, so every worktree sees it and it's never committed. */
async function recordOf(commit: string, cwd: string) {
  const result = await run("git", ["rev-parse", "--git-common-dir"], { cwd });
  if (!result.ok) throw new Error(result.output);
  return join(resolve(cwd, result.output), "techly-reviews", commit);
}

/** Why this command must wait, or undefined when it can go ahead. */
export async function problemWith(command: string, cwd: string, findHead = headOnGitHub) {
  const found = pullRequestCommands(command);
  if (found.length > 0 && newCommit.test(command)) {
    return "This changes commits and opens or merges a pull request at once. Use a separate command for each, so the review covers what's sent.";
  }
  for (const { action, args } of found) {
    const target = args[0]?.startsWith("-") ? undefined : args[0];
    const commit =
      action === "merge" ? await findHead(target, cwd) : await commitOf(branchToOpen(args), cwd);
    if (!commit) return "I can't tell which commit this pull request is for, so I can't check it.";
    if (!existsSync(await recordOf(commit, cwd))) {
      return `Commit ${commit.slice(0, 7)} hasn't been reviewed. Follow "Review" in CLAUDE.md first.`;
    }
  }
  return undefined;
}

export async function record(found: string, cwd: string) {
  if (!found.trim()) throw new Error("Say what the review found.");
  const changes = await run("git", ["status", "--porcelain", "--untracked-files=no"], { cwd });
  if (!changes.ok || changes.output) throw new Error("Review a commit: commit your changes first.");
  const commit = await commitOf("HEAD", cwd);
  if (!commit) throw new Error("There's no commit to review.");
  const file = await recordOf(commit, cwd);
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, `${found.trim()}\n`);
  return commit;
}

async function hook() {
  let input: { tool_input?: { command?: unknown }; cwd?: unknown } | null;
  try {
    input = JSON.parse(await text(process.stdin));
  } catch {
    return;
  }
  const command = input?.tool_input?.command;
  if (typeof command !== "string") return;
  const cwd = typeof input?.cwd === "string" ? input.cwd : process.cwd();
  // If the check itself breaks, the pull request waits.
  const problem = await problemWith(command, cwd).catch(
    (error) => `The review check broke: ${error}`,
  );
  if (problem) {
    console.error(problem);
    process.exitCode = 2;
  }
}

if (import.meta.main) {
  if (process.argv[2] === "record") {
    try {
      const commit = await record(process.argv.slice(3).join(" "), process.cwd());
      console.log(`Recorded the review of ${commit.slice(0, 7)}`);
    } catch (error) {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    }
  } else {
    await hook();
  }
}
