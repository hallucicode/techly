import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";

export const root = fileURLToPath(new URL("../../../", import.meta.url)).replace(/\/$/, "");

/** The project's own tools come first, and settings from an outer `pnpm` command are left out. */
export function cleanEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const kept = Object.entries(env).filter(([name]) => !/^p?npm_/i.test(name));
  return { ...Object.fromEntries(kept), PATH: `${root}/node_modules/.bin:${env["PATH"] ?? ""}` };
}

export type Result = { ok: boolean; output: string };
export type Step = { name: string; run: () => Promise<Result> };
export type StepResult = Result & { name: string; ms: number };

/** Runs a command and collects what it prints. A command that can't start counts as failed. */
export function run(
  command: string,
  args: string[],
  options: { cwd?: string; env?: Record<string, string> } = {},
): Promise<Result> {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd: options.cwd ?? root,
      env: { ...cleanEnv(), ...options.env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    const collect = (chunk: Buffer) => {
      output += chunk.toString();
    };
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);
    child.on("error", (error) => resolve({ ok: false, output: `${command}: ${error.message}` }));
    child.on("close", (code) => resolve({ ok: code === 0, output: output.trim() }));
  });
}

/** Runs every step at the same time, so one report shows everything that's wrong. */
export function runAll(steps: Step[]): Promise<StepResult[]> {
  return Promise.all(
    steps.map(async ({ name, run: start }) => {
      const began = performance.now();
      const result = await start().catch((error: unknown) => ({
        ok: false,
        output: error instanceof Error ? error.message : String(error),
      }));
      return { name, ...result, ms: Math.round(performance.now() - began) };
    }),
  );
}

/** Vitest passes when tests are skipped. Here a skipped or unfinished test is a failure. */
export function noneSkipped(result: Result): Result {
  const totals = /^\s*(Test Files|Tests)\s.*\b\d+ (skipped|todo)\b/m;
  if (!result.ok || !totals.test(stripVTControlCharacters(result.output))) return result;
  return { ok: false, output: `Some tests were skipped.\n${result.output}` };
}

/** Failures come with their output. Passing steps get one line, plus any warnings. */
export function report(results: StepResult[]): string {
  const lines = results.map((r) => `${r.ok ? "pass" : "FAIL"}  ${r.name} (${r.ms} ms)`);
  const details = results.filter((r) => !r.ok).map((r) => `\n--- ${r.name}\n${r.output}`);
  const warnings = results
    .filter((r) => r.ok)
    .flatMap((r) => r.output.split("\n").filter((line) => /\bwarning: /.test(line)));
  return [...lines, ...warnings, ...details].join("\n");
}
