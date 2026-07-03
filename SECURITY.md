# Security policy

VPNET manages VPN access to a server — please report vulnerabilities responsibly.

## Reporting a vulnerability

Do **not** open a public GitHub issue for security vulnerabilities. Instead, use
GitHub's private [Security Advisories](../../security/advisories/new) feature
for this repository, or email the maintainer directly if listed on the repo.

Please include:
- A description of the vulnerability and its impact
- Steps to reproduce
- Affected version/commit

We'll acknowledge reports within a few days and aim to ship a fix promptly for
anything that could expose private keys, bypass authentication, or allow
unauthorized peer creation/removal.

## Scope

In scope:
- Authentication/session handling (`server/server.js`)
- Peer management and shell command construction (`server/wireguard.js`)
- Anything that could leak WireGuard private keys or the admin password hash

Out of scope:
- Vulnerabilities requiring root/physical access to the VPS itself
- Issues in third-party dependencies (report those upstream, but flag here too
  if VPNET's usage makes it exploitable)

## Design notes for reviewers

- The web app binds to `127.0.0.1` only; nginx is the sole public entry point.
- Client private keys are stored on disk at `/etc/wireguard/wg-manager-clients.json`
  (root-only, mode `600`) so the UI can re-serve configs/QR codes later. This is
  a deliberate trade-off — see the README's Security section for the alternative
  (never persist private keys) if you'd rather harden this for your fork.
- Shell commands in `wireguard.js` interpolate values into `child_process.execSync`
  strings. Client names are validated against `^[a-zA-Z0-9_\- ]{1,32}$` server-side
  before ever reaching a shell command — if you extend the input surface, keep
  that validation in place or switch to `execFile`/argument arrays.
