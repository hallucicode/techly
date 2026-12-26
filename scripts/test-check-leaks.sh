#!/usr/bin/env bash
# Proves check-leaks.sh blocks what it should and lets normal work through.
# Fake secrets are assembled at run time, so none appear in this file.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
unset GIT_DIR GIT_INDEX_FILE GIT_WORK_TREE
export HOME="$tmp/home" GIT_CONFIG_NOSYSTEM=1 TECHLY_PRIVATE_TERMS="$tmp/terms" CI=
mkdir -p "$HOME"; echo "Zaphod" > "$tmp/terms"
r32="$(printf 'a1B2%.0s' 1 2 3 4 5 6 7 8)"; at='@'
mkdir "$tmp/results"

new_repo() { # each case gets its own folder, so cases can run side by side
  local d="$tmp/case-$1"; mkdir "$d"
  git init -q --bare "$d/remote"; git init -q "$d/repo"; cd "$d/repo"
  git config user.name tester; git config user.email "1+tester${at}users.noreply.github.com"
  git remote add origin "$d/remote"
  mkdir scripts; cp "$root/scripts/check-leaks.sh" scripts/; cp -R "$root/.githooks" .
  git config core.hooksPath .githooks
}
# Run a command and say what happened. "blocked" needs the real message, so a crash can't pass as a block.
outcome() {
  if out="$("$@" 2>&1)"; then echo allowed
  elif grep -q '^BLOCKED:' <<< "$out"; then echo blocked
  else echo "crashed: $out"; fi
}
result() { # name, wanted, got
  if [ "$2" = "$3" ]; then echo "ok    $1"; else echo "FAIL  $1 (wanted $2, got $3)"; fi > "$tmp/results/$1"
}
commit_case() { # name, wanted, file, text
  new_repo "$1"; mkdir -p "$(dirname "$3")"; printf '%s\n' "$4" > "$3"; git add -f "$3"
  result "$1" "$2" "$(outcome git commit -qm "Add file")"
  # The value must never be printed: the logs are public.
  if [ "$2" = blocked ] && [ "${5:-}" != name-only ]; then
    # No pipe into grep -q: it stops reading early, and pipefail would turn a match into "hidden".
    out="$(git commit -qm "Add file" 2>&1 | tr -d '\000' || true)"
    if grep -qaF -- "$4" <<< "$out"; then got=shown; else got=hidden; fi
    result "$1, value kept out of the log" hidden "$got"
  fi
}
real_email() { new_repo "$1"; git config user.email "real.person${at}mail.com"; echo hi > a; git add a
  result "$1" blocked "$(outcome git commit -qm x)"; }
big_file() { new_repo "$1"; head -c 1100000 /dev/zero | tr '\0' 'x' > big.txt; git add big.txt
  result "$1" blocked "$(outcome git commit -qm x)"; }
# A key added and then deleted is still in the history, so the push must be blocked.
deleted_key() { new_repo "$1"; echo "gh""p_$r32" > a; git add a; git commit -q --no-verify -m one
  git rm -q a; git commit -q --no-verify -m two
  result "$1" blocked "$(outcome git push -q origin HEAD:refs/heads/x)"
  result "$1, GitHub check" blocked "$(outcome scripts/check-leaks.sh all)"; }
message_word() { new_repo "$1"; echo hi > a; git add a; git commit -q -m "for Zaphod" 2>/dev/null
  result "$1" blocked "$(outcome git push -q origin HEAD:refs/heads/x)"; }
# Any refusal will do here: these are failures, not leaks.
refusal() { if [ "$(outcome "$@")" = allowed ]; then echo allowed; else echo refused; fi; }
bytes_case() { new_repo "$1"; printf "$2" > a.bin; git add a.bin
  result "$1" blocked "$(outcome git commit -qm x)"; }
colour() { new_repo "$1"; git config color.diff always; echo "gh""p_$r32" > a; git add a
  result "$1" blocked "$(outcome git commit -qm x)"; }
tag_message() { new_repo "$1"; echo hi > a; git add a; git commit -qm x 2>/dev/null
  git tag -a v1 -m "for Zaphod"; git push -q origin HEAD:refs/heads/x 2>/dev/null
  result "$1" blocked "$(outcome git push -q origin v1)"; }
nested_tag() { new_repo "$1"; echo hi > a; git add a; git commit -qm x 2>/dev/null
  git tag -a inner -m "for Zaphod"; git tag -a outer -m "fine" inner; git push -q origin HEAD:refs/heads/x 2>/dev/null
  result "$1" blocked "$(outcome git push -q origin outer)"; }
file_tag() { new_repo "$1"; git tag v1 "$(echo "gh""p_$r32" | git hash-object -w --stdin)"
  result "$1" refused "$(refusal git push -q origin v1)"; }
grep_fails() { new_repo "$1"; mkdir ../bin; printf '#!/bin/sh\nexit 2\n' > ../bin/grep; chmod +x ../bin/grep; echo hi > a; git add a
  local got; if PATH="$PWD/../bin:$PATH" scripts/check-leaks.sh staged > /dev/null 2>&1; then got=allowed; else got=refused; fi
  result "$1" refused "$got"; }
