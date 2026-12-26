# Security

This repo is public. Keys, personal data and saved articles never go in it.

## Set up on a new clone

1. Run `pnpm install --frozen-lockfile`. It also turns on the hooks that check every commit and push.
2. Set `git config user.email` to your GitHub noreply address. Commits with any other address are refused.
3. List your own name, email addresses and anything else private in `~/.config/techly/private-terms`, one per line. That file stays outside the repo. For words that aren't in the English alphabet, add each spelling in capitals and small letters.

Never check out a stranger's branch or pull request on this laptop. The hooks are part of the repo, so their version would run straight away. Read it on GitHub instead.

## If a key leaks

1. **Revoke it first**, at the service that issued it. Deleting the commit isn't enough: assume it was copied.
2. Create a new key and check the service's usage page for calls you didn't make.
3. Then clean up the repo, and add the missed pattern to `scripts/check-leaks.sh` with a test.

## Threats and protections

"Active" works today. A task number means it's required before that task counts as done.

| Threat | Protection | Status |
|---|---|---|
| A key or personal data is committed | Hooks check every commit and push, including commit messages, file names and deleted lines | Active |
| The hooks are skipped | GitHub refuses known key formats, and a required check scans the full history | Active |
| Commits publish a real name or email | Only GitHub's private address is accepted as the author | Active |
| Reading habits, labels or articles become public | They stay in the local database and a separate private repo; dumps and logs are refused here | Active, T05 |
| The Claude key is stolen or overused | Kept in the macOS Keychain, never in a file or the browser; its own workspace with a spending limit | T04 |
| An article contains instructions for Claude | Article text is passed as data; the calls that read it have no tools; answers must match a fixed shape and quote the source | T16 |
| An article or feed contains harmful code | Shown as plain text only; links must be http or https; strict content security policy | T19 |
| A pasted URL points at this laptop or home network | The fetcher refuses private addresses, checks every redirect, and limits size and time | T11 |
| Another website or device calls the app | Listens on 127.0.0.1 only and rejects requests with the wrong Host or Origin | T19 |
| Someone else reads the database | Postgres accepts connections from this laptop only, with a password; the disk is encrypted | Active |
| A harmful package or action | Lockfile, no install scripts by default, a waiting period for new releases, actions pinned to exact versions, Dependabot alerts | Active |
| A stranger's pull request or issue | Never merged automatically, runs with no secrets, and Claude doesn't act on issues written by others | T08 |
| "Copy details for Claude" or logs reveal too much | Codes, scores and versions only; tested against the same leak rules | T22 |
| The phone version is open to the internet | Sign-in, HTTPS and a security review first | T36 |

The leak check recognises known patterns and the words you list. It can't recognise every kind of personal information, so new kinds of data need a new rule.
