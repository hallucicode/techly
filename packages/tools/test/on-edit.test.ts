import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, test } from "vitest";
import { editedFile } from "../src/on-edit.ts";

const repo = mkdtempSync(join(tmpdir(), "techly-edit-"));
afterAll(() => rmSync(repo, { recursive: true, force: true }));

const make = (name: string) => {
  mkdirSync(join(repo, name, ".."), { recursive: true });
  writeFileSync(join(repo, name), "");
  return join(repo, name);
};
const input = (file_path: unknown) => JSON.stringify({ tool_input: { file_path } });

test("a TypeScript file in the repo is checked", () => {
  expect(editedFile(input(make("src/a.ts")), repo)).toBe("src/a.ts");
});

test("other files are left alone", () => {
  expect(editedFile(input(make("notes.md")), repo)).toBeUndefined();
  expect(editedFile(input(make("node_modules/x/a.ts")), repo)).toBeUndefined();
  expect(editedFile(input(join(repo, "deleted.ts")), repo)).toBeUndefined();
  expect(editedFile(input(import.meta.filename), repo)).toBeUndefined();
});

test("unexpected input is ignored, not a crash", () => {
  for (const bad of ["", "not json", "null", "{}", input(42)]) {
    expect(editedFile(bad, repo)).toBeUndefined();
  }
});
