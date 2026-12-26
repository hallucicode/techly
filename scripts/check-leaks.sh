#!/usr/bin/env bash
# Blocks API keys and personal data before they reach GitHub.
#
#   check-leaks.sh staged   what is about to be committed  (pre-commit hook)
#   check-leaks.sh push     every commit about to be pushed (pre-push hook, refs on stdin)
#   check-leaks.sh unpushed every commit here that GitHub doesn't have yet (verify-fast)
#   check-leaks.sh all      every commit in this branch's history (GitHub check)
#
# It prints where a problem is and which rule matched, never the value itself,
# because GitHub's logs for this repo are public.
#
# If git or grep fails, the check fails. It must never pass because it couldn't look.
#
# Personal words (your name, email, employer) live outside the repo, one per line, in
# ~/.config/techly/private-terms. Listing them here would publish them.
set -euo pipefail
export LC_ALL=C

mode="${1:-staged}"
terms="${TECHLY_PRIVATE_TERMS:-$HOME/.config/techly/private-terms}"
max_bytes=1000000
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
: > "$tmp/where"; : > "$tmp/text"; : > "$tmp/files"; : > "$tmp/found"

g() { git -c core.quotePath=false -c color.ui=false "$@"; }

# Split a diff into two files with matching line numbers: where a line is, and its text.
# --text makes git show files it would otherwise skip as binary. Empty bytes are dropped,
# because awk stops at them, and because that turns UTF-16 text into something readable.
added_lines() {
  tr -d '\000' | awk -v prefix="$1" -v where="$tmp/where" -v text="$tmp/text" '
    /^diff --git / { hunk = 0; next }
    !hunk && /^\+\+\+ / { file = substr($0, 5); sub(/^b\//, "", file); sub(/\t$/, "", file); next }
    /^@@ / { hunk = 1; split($3, a, ","); line = substr(a[1], 2) + 0; next }
    hunk && /^\+/ { print prefix file ":" line >> where; print substr($0, 2) >> text; line++ }
  '
}

add_text() { # where, text on stdin
  while IFS= read -r l || [ -n "$l" ]; do
    printf '%s\n' "$1" >> "$tmp/where"; printf '%s\n' "$l" >> "$tmp/text"
  done
}

# File names on stdin, each ended by an empty byte so odd names stay whole.
add_files() { # commit to show, where git finds the file
  local f size
  while IFS= read -r -d '' f; do
    size="$(git cat-file -s "$2:$f" 2>/dev/null || echo 0)" # a submodule has no size
    printf '%s\t%s\n' "$size" "$1${f//[$'\t\n']/?}" >> "$tmp/files"
  done
}

scan_commit() {
  local c="$1" short; short="$(git rev-parse --short "$c")"
  g diff-tree -p -U0 --root -m --no-commit-id --no-color --no-ext-diff --no-textconv --text "$c" | added_lines "$short "
  g diff-tree -r --root -m --no-commit-id --name-only -z --diff-filter=ACMR "$c" | add_files "$short " "$c"
  git log -1 --format='%an%n%cn%n%B' "$c" | add_text "$short commit message or author"
  git log -1 --format='%ae%n%ce' "$c" | check_identity "$short commit author"
}

# rev-list runs on its own line: inside "for", a failure would look like "no commits".
scan_commits() { # which commits
  local commits c; commits="$(git rev-list "$@")"
  for c in $commits; do scan_commit "$c"; done
}

scan_tag() { # an annotated tag carries its own message and author
  local object="$1" tag
  while [ "$(git cat-file -t "$object")" = tag ]; do
    tag="$(git cat-file tag "$object")"
    printf '%s\n' "$tag" | add_text "tag message or author"
    object="$(head -n 1 <<< "$tag" | cut -d' ' -f2)"
  done
  # A tag can point straight at a file, which no commit scan would reach.
  if [ "$(git cat-file -t "$object")" != commit ]; then
    echo "check-leaks: only commits can be pushed, not a tag on a file" >&2; exit 2
  fi
}

check_identity() {
  while IFS= read -r e; do
    case "$e" in
      *@users.noreply.github.com | noreply@github.com | noreply@anthropic.com) ;;
      *) printf '%s\t%s\n' "$1" "commit would publish a real email address" >> "$tmp/found" ;;
    esac
  done
}

case "$mode" in
  staged)
    g diff --cached -U0 --no-color --no-ext-diff --no-textconv --text | added_lines ""
    g diff --cached --name-only -z --diff-filter=ACMR | add_files "" ""
    { git var GIT_AUTHOR_IDENT; git var GIT_COMMITTER_IDENT; } | sed -E 's/.*<(.*)>.*/\1/' |
      check_identity "git identity"
    ;;
  push)
    while read -r _ local_sha remote_ref _; do
      case "$local_sha" in *[!0]*) ;; *) continue ;; esac # deleting a branch sends nothing
      printf '%s\n' "$remote_ref" | add_text "branch name"
      scan_tag "$local_sha"
      scan_commits "$local_sha" --not --remotes
    done
    ;;
  unpushed) scan_commits HEAD --not --remotes ;;
  all)
    if [ "$(git rev-parse --is-shallow-repository 2>/dev/null)" = true ]; then
      echo "check-leaks: the full history is needed, but this clone is shallow" >&2; exit 2
    fi
    scan_commits HEAD
    ;;
  *) echo "usage: $0 staged|push|unpushed|all" >&2; exit 2 ;;
