import { expect, test } from "vitest";
import { cleanEnv, noneSkipped, report, run, runAll } from "../src/run.ts";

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

test("a skipped test is a failure", () => {
  const passed = (output: string) => noneSkipped({ ok: true, output }).ok;
  expect(passed("Tests  14 passed (14)")).toBe(true);
  expect(passed("Tests  13 passed | 1 skipped (14)")).toBe(false);
  expect(passed("Tests  13 passed | 1 todo (14)")).toBe(false);
  expect(passed("Test Files  1 passed | 1 skipped (2)")).toBe(false);
  // Coloured, as Vitest prints it when colour is forced on.
  expect(passed("\x1b[2m      Tests \x1b[22m \x1b[33m1 skipped\x1b[39m (1)")).toBe(false);
  expect(passed("Tested 12 feeds, 1 skipped\nTests  2 passed (2)")).toBe(true);
  expect(noneSkipped({ ok: false, output: "Tests  1 failed (1)" }).ok).toBe(false);
});

test("a warning is shown even when the step passes", () => {
  const step = { name: "leak check", ok: true, ms: 1 };
  const warned = report([{ ...step, output: "tool: warning: no list\nall fine" }]);
  expect(warned).toContain("no list");
  expect(warned).not.toContain("all fine");
});