name_with_space() { new_repo "$1"; echo "gh""p_$r32" > "a b.txt"; git add .
  local out got=lost; out="$(scripts/check-leaks.sh staged 2>&1 || true)"
  if grep -qE 'a b\.txt:1 +GitHub token' <<< "$out"; then got=named; fi
  result "$1" named "$got"; }
git_fails() { new_repo "$1"; echo hi > a; git add a; git commit -qm x 2>/dev/null
  no_such_commit() { echo "refs/heads/x $(printf 'a%.0s' {1..40}) refs/heads/x 0" | scripts/check-leaks.sh push; }
  result "$1, unknown commit" refused "$(refusal no_such_commit)"
  mv .git gone; result "$1, no repo" refused "$(GIT_CEILING_DIRECTORIES="$tmp" refusal scripts/check-leaks.sh all)"; }
word_list() { # name, wanted, list, its permissions
  new_repo "$1"; printf "$3" > ../terms; chmod "$4" ../terms; echo "made for zaphod" > a; git add a
  result "$1" "$2" "$(TECHLY_PRIVATE_TERMS="$PWD/../terms" refusal git commit -qm x)"; }
unpushed() { new_repo "$1"; echo "gh""p_$r32" > a; git add a; git commit -q --no-verify -m x
  result "$1" blocked "$(outcome scripts/check-leaks.sh unpushed)"; }
normal_push() { new_repo "$1"; echo hi > a; git add a; git commit -q -m "Add greeting" 2>/dev/null
  result "$1" allowed "$(outcome git push -q origin HEAD:refs/heads/x)"; }

commit_case "Anthropic key"            blocked a.ts   "const k = 'sk-""ant-api03-$r32'" &
commit_case "GitHub token"             blocked a.ts   "gh""p_$r32" &
commit_case "AWS key"                  blocked a.ts   "AK""IAABCDEFGHIJKLMNOP" &
commit_case "private key"              blocked a.txt  "-----BEGIN RSA PRIV""ATE KEY-----" &
commit_case "database password in URL" blocked a.ts   "postgres://me:hunter22${at}db.host.io/x" &
commit_case "secret in code"           blocked a.ts   "const api""Key = 'q8w7e6r5t4y3u2i1'" &
commit_case "secret in settings file"  blocked a.sh   "MY_TO""KEN=q8w7e6r5t4y3u2i1" &
commit_case "email address"            blocked a.md   "write to someone${at}mail.com" &
commit_case "home folder path"         blocked a.md   "/Us""ers/arthur/news" &
commit_case "private word"             blocked a.md   "made for zaphod" &
commit_case "private word in file name" blocked zaphod.md "hello" name-only &
wait
commit_case "key hidden in a binary"   blocked a.bin  "$(printf '\001\002')gh""p_$r32" &
commit_case "dotenv file"              blocked .env   "A=1" name-only &
commit_case "database dump"            blocked x.dump "x" name-only &
commit_case "normal code"              allowed a.ts   "const apiKey = process.env.ANTHROPIC_API_KEY" &
commit_case "sample env file"          allowed .env.example "ANTHROPIC_API_KEY=" &
commit_case "package versions and noreply" allowed a.md "@types/node${at}24.0.0-rc.abc noreply${at}anthropic.com a${at}example.com logo${at}2x.png" &
real_email   "real email as commit author" &
big_file     "file over 1 MB" &
deleted_key  "key deleted in a later commit" &
message_word "private word in a commit message" &
normal_push  "normal push" &
wait
commit_case "OpenAI-style key"         blocked a.ts   "sk""-$r32" &
commit_case "Google key"               blocked a.ts   "AI""za${r32}abc" &
commit_case "Slack token"              blocked a.ts   "xo""xb-1234567890-abc" &
commit_case "Stripe key"               blocked a.ts   "sk""_live_$r32" &
commit_case "npm token"                blocked a.ts   "np""m_${r32}abcd" &
commit_case "sign-in token"            blocked a.ts   "ey""J$r32.ey""J$r32.x" &
commit_case "odd file name"            blocked 'a "b".dump' "x" name-only &
commit_case "file name with a tab"     blocked "$(printf 'a\tb.dump')" "x" name-only &
bytes_case   "key after an empty byte" "a\\000gh""p_$r32\\n" &
bytes_case   "key in UTF-16 text"      "$(printf %s "gh""p_$r32" | sed 's/./&\\000/g')" &
wait
colour       "key, with coloured diffs turned on" &
tag_message  "private word in a tag message" &
git_fails    "git fails" &
nested_tag   "private word in a tag of a tag" &
file_tag     "tag that points at a file" &
grep_fails   "a search fails" &
name_with_space "rule is shown for a file name with a space" &
unpushed     "key in a commit that skipped the hook" &
word_list    "private word, list with Windows line endings" refused 'Zaphod\r\n' 600 &
word_list    "private word, list can't be read" refused 'Zaphod\n' 000 &
wait

cat "$tmp"/results/*
total="$(cat "$tmp"/results/* | wc -l | tr -d ' ')"; fails="$(cat "$tmp"/results/* | grep -vc '^ok' || true)"
echo "$total checks, $fails failed"
# A case that dies early writes no result, so the count is checked too.
[ "$fails" = 0 ] && [ "$total" = 61 ]
