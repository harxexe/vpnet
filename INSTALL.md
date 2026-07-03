# Installing VPNET

A complete, beginner-friendly walkthrough — no prior WireGuard or Linux admin
experience assumed. Takes about 5 minutes.

## What you need before you start

- A VPS with **Ubuntu 22.04 or 24.04** (AWS, DigitalOcean, Hetzner, Linode,
  Lightsail — any of these work)
- Root or `sudo` access to it, via SSH
- Its public IP address (you'll usually see this in your cloud provider's dashboard)

That's it. VPNET installs everything else itself — WireGuard, Node.js, nginx.

## Option A — one-command install (easiest)

SSH into your VPS, then paste this single line:

```bash
sudo bash <(curl -fsSL https://raw.githubusercontent.com/harxexe/vpnet/main/install.sh)
```

That's the entire install. It downloads VPNET, asks you a few questions, and
sets everything up. Skip to [After the installer finishes](#after-the-installer-finishes) below.

*(Replace `harxexe/vpnet` with wherever you forked/renamed the repo if it's not
the original.)*

## Option B — clone first, then install

If you'd rather review the code before running it (recommended if you're
security-conscious, which you should be for anything touching your VPN):

**1. SSH into your VPS**
```bash
ssh root@your-server-ip
```
(Use whatever your actual SSH user is — `ubuntu` on stock Ubuntu AMIs, then
prefix commands with `sudo`.)

**2. Get the code**
```bash
git clone https://github.com/harxexe/vpnet.git
cd vpnet
```
No `git`? Install it first: `sudo apt install -y git`

**3. Run the installer**
```bash
sudo bash install.sh
```

## What the installer asks you

| Prompt | What to enter |
|---|---|
| Public IP of this VPS | Press Enter to accept the auto-detected value (usually correct) |
| WireGuard UDP port | Press Enter for the default (`51820`), unless you have a reason to change it |
| Web UI port | Press Enter for the default (`443`) |
| Client VPN subnet base | Press Enter for the default (`10.8.0`) |
| Admin password | **Type a real, strong password** — this is what protects your dashboard and your VPN. Don't skip this. |

It then installs everything (takes 1–2 minutes) and prints a URL at the end.

## After the installer finishes

**1. Open your firewall in the cloud console** — this is the one step outside
the VPS itself, and the most common thing people forget. In your cloud
provider's dashboard (Security Group on AWS, Firewall on DigitalOcean/GCP,
etc.), allow inbound traffic on:
- **TCP 443** (or whatever web port you chose) — for the dashboard
- **UDP 51820** (or whatever WireGuard port you chose) — for actual VPN connections

**2. Open the dashboard** — visit `https://your-server-ip` in a browser.
Your browser will show a security warning the first time — this is expected
(the certificate is self-signed since there's no domain yet). Click
**Advanced → Proceed anyway**. Your connection is still fully encrypted;
the warning just means the certificate isn't from a public authority.

**3. Log in** with the admin password you set during install.

**4. Add your first device** — type a name, click **Add client**, then click
**QR** to scan it into the WireGuard mobile app (search "WireGuard" on the
App Store or Play Store), or download the `.conf` file for desktop.

**5. Confirm it works** — toggle the tunnel on in the WireGuard app, then on
your VPS run:
```bash
wg show wg0
```
Look for a `latest handshake:` line with a recent time — that confirms
traffic is actually flowing.

## Something not working?

Check the [Troubleshooting section in the README](README.md#troubleshooting)
first — it covers the specific issues that came up during real deployments
(shell quirks, AppArmor restrictions, DNS setup, firewall gotchas). If you're
still stuck, [open an issue](../../issues) with:
- Your Ubuntu version (`lsb_release -a`)
- The exact command you ran and its full output
- What you expected to happen vs. what happened

## Want a real SSL certificate instead of the self-signed one?

Once you have a domain pointed at your server, see the
[domain + SSL section in the README](README.md#using-a-domain-name--real-ssl-certificate).
