// Sets up fresh copies of this repo, plants one mistake in each, and expects verify-fast to catch it.
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { root, run } from "../src/run.ts";

const tmp = mkdtempSync(join(tmpdir(), "techly-clone-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

async function must(command: string, args: string[], cwd = root, env: Record<string, string> = {}) {
  const result = await run(command, args, { cwd, env });
  if (!result.ok) throw new Error(`${command} ${args.join(" ")}\n${result.output}`);
  return result.output;
}

let snapshot = "";

beforeAll(async () => {
  // A commit of the files as they are now, so uncommitted work is tested too. No branch points to it.
  const index = join(tmp, "index");
  copyFileSync(resolve(root, await must("git", ["rev-parse", "--git-path", "index"])), index);
  const env = { GIT_INDEX_FILE: index };
  await must("git", ["add", "--all"], root, env);
  const tree = await must("git", ["write-tree"], root, env);
  snapshot = await must("git", ["commit-tree", tree, "-p", "HEAD", "-m", "snapshot"]);
});

async function freshClone(name: string) {
  const dir = join(tmp, name);
  await must("git", ["clone", "--quiet", "--no-checkout", root, dir]);
  await must("git", ["checkout", "--quiet", "--detach", snapshot], dir);
  await must("pnpm", ["install", "--frozen-lockfile", "--prefer-offline"], dir);
  return dir;
}

const verify = (dir: string) => run("pnpm", ["verify-fast"], { cwd: dir });
const checks = ["types", "lint and format", "unit tests", "leak check"];

/** Only the named check may fail. Otherwise the mistake was caught by accident. */
function expectOnlyFailure(output: string, failed?: string) {
  for (const check of checks) {
    expect(output).toContain(`${check === failed ? "FAIL" : "pass"}  ${check} (`);
  }
}

test.concurrent("a fresh clone passes, and its git hooks are on", async () => {
  const dir = await freshClone("clean");
  const result = await verify(dir);
  expect(result.ok, result.output).toBe(true);
  expectOnlyFailure(result.output);
  expect(await must("git", ["config", "core.hooksPath"], dir)).toBe(".githooks");
});

test.concurrent("a type error fails", async () => {
  const dir = await freshClone("types");
  writeFileSync(join(dir, "packages/tools/src/oops.ts"), 'export const n: number = "one";\n');
  const result = await verify(dir);
  expect(result.ok).toBe(false);
  expectOnlyFailure(result.output, "types");
  expect(result.output).toContain("oops.ts");
});

test.concurrent("a lint problem fails", async () => {
  const dir = await freshClone("lint");
  writeFileSync(join(dir, "packages/tools/src/oops.ts"), "export const x = 1 as any;\n");
  const result = await verify(dir);
  expect(result.ok).toBe(false);
  expectOnlyFailure(result.output, "lint and format");
});

test.concurrent("a failing unit test fails", async () => {
  const dir = await freshClone("tests");
  writeFileSync(
    join(dir, "packages/tools/test/oops.test.ts"),
    'import { expect, test } from "vitest";\n\ntest("oops", () => expect(1).toBe(2));\n',
  );
  const result = await verify(dir);
  expect(result.ok).toBe(false);
  expectOnlyFailure(result.output, "unit tests");
});

test.concurrent("a leaked key fails, and isn't printed", async () => {
  const dir = await freshClone("leak");
  const key = ["sk", "ant", "api03", "a1B2".repeat(8)].join("-");
  writeFileSync(join(dir, "packages/tools/src/oops.ts"), `export const k = "${key}";\n`);
  const result = await verify(dir);
  expect(result.ok).toBe(false);
  expectOnlyFailure(result.output, "leak check");
  expect(result.output).toContain("Anthropic key");
  expect(result.output).not.toContain(key);
});

test.concurrent("the leak check's own tests pass", async () => {
  const result = await run("scripts/test-check-leaks.sh", [], { env: { CI: "" } });
  expect(result.ok, result.output).toBe(true);
});
