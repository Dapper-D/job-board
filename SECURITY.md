# Security

The Job Hunt Kit handles personal data (your resume, applications and job search) and runs every day on your computer, so it's built to be safe by default. This page explains how, and how to report a problem.

## Reporting a problem

Please **don't** open a public issue for a security problem. Use GitHub's **Security → Report a vulnerability** (private advisory) on this repository, or contact the maintainer privately through their GitHub profile. Include steps to reproduce. You'll get a reply as soon as possible, and credit if you'd like it.

## How the kit protects you

**Your data stays on your computer**
- Everything is stored in the kit folder. The board server listens only on `127.0.0.1`, never on your network.
- On Mac and Linux, `config.json`, `.env`, `data/`, `documents/` and `logs/` are made readable only by you. On Windows, `config.json` and `.env` are limited to your account.

**The board can only be used by you**
- The board only opens from the **Job Board** shortcut. The shortcut gets a one-time launch code (valid 2 minutes, usable once). That code sets a private session cookie in your browser (HttpOnly, SameSite=Strict). The page never contains the secret token.
- Every request must come from the board itself: the right `Host` (stops DNS-rebinding), a same-origin check and a custom header. Other websites, including other apps on another `localhost` port, can't read or change anything.
- A strict Content Security Policy (a fresh nonce on every page load, no inline-script loophole, no outside connections) means text from a job posting can't run as code. All posting text is shown as plain text, and links open only if they're `https`.
- The page uses no outside resources: fonts and scripts are served by the kit itself.

**Job postings can't attack you or your network**
- Postings are fetched over `https` only, on every redirect. Links to private, local or cloud-metadata addresses are refused, and the connection is pinned to the address that was checked. Downloads are size- and time-limited.
- Posting text is treated as data. Your AI tool runs with no tools at all:
  - **Claude Code:** no tools and no MCP servers; web search only for "Research company".
  - **Codex:** read-only sandbox, ignoring your personal config and rules.
  - **Gemini CLI:** an admin-level policy blocks every tool, except Google search for research.
  So a posting can't make the AI read your files, run commands or send data to a website.
- Hidden instructions aimed at AI tools ("AI traps") are detected and flagged. Their phrases are kept out of anything written for you.

**Updates are signed**
- Updates come only from this repository's **Releases**. Each release archive is signed with the maintainer's Ed25519 key, and the matching public key is built into every kit (`app/kit.json`).
- The signature is checked **before** anything is unpacked or run. A hijacked GitHub account, a tampered download, a wrong version or an archive with links or unsafe paths is refused.
- The new version backs up the old files, and puts them back automatically if anything fails. Your data is never touched.

**Supply chain**
- Board packages install with `npm ci` from the committed `package-lock.json`, with exact versions, hash checks and no install scripts.
- career-ops is installed at a tested commit pinned in `app/kit.json`, never "whatever is on main today". Updates only move it forward to the next tested commit.
- The AI tools are the vendors' official npm packages, installed into the kit's own `tools` folder.

## The Chrome window the apply assistant opens

When you press Apply on a supported job board, B3spoken opens Google Chrome with a profile of its own, kept in B3spoken's data folder (on Windows, `%LOCALAPPDATA%\B3spoken\chrome-profile`). It is separate from your everyday Chrome, so it is empty the first time. It fills the application form and stops before Submit; you read the form and press Submit yourself.

- That profile accumulates what any browser profile does: cookies, saved sessions and logins for every employer site you sign in to inside it. Sign in to each employer once there, as you would anywhere. **Never use it for personal email, banking or anything else.**
- Close the B3spoken Chrome window when you have finished with an application. Chrome allows one window per profile, so the next application cannot open until the last one is closed.
- B3spoken drives that window over a private pipe where it can. If it cannot, it falls back to a local debugging port, which has no password and stays open for as long as the window does; the apply panel tells you when that has happened. Close the window as soon as you have submitted.
- To remove everything the profile holds, close the window and delete the `chrome-profile` folder. B3spoken makes a fresh one next time.

## What it can't protect against

- Anything already running as your user account (malware) can read your files. That's true of any app.
- The AI vendors (OpenAI, Anthropic, Google) receive the text sent to them, under your plan's terms.
- Always read a tailored resume or cover letter before sending it.

## For maintainers

- The release signing key exists only as the `RELEASE_SIGNING_KEY` secret of the repo's `release` environment, plus one backup in a password manager. No maintainer keeps it on a laptop, so a lost or stolen laptop can't sign updates.
- Signing runs only for `v*` tags, only after a required maintainer approval, with actions pinned to exact commits. Pull requests never get the secret.
- If the key is ever exposed:
  1. Run `node app/release.mjs keygen --github` and replace the secret.
  2. Commit the new public key and publish a release.
  3. Tell users to run `update-kit.ps1` / `update-kit.sh` once, since their kits only trust the old key.
- Keep two-factor sign-in on for everyone with write access, protect `main` and `v*` tags with rulesets, and require Code Owners review for the files in `.github/CODEOWNERS`.
