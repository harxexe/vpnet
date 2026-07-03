# VPNET

A minimal, fast, self-hosted web UI for managing WireGuard VPN clients on your
own VPS. Add a device, get a QR code or downloadable `.conf` file, revoke
access with one click — no third-party service ever touches your keys.

Built for people who want `wg-easy`-style convenience but prefer a small,
readable, single-purpose codebase they can actually audit (no build step, no
framework, plain JS front and back).

## Features

- Password-protected dashboard — bcrypt-hashed password, secure sessions, rate-limited login
- Add / remove WireGuard peers live, no interface restart required
- QR code for the mobile app, `.conf` download for desktop/router
- Live status per client — online/offline, last handshake, data transferred
- Config changes persist across reboots
- The Node app binds to `127.0.0.1` only — nginx is the sole public entry point, terminating TLS
- Zero dependencies beyond Express, bcrypt, and the WireGuard CLI tools already on your box

## Requirements

- A VPS or dedicated server running **Ubuntu 22.04 or 24.04** (the installer
  uses `apt`; see [Contributing](CONTRIBUTING.md) if you want to add support
  for other distros)
- Root/sudo access
- A public IPv4 address
- Node.js 18+ (the installer will install it for you if missing)

## Quick start

**One-command install** — SSH into your VPS and paste:

```bash
sudo bash <(curl -fsSL https://raw.githubusercontent.com/harxexe/vpnet/main/install.sh)
```

That downloads VPNET, asks a few questions, and sets everything up — WireGuard,
Node.js, nginx, firewall rules, systemd service, self-signed TLS cert.

Prefer to review the code first, or want more detail on every step (including
what to do in your cloud provider's firewall console)? See the full
**[Installation Guide](INSTALL.md)**.

<details>
<summary>Manual install (clone first)</summary>

```bash
git clone https://github.com/harxexe/vpnet.git
cd vpnet
sudo bash install.sh
```

</details>

The installer will ask for:
- Your VPS public IP (auto-detected as a default)
- WireGuard UDP port (default `51820`)
- Web UI port (default `443`)
- A VPN client subnet base (default `10.8.0`)
- **An admin password for the dashboard** — this is the only thing standing
  between the internet and your VPN, so pick something strong

It installs WireGuard, Node.js, and nginx; enables IP forwarding and NAT;
generates your server keys; deploys the app to `/opt/vpnet` as a systemd
service; and puts nginx in front of it with a self-signed TLS certificate.

Then open `https://<your-server-ip>` — your browser will warn about the
self-signed cert on first visit (expected, since there's no domain pointed at
a bare IP yet). Click through, log in, and add your first device.

## Using a domain name + real SSL certificate

If you point a domain at your server, swap the self-signed cert for a free
Let's Encrypt one:

```bash
sudo ufw allow 80/tcp   # required for Let's Encrypt's HTTP validation
sudo sed -i 's/server_name <your-ip>;/server_name <your-ip> yourdomain.com;/' /etc/nginx/sites-available/vpnet
sudo nginx -t && sudo systemctl restart nginx
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d yourdomain.com
```

Also open **TCP 80** in your cloud provider's firewall/security group (in
addition to 443 and your WireGuard UDP port) — this is commonly the actual
blocker even after the OS-level firewall is configured correctly.

**Note:** your WireGuard *client* configs use the server's IP address as the
VPN endpoint by default, not the domain — that's fine and doesn't need to
change. The domain + SSL cert is only for securing the web dashboard.

## Cloud firewall / security group checklist

The installer configures `ufw` on the OS, but most cloud providers (AWS, GCP,
DigitalOcean, etc.) have a *separate* firewall layer that blocks traffic
regardless of the OS config. Make sure these are open at that layer too:

