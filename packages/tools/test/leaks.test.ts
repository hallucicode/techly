import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, expect, test } from "vitest";
import { checkLeaks } from "../src/leaks.ts";
import { root } from "../src/run.ts";

const folder = mkdtempSync(join(tmpdir(), "techly-leak-test-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

// Made up, and put together here so it's never in this file.
const key = ["sk", "ant", "api03", "a1B2".repeat(8)].join("-");
let repo: string;
const git = (...args: string[]) => execFileSync("git", args, { cwd: repo });
const write = (text: string) => writeFileSync(join(repo, "a.txt"), text);

beforeEach(() => {
  repo = mkdtempSync(join(folder, "repo-"));
  git("init", "-q");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@users.noreply.github.com");
  mkdirSync(join(repo, "scripts"));
  cpSync(join(root, "scripts/check-leaks.sh"), join(repo, "scripts/check-leaks.sh"));
  write("clean");
  git("add", ".");
  git("commit", "-qm", "first");
});

async function expectBlocked() {
  const result = await checkLeaks(repo);
  expect(result.ok).toBe(false);
  expect(result.output).toContain("Anthropic key");
  expect(result.output).not.toContain(key);
}

test("a repo with nothing private passes", async () => {
  const result = await checkLeaks(repo);
  expect(result.ok, result.output).toBe(true);
});

test("a key in a new file is found", async () => {
  writeFileSync(join(repo, "new.txt"), key);
  await expectBlocked();
});

test("a key that's staged is found, even if the file is clean again", async () => {
  write(key);
  git("add", ".");
  write("clean");
  await expectBlocked();
});

test("a key in a commit that skipped the hook is found, even if a later one removes it", async () => {
  write(key);
  git("commit", "-qam", "second", "--no-verify");
  write("clean");
  git("commit", "-qam", "third", "--no-verify");
  await expectBlocked();
});
