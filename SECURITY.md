# Security policy

yoji is open-source software, provided as is under the [Apache License 2.0](LICENSE), with no warranty and no promise of support.

## Report a vulnerability

Report security problems privately through GitHub: open the [Security tab of firecrawl/yoji](https://github.com/firecrawl/yoji/security) and choose **Report a vulnerability**, or go straight to the [report form](https://github.com/firecrawl/yoji/security/advisories/new). Only the maintainers can see the report. Don't open a public issue, discussion or pull request for a vulnerability.

Include what you found, how to reproduce it, its impact, and the version or commit you tested. If we fix it, the fix lands on `main` and in the next release, with a GitHub Security Advisory that credits you unless you'd rather not be named. Please keep the details private until then.

Problems in Firecrawl's hosted services (firecrawl.dev and its API) aren't covered here. Report those through [Firecrawl's vulnerability disclosure programme](https://www.firecrawl.dev/security).

We won't take legal action against good-faith research that follows this policy, stays on deployments and accounts you own, and doesn't touch other people's data.

## Supported versions

Only the latest release and the latest commit on `main` get fixes.

## Threat model

Each Convex deployment has a single owner: yoji is a personal app. The owner is the first yoji account made on the deployment, claimed with a one-time claim code that `pnpm run setup` prints. The deployment keeps only its SHA-256; it lasts an hour, and unless setup ran with `--no-confirm`, no session exists until the owner confirms the device in the setup terminal, comparing a check number the device also shows. Every signed-in device is told when another one signs in. There are no passwords: every other device signs in with a pairing code that a signed-in device shows, which works once, for 10 minutes, and dies after 5 wrong guesses (only a guess shaped like a code counts, so typos of another length and claim codes don't), and a new claim code gets the owner back in. Only a device's own sign-in can start pairing: the deployment asks for that session's refresh token, which the desktop app keeps in its main process and never hands a window, so a page that holds only the hour-long access token can't turn it into a new device's session. The Mac and phone apps hold the account's session, so anyone who can read it, or run code as your macOS user, can read and change everything in yoji. Developer ID builds keep it encrypted with the macOS Keychain, and other builds keep them in files only your user account can read. Tokens for connected accounts (Google Calendar, Slack, Asana and others) are stored in the deployment encrypted at rest with AES-256-GCM under `YOJI_ENCRYPTION_KEY`, which lives only in the deployment's environment. Everything that comes from an agent or from Slack (messages, cards, links and files) is untrusted input: yoji must never run it, never let it reach your session, and never take an action from it without you choosing to. Reports that break any of these boundaries are in scope. A local backend run with `YOJI_DEV_OPEN=1` turns the sign-in check off on purpose and is out of scope.
