import { expect, test } from "vitest";
import { cleanEnv, report, run, runAll } from "../src/run.ts";

test("a failing command is reported with its output", async () => {
  const result = await run("sh", ["-c", "echo out; echo problem >&2; exit 3"]);
  expect(result.ok).toBe(false);
  expect(result.output).toContain("problem");
});

test("a command that doesn't exist fails instead of passing", async () => {
  expect((await run("no-such-command", [])).ok).toBe(false);
});

test("one failure doesn't hide the others", async () => {
  const results = await runAll([
    { name: "a", run: async () => ({ ok: false, output: "a broke" }) },
    { name: "b", run: async () => ({ ok: true, output: "quiet" }) },
    { name: "c", run: () => Promise.reject(new Error("c crashed")) },
  ]);
  const text = report(results);
  expect(results.map((r) => r.ok)).toEqual([false, true, false]);
  expect(text).toContain("a broke");
  expect(text).toContain("c crashed");
  expect(text).not.toContain("quiet");
});

test("settings from an outer pnpm command don't reach the checks", () => {
  const env = cleanEnv({ PATH: "/bin", HOME: "/h", pnpm_run_skip_deps_check: "true", npm_x: "1" });
  expect(Object.keys(env).sort()).toEqual(["HOME", "PATH"]);
  expect(env["PATH"]).toMatch(/node_modules\/\.bin:\/bin$/);
});
