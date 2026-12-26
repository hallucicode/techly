// Nothing slips past the checks by being in an unexpected place.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, matchesGlob } from "node:path";
import { expect, test } from "vitest";
import checks from "../../../vitest.checks.config.ts";
import unit from "../../../vitest.config.ts";
import { root, run } from "../src/run.ts";

const list = ["ls-files", "-z", "--cached", "--others", "--exclude-standard"];
const listed = execFileSync("git", list, { cwd: root, encoding: "utf8" }).split("\0");
// A file that was just moved or deleted is still listed until that's staged.
const files = listed.filter((file) => file && existsSync(join(root, file)));
const patterns = [unit, checks].flatMap((config) => config.test?.include ?? []);
const runs = (file: string) => patterns.some((pattern) => matchesGlob(file, pattern));

test("every test file is one that runs", () => {
  const tests = files.filter((file) => /\.(test|spec)\.\w+$/.test(file));
  expect(tests.length).toBeGreaterThan(3);
  expect(tests.filter((file) => !runs(file))).toEqual([]);
});

test("a screen's tests run too, and a misplaced one is noticed", () => {
  expect(runs("apps/web/test/card.test.tsx")).toBe(true);
  expect(runs("apps/web/src/card.test.tsx")).toBe(false);
});

test("every TypeScript file has its types checked", async () => {
  const code = files.filter((file) => /\.[cm]?tsx?$/.test(file));
  const { output } = await run("tsc", ["--listFilesOnly"]);
  const checked = new Set(output.split("\n"));
  expect(code.length).toBeGreaterThan(5);
  expect(code.filter((file) => !checked.has(`${root}/${file}`))).toEqual([]);
});