esac

report() { # line numbers on stdin, rule name
  while IFS= read -r n; do
    printf '%s\t%s\n' "$(sed -n "${n}p" "$tmp/where")" "$1" >> "$tmp/found"
  done
}

searched() { # succeeds on a match, fails on none, stops everything if grep itself broke
  local code=0; grep "$@" || code=$?
  if [ "$code" -gt 1 ]; then echo "check-leaks: a search failed" >&2; exit 2; fi
  return "$code"
}

rule() { # name, pattern, allowed matches, extra grep flag
  searched -aqE ${4:-} -e "$2" "$tmp/text" || return 0
  { grep -anoE ${4:-} -e "$2" "$tmp/text" || true; } |
    { if [ -n "${3:-}" ]; then grep -avE -e "$3" || true; else cat; fi; } |
    cut -d: -f1 | sort -un | report "$1"
}

rule "Anthropic key"      'sk-ant-[A-Za-z0-9_-]{16,}'
rule "OpenAI-style key"   'sk-(proj-)?[A-Za-z0-9_]{32,}'
rule "GitHub token"       '(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})'
rule "AWS key"            '(AKIA|ASIA)[0-9A-Z]{16}'
rule "Google key"         'AIza[0-9A-Za-z_-]{35}'
rule "Slack token"        'xox[abeprs]-[A-Za-z0-9-]{10,}'
rule "Stripe key"         '[sr]k_live_[A-Za-z0-9]{16,}'
rule "npm token"          'npm_[A-Za-z0-9]{36}'
rule "sign-in token"      'eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.'
rule "private key"        '-----BEGIN [A-Z ]*PRIVATE KEY'
rule "password in a URL"  "[a-z]+://[^/ :@\"'\`<>{}\$]+:[^/ @\"'\`<>{}\$]{3,}@[A-Za-z0-9.-]+" ':(postgres|test)@(localhost|127\.0\.0\.1)$'
placeholder='(example|placeholder|your[_-]|fake|dummy|xxxx|\.\.\.)'
rule "secret in code"     "(api[_-]?key|secret|token|passwd|password)[\"']?[[:space:]]*[:=][[:space:]]*[\"'][^\"'[:space:]\$<>{}]{12,}[\"']" "$placeholder" -i
rule "secret in settings" "^[[:space:]]*(export[[:space:]]+)?[A-Z0-9_]*(KEY|SECRET|TOKEN|PASSWORD)=[^[:space:]\$\"'<{(]{12,}" "$placeholder"
rule "email address"      '[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}' \
  '(@users\.noreply\.github\.com|:noreply@(github|anthropic)\.com|:git@github\.com|@([A-Za-z0-9-]+\.)*example\.(com|org|net)|\.(test|invalid|png|jpg|svg|webp)|@[0-9]+\.[0-9]+\.[0-9A-Za-z.+-]+)$'
rule "home folder path"   '/(Users|home)/[A-Za-z0-9._-]+' '/(Users|home)/(you|me|name|user|runner|node|Shared)$'

if [ -e "$terms" ]; then
  # Reading it fails loudly if it's there but can't be opened.
  tr -d '\r' < "$terms" > "$tmp/all-terms"
  grep -vE '^[[:space:]]*(#|$)' "$tmp/all-terms" > "$tmp/terms" || true
fi
if [ -s "$tmp/terms" ]; then
  { grep -anoiF -f "$tmp/terms" "$tmp/text" || true; } | cut -d: -f1 | sort -un | report "personal word from your private list"
  { cut -f2 "$tmp/files" | grep -aiF -f "$tmp/terms" || true; } | while IFS= read -r _; do
    printf '%s\t%s\n' "a file name" "personal word from your private list" >> "$tmp/found"; done
elif [ -z "${CI:-}" ]; then
  echo "check-leaks: warning: $terms is missing or empty, so names can't be checked" >&2
fi

while IFS="$(printf '\t')" read -r size shown; do
  file="$shown"; [ "$mode" = staged ] || file="${shown#* }" # after the commit it's in
  case "$file" in
    .env.example | */.env.example) ;;
    .env | .env.* | */.env | */.env.* | *.pem | *.key | *.p12 | *.pfx | *.keychain* | *id_rsa* | *id_ed25519* | \
    *credentials*.json | *.sqlite | *.sqlite3 | *.db | *.dump | *.sql.gz | *.log | *.har | \
    *settings.local.json | private/* | */private/* | backups/* | */backups/*)
      printf '%s\t%s\n' "$shown" "this kind of file must stay on the laptop" >> "$tmp/found" ;;
  esac
  if [ "$size" -gt "$max_bytes" ]; then
    printf '%s\t%s\n' "$shown" "over 1 MB, could be saved articles or a data dump" >> "$tmp/found"
  fi
done < "$tmp/files"

if [ -s "$tmp/found" ]; then
  echo "BLOCKED: this would put private data on GitHub." >&2
  sort -u "$tmp/found" | awk -F'\t' '{ printf "  %-45s %s\n", $1, $2 }' >&2
  echo "Remove it, then try again. If a real key was ever pushed, revoke it first: see SECURITY.md." >&2
  exit 1
fi
echo "check-leaks: nothing private found ($mode)"
