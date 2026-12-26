// Claude Code runs this before each shell command. It points `gh pr create` and `gh pr merge`
// to the project's own commands, which check for a review. It imports nothing from the project,
// so a mistake elsewhere can't switch it off.
import { text } from "node:stream/consumers";

/** Leaves out text that's only being passed along, such as a commit message or a file's lines. */
function withoutText(command: string) {
  return command
    .replace(/<<-?\s*(["']?)(\w+)\1([^\n]*)\n[\s\S]*?\n\s*\2(?=\s|\)|$)/g, "$3")
    .replace(/'[^']*'/g, "''")
    .replace(/"(?:[^"\\$]|\\.|\$(?!\())*"/g, '""');
}

const opensOrMerges = new Set(["create", "new", "merge"]);

export function usesGhDirectly(command: string) {
  const parts = withoutText(command.replace(/\\\n/g, " ")).split(/[;&|\n()"]/);
  return parts.some((part) => {
    const words = part.split(/\s+/);
    return words.some((word, at) => {
      if (word !== "gh" && !word.endsWith("/gh")) return false;
      // Options such as `--repo a/b` can sit in between.
      const pr = words.slice(at + 1, at + 4).indexOf("pr");
      const after = words.slice(at + pr + 2, at + pr + 5);
      return pr !== -1 && after.some((next) => opensOrMerges.has(next));
    });
  });
}

if (import.meta.main) {
  const command: unknown = JSON.parse(await text(process.stdin))?.tool_input?.command;
  if (typeof command === "string" && usesGhDirectly(command)) {
    console.error(
      'Use `pnpm pr:open --title "…" --body "…"` or `pnpm pr:merge <number>` instead of gh. They make sure the change was reviewed. See "Review" in CLAUDE.md.',
    );
    process.exitCode = 2;
  }
}
