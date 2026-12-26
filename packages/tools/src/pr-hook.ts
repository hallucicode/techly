// Claude Code runs this before each shell command. It points the usual ways of writing
// `gh pr create` and `gh pr merge` to the project's own commands, which check for a review.
// It imports nothing from the project, so a mistake elsewhere can't switch it off.
import { text } from "node:stream/consumers";

type Level = { kind: "code" | "quoted"; closedBy: string; words: string[]; word: string };

/**
 * Splits a shell command into the commands it runs, each as a list of words. Quoted text stays
 * one word, and a heredoc's lines are left out. `$(…)` is a command even inside quotes.
 */
export function commandsIn(shell: string) {
  const commands: string[][] = [];
  const levels: Level[] = [{ kind: "code", closedBy: "", words: [], word: "" }];
  let heredocs: { end: string; indented: boolean }[] = [];
  let at = 0;

  const current = () => levels.at(-1) as Level;
  const endWord = (level: Level) => {
    if (level.word) level.words.push(level.word);
    level.word = "";
  };
  const endCommand = (level: Level) => {
    endWord(level);
    if (level.words.length > 0) commands.push(level.words);
    level.words = [];
  };
  const enter = (kind: Level["kind"], closedBy: string) =>
    levels.push({ kind, closedBy, words: [], word: "" });
  const next = (pattern: RegExp) => {
    pattern.lastIndex = at;
    return pattern.exec(shell);
  };
  const addText = (content: string) => {
    current().word += content.replace(/\s/g, "_");
  };
  const skipHeredocs = () => {
    for (const { end, indented } of heredocs) {
      for (let from = at; from < shell.length; ) {
        const newline = shell.indexOf("\n", from);
        const stop = newline === -1 ? shell.length : newline;
        const line = shell.slice(from, stop);
        from = stop + 1;
        if ((indented ? line.replace(/^\t+/, "") : line) === end) {
          at = from;
          break;
        }
      }
    }
    heredocs = [];
  };

  while (at < shell.length) {
    const level = current();
    const char = shell[at] as string;
    const code = level.kind === "code";
    const single = code && next(/\$'((?:[^'\\]|\\[\s\S])*)'|'([^']*)'/y);
    const heredoc = code && next(/<<<|<<(-?)[ \t]*(?:'([^'\n]+)'|"([^"\n]+)"|\\?([\w.-]+))/y);
    if (char === "\\") {
      if (shell[at + 1] !== "\n") addText(shell[at + 1] ?? "");
      at += 2;
    } else if (char === level.closedBy) {
      at += 1;
      if (level.kind === "code") endCommand(level);
      levels.pop();
      // What was inside is part of the word around it.
      if (level.kind === "quoted") current().word += level.word;
    } else if (char === "$" && shell[at + 1] === "(") {
      enter("code", ")");
      at += 2;
    } else if (char === "`") {
      enter("code", "`");
      at += 1;
    } else if (level.kind === "quoted") {
      addText(char);
      at += 1;
    } else if (char === '"') {
      enter("quoted", '"');
      at += 1;
    } else if (single) {
      addText(single[1] ?? single[2] ?? "");
      at += single[0].length;
    } else if (char === "#" && level.word === "") {
      const newline = shell.indexOf("\n", at);
      at = newline === -1 ? shell.length : newline;
    } else if (heredoc) {
      const end = heredoc[2] ?? heredoc[3] ?? heredoc[4];
      if (end) heredocs.push({ end, indented: heredoc[1] === "-" });
      endWord(level);
      at += heredoc[0].length;
    } else if (char === "(") {
      endCommand(level);
      enter("code", ")");
      at += 1;
    } else if (/[;&|\n)]/.test(char)) {
      endCommand(level);
      at += 1;
      if (char === "\n") skipHeredocs();
    } else if (/\s/.test(char)) {
      endWord(level);
      at += 1;
    } else {
      level.word += char;
      at += 1;
    }
  }
  for (const level of levels) endCommand(level);
  return commands;
}

const opensOrMerges = new Set(["create", "new", "merge"]);

export function usesGhDirectly(shell: string) {
  if (!shell.includes("gh") || !shell.includes("pr")) return false;
  return commandsIn(shell).some((words) => {
    // Anything can come before it, such as `if !`, `env X=y` or `timeout 60`.
    const gh = words.findIndex((word) => word === "gh" || word.endsWith("/gh"));
    if (gh === -1 || words.includes("--help")) return false;
    const rest = words.slice(gh + 1);
    const names = rest.filter(
      (word, i) => !word.startsWith("-") && !["-R", "--repo"].includes(rest[i - 1] ?? ""),
    );
    return names[0] === "pr" && opensOrMerges.has(names[1] ?? "");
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
