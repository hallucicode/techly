import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { usesGhDirectly } from "../src/pr-hook.ts";
import { root, run } from "../src/run.ts";

test.each([
  "gh pr create --title x",
  "gh pr new",
  "gh pr merge --squash 4",
  "cd /x && /opt/homebrew/bin/gh pr merge 4",
  "PATH=/usr/bin:$PATH gh pr create",
  'GH_TOKEN="$(gh auth token)" gh pr create',
  "if ! gh pr merge 4; then echo no; fi",
  "git push\ngh pr create",
  "url=$(gh pr create)",
  'url="$(gh pr create)"',
  "gh -R a/b pr merge 4",
  "gh pr --repo a/b create",
  "gh pr \\\n  create",
  "gh pr create --body \"$(cat <<'EOF'\nhello\nEOF\n)\"",
  "cat <<'EOF' > body.md\nhello\nEOF\ngh pr create --body-file body.md",
  "timeout 60 gh pr merge 4 --auto",
  'git commit -m "$(cat <<\'EOF\'\nhello\nEOF\n)" && git push && gh pr create --title "x" --body "y"',
  'cd "$(git rev-parse --show-toplevel)" && gh pr create --title "x" --body "y"',
  'GH_TOKEN="$(gh auth token)" gh pr create --title "x"',
  'git commit -m "Don\'t crash" && git push && gh pr create --title "Don\'t crash"',
  "echo \"it's ready\" && gh pr merge 4 --merge && echo 'done'",
  "# don't forget the body\ngh pr create --title 'x' --body 'y'",
  "git commit -m $'don\\'t' && gh pr create --title 'x'",
  "x=$((1 << 2))\ngh pr create",
  "(cd /x; gh pr create)",
  "url=`gh pr create`",
])("%s is stopped", (command) => {
  expect(usesGhDirectly(command)).toBe(true);
});

test.each([
  "gh pr view 4",
  "gh pr list && git merge main",
  "gh pr checks 4 | grep create",
  "pnpm pr:open --title x",
  "pnpm pr:merge 4",
  "git commit -m 'explain gh pr create'",
  'git commit -m "explain gh pr create"',
  "git commit -F - <<'EOF'\ngh pr create is stopped\nEOF",
  "git commit -m \"$(cat <<'EOF'\ngh pr merge\nEOF\n)\"",
  "cat > notes.md <<EOF\n| gh pr merge | merges |\nEOF",
  'grep -rn "a\\|gh pr create" .',
  "gh pr list --label new",
  "gh pr list --search create",
  "gh pr view new",
  "gh pr create --help",
  'git commit -m "Stop gh pr create on $(date +%F)"',
  "echo ok # gh pr create",
  "cat <<-EOF\n\tgh pr create\n\tEOF",
  "pnpm pr:open --title x --body \"$(cat <<'EOF'\nIt's instead of:\ngh pr create\nEOF\n)\"",
])("%s is left alone", (command) => {
  expect(usesGhDirectly(command)).toBe(false);
});

test("a very long command doesn't slow it down", () => {
  const started = performance.now();
  usesGhDirectly(`gh pr view ${"x".repeat(200_000)}`);
  usesGhDirectly(`${"gh pr ".repeat(5_000)}`);
  expect(performance.now() - started).toBeLessThan(500);
});

test("Claude Code runs the hook before shell commands, and it blocks", async () => {
  const settings = JSON.parse(readFileSync(join(root, ".claude/settings.json"), "utf8"));
  const entry = settings.hooks.PreToolUse.find((e: { matcher: string }) => e.matcher === "Bash");
  const command = entry.hooks[0].command;
  const hook = (shell: string) => {
    const env = {
      CLAUDE_PROJECT_DIR: root,
      INPUT: JSON.stringify({ tool_input: { command: shell } }),
    };
    return run("sh", ["-c", `printf %s "$INPUT" | ${command}; echo "exit $?"`], { env });
  };
  expect((await hook("gh pr create")).output).toMatch(/pnpm pr:open[\s\S]*exit 2$/);
  expect((await hook("pnpm test")).output).toBe("exit 0");
});
