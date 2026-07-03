# Contributing to VPNET

Thanks for considering a contribution — this started as a personal VPS tool and
is now open for anyone self-hosting WireGuard to use or improve.

## Ways to help

- **Bug reports** — open an issue with your OS/distro, `wg --version`, and the
  exact error. Several early bugs were shell/AppArmor quirks specific to certain
  Ubuntu setups (see the Troubleshooting section in the README) — new distros or
  hardened configs may surface more.
- **Distro support** — `install.sh` currently targets Debian/Ubuntu (`apt`).
  PRs adding Amazon Linux/RHEL (`dnf`/`yum`) or Alpine support are welcome.
- **Features** — client bandwidth limits, multi-admin accounts, IPv6 support,
  audit logging, dark/light theme toggle, etc.
- **Docs** — clearer setup steps, more troubleshooting entries, translations.

## Development setup

```bash
git clone https://github.com/<your-fork>/vpnet.git
cd vpnet
npm install
cp .env.example .env   # fill in SESSION_SECRET, ADMIN_PASSWORD_HASH, etc.
```

The app expects to run on a Linux host with WireGuard tools (`wg`, `wg-quick`)
installed and a `wg0` interface already configured (see `install.sh` for the
reference setup) — there isn't currently a mock/dev mode that runs without a
real WireGuard interface. If you're developing UI-only changes, you can run
against a real test VM or container with WireGuard installed.

```bash
npm start   # runs server/server.js on the configured PORT
```

## Code style

- No build step / no framework — vanilla JS on both client and server, kept
  intentionally simple so it's auditable.
- Server-side input validation stays in `server/server.js`; shell-command
  construction stays isolated in `server/wireguard.js`.
- Match the existing formatting (2-space indent, semicolons, single quotes).

## Pull requests

- Keep PRs focused — one feature/fix per PR.
- Run `node --check` on any JS files you touch before opening the PR.
- Describe what you tested and on what OS/distro.

## Reporting security issues

Please don't open public issues for vulnerabilities — see [SECURITY.md](SECURITY.md).
