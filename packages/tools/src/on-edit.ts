// Claude Code runs this after each file it changes. Problems go straight back to Claude (exit code 2).
import { existsSync, realpathSync } from "node:fs";
import { extname, relative } from "node:path";
import { text } from "node:stream/consumers";
import { report, root, run, runAll } from "./run.ts";

const code = new Set([".ts", ".tsx"]);
const formatted = new Set([...code, ".json", ".css"]);

/** The edited file's path inside the repo, or undefined when there's nothing to check. */
export function editedFile(input: string, repo = root): string | undefined {
  let path: unknown;
  try {
    path = JSON.parse(input)?.tool_input?.file_path;
  } catch {
    return undefined;
  }
  if (typeof path !== "string" || !existsSync(path)) return undefined;
  const file = relative(realpathSync(repo), realpathSync(path));
  if (file.startsWith("..") || file.split("/").includes("node_modules")) return undefined;
  return formatted.has(extname(file)) ? file : undefined;
}

export async function checkEdit(file: string) {
  // Formatting first, because it can change the file the other checks read.
  const results = await runAll([
    {
      name: "lint and format",
      run: () => run("biome", ["check", "--write", "--no-errors-on-unmatched", file]),
    },
  ]);
  if (code.has(extname(file))) {
    results.push(
      ...(await runAll([
        { name: "types", run: () => run("tsc", ["--noEmit"]) },
        {
          name: "related tests",
          run: () => run("vitest", ["related", file, "--run", "--passWithNoTests"]),
        },
      ])),
    );
  }
  return results;
}

if (import.meta.main) {
  const file = editedFile(await text(process.stdin));
  if (file) {
    const results = await checkEdit(file);
    if (results.some((r) => !r.ok)) {
      console.error(`${file} has problems:\n${report(results)}`);
      process.exitCode = 2;
    }
  }
}