| Port | Protocol | Purpose |
|---|---|---|
| Your web UI port (default 443) | TCP | Dashboard access |
| 80 | TCP | Only needed if issuing a Let's Encrypt cert |
| Your WireGuard port (default 51820) | UDP | Actual VPN traffic — clients can't connect without this |
| 22 | TCP | SSH (make sure you don't lock yourself out) |

## Adding a client

1. Log in with your admin password.
2. Type a device name → **Add client**.
3. Click **QR** to scan into the WireGuard mobile app, or **.conf** to
   download the file for desktop/router use.
4. **Remove** revokes access immediately — the peer is dropped from the live
   interface, not just deleted from a list.

## Security notes

- The Node app only listens on `127.0.0.1:3000`; nginx (TLS) is the sole
  public entry point.
- Login is rate-limited (8 attempts / 15 min) and sessions use HTTP-only,
  secure, `SameSite=strict` cookies.
- Client **private keys are stored on disk** at
  `/etc/wireguard/wg-manager-clients.json` (root-only, mode `600`) so the UI
  can re-serve a config/QR later if you lose it. If you'd rather the server
  never retain private keys after first download (generate-once, then only
  revoke/re-add), that's a straightforward code change in
  `server/wireguard.js` — see [SECURITY.md](SECURITY.md) for details.
- Consider restricting dashboard access further via your cloud firewall
  (allow port 443 only from your own IP) if you don't need to manage clients
  from arbitrary locations.
- Keep the VPS patched: `sudo apt update && sudo apt upgrade`.
- See [SECURITY.md](SECURITY.md) for the vulnerability reporting process.

## Troubleshooting

A few non-obvious issues came up during real-world deployment — documenting
them here since they're likely to bite other users too.

**`Command failed: wg set ... preshared-key <(echo "...") ... /bin/sh: 1: Syntax error: "(" unexpected`**
Node's `execSync` runs commands through `/bin/sh` (dash on Ubuntu), which
doesn't support bash's `<(...)` process substitution. The shipped code avoids
this entirely by writing the key to a file instead of piping it inline.

**`wg set ... preshared-key <file> ... fopen: Permission denied`** (even as root)
Some hardened setups (notably AppArmor profiles that ship with
`wireguard-tools` on newer Ubuntu) confine the `wg` binary to only read/write
inside `/etc/wireguard/`. Writing a temp file to `/tmp` — even as root — gets
denied. The fix is to write the temporary preshared-key file *inside*
`/etc/wireguard/` instead, which is what `server/wireguard.js` does.

**`wg set ... preshared-key - ... fopen: No such file or directory`**
`wg`'s `-` shortcut for "read from stdin" is supported by `wg-quick`/`setconf`
config parsing, but **not** by `wg set`'s `preshared-key` argument on all
versions — it gets treated as a literal filename. Use a real file path.

**Certbot: `DNS problem: SERVFAIL looking up A for yourdomain.com`**
This means the domain's authoritative nameservers aren't answering at all —
not a propagation delay. Check `dig NS yourdomain.com`. Usually the fix is at
your registrar: either point DNS management to their own default nameservers
and add the A record there, or (if using Cloudflare/similar) make sure the
registrar's nameservers are actually switched over to point at them.

**`sed: can't read /etc/sysctl.conf: No such file or directory`**
Some minimal Ubuntu cloud images don't ship this file by default. Fix:
`touch /etc/sysctl.conf` and re-run `install.sh` — it's safe to re-run, it
skips steps that already succeeded (like key generation).

**Dashboard unreachable after a clean install**
Almost always the cloud provider's firewall/security group, not the app or
`ufw` — see the checklist above.

## Architecture

```
Browser (WireGuard app / dashboard)
        │  HTTPS
        ▼
     nginx (TLS termination, reverse proxy)
        │  HTTP, 127.0.0.1 only
        ▼
  Node/Express app (server/server.js)
        │  child_process → wg CLI
        ▼
   WireGuard kernel module (wg0 interface)
```

- `server/server.js` — Express app: auth, sessions, rate limiting, API routes
- `server/wireguard.js` — all `wg` CLI interaction: add/remove peers, generate
  configs, read live status
- `public/` — vanilla HTML/CSS/JS dashboard, no build step
- `install.sh` — one-shot Ubuntu installer: WireGuard, Node, nginx, systemd
  service, firewall rules, self-signed cert

## Updating

```bash
git pull
sudo cp -r server public /opt/vpnet/
sudo systemctl restart vpnet
```

(Static frontend files under `public/` don't strictly need a restart —
Express serves them fresh on every request — but restarting is harmless and
covers backend changes too.)

## Uninstall

```bash
sudo systemctl disable --now vpnet wg-quick@wg0
sudo rm -rf /opt/vpnet /etc/wireguard/wg0.conf /etc/nginx/sites-enabled/vpnet
```

Your WireGuard server/client keys remain in `/etc/wireguard/` unless you
remove that directory too — back it up first if you might want it again.

## Credits

Built by [👁️ Harx](https://github.com/harxexe).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Bug reports, distro support, and
feature PRs are all welcome.

## License

MIT — see [LICENSE](LICENSE).
