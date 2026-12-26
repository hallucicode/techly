// Everything that can be checked offline in seconds. Run it before calling a task done.
import { checkLeaks } from "./leaks.ts";
import { noneSkipped, report, run, runAll } from "./run.ts";

const results = await runAll([
  { name: "types", run: () => run("tsc", ["--noEmit"]) },
  { name: "lint and format", run: () => run("biome", ["ci", "--error-on-warnings", "."]) },
  { name: "unit tests", run: async () => noneSkipped(await run("vitest", ["run"])) },
  { name: "leak check", run: () => checkLeaks() },
]);

console.log(report(results));
const passed = results.every((r) => r.ok);
console.log(passed ? "\nverify-fast passed" : "\nverify-fast FAILED");
process.exitCode = passed ? 0 : 1;
