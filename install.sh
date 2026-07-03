#!/usr/bin/env bash
# VPNET — WireGuard manager installer
# Tested on Ubuntu 22.04 / 24.04 (AWS Lightsail/EC2)
set -euo pipefail

if [[ $EUID -ne 0 ]]; then
  echo "Run as root: sudo bash install.sh"
  exit 1
fi

# If this script is being run standalone (e.g. via curl | bash) without the
# rest of the repo alongside it, clone the repo first and re-run from there.
# Set VPNET_REPO to override if you're running a fork.
VPNET_REPO="${VPNET_REPO:-https://github.com/harxexe/vpnet.git}"
if [[ ! -d "$(dirname "$0")/server" || ! -d "$(dirname "$0")/public" ]]; then
  echo "== Fetching VPNET source =="
  apt-get update -y -qq && apt-get install -y -qq git >/dev/null
  rm -rf ~/vpnet
  git clone --depth 1 "$VPNET_REPO" ~/vpnet
  cd ~/vpnet
  exec bash install.sh
fi

echo "== VPNET installer =="
DETECTED_IP=$(curl -s -4 ifconfig.me || curl -s -4 icanhazip.com || echo "")
read -rp "Public IP of this VPS [${DETECTED_IP}]: " SERVER_IP
SERVER_IP=${SERVER_IP:-$DETECTED_IP}
if [[ -z "$SERVER_IP" ]]; then
  echo "Could not auto-detect a public IP and none was entered. Aborting."
  exit 1
fi

read -rp "WireGuard UDP port [51820]: " WG_PORT
WG_PORT=${WG_PORT:-51820}

read -rp "Web UI port behind nginx TLS [443]: " WEB_PORT
WEB_PORT=${WEB_PORT:-443}

read -rp "Client VPN subnet base (no trailing octet) [10.8.0]: " SUBNET
SUBNET=${SUBNET:-10.8.0}

while true; do
  read -rsp "Set an admin password for the web UI: " ADMIN_PASS
  echo
  read -rsp "Confirm password: " ADMIN_PASS2
  echo
  [[ "$ADMIN_PASS" == "$ADMIN_PASS2" && -n "$ADMIN_PASS" ]] && break
  echo "Passwords did not match or were empty — try again."
done

echo "== Installing packages =="
apt update -y
apt install -y wireguard wireguard-tools nginx nodejs npm ufw openssl jq

# Node 18+ check, install via nodesource if apt version is too old
NODE_MAJOR=$(node -v | sed 's/v//' | cut -d. -f1 || echo 0)
if [[ "$NODE_MAJOR" -lt 18 ]]; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt install -y nodejs
fi

echo "== Enabling IP forwarding =="
sed -i '/net.ipv4.ip_forward/d' /etc/sysctl.conf
echo "net.ipv4.ip_forward=1" >> /etc/sysctl.conf
sysctl -p

echo "== Generating WireGuard server keys =="
mkdir -p /etc/wireguard
umask 077
if [[ ! -f /etc/wireguard/server_private.key ]]; then
  wg genkey | tee /etc/wireguard/server_private.key | wg pubkey > /etc/wireguard/server_public.key
fi
SERVER_PRIV=$(cat /etc/wireguard/server_private.key)

# Detect default network interface for NAT
DEFAULT_IFACE=$(ip route | awk '/^default/ {print $5; exit}')

echo "== Writing /etc/wireguard/wg0.conf =="
if [[ ! -f /etc/wireguard/wg0.conf ]]; then
cat > /etc/wireguard/wg0.conf <<EOF
[Interface]
Address = ${SUBNET}.1/24
ListenPort = ${WG_PORT}
PrivateKey = ${SERVER_PRIV}
PostUp = iptables -A FORWARD -i wg0 -j ACCEPT; iptables -t nat -A POSTROUTING -o ${DEFAULT_IFACE} -j MASQUERADE
PostDown = iptables -D FORWARD -i wg0 -j ACCEPT; iptables -t nat -D POSTROUTING -o ${DEFAULT_IFACE} -j MASQUERADE
EOF
fi

echo "== Firewall (ufw) =="
ufw allow OpenSSH
ufw allow "${WG_PORT}/udp"
ufw allow "${WEB_PORT}/tcp"
ufw --force enable

echo "== Enabling WireGuard interface =="
systemctl enable wg-quick@wg0
systemctl restart wg-quick@wg0

echo "== Deploying app to /opt/vpnet =="
APP_DIR=/opt/vpnet
mkdir -p "$APP_DIR"
cp -r ./server ./public ./package.json "$APP_DIR"/
cd "$APP_DIR"
npm install --omit=dev

echo "== Generating secrets =="
SESSION_SECRET=$(openssl rand -hex 32)
PASS_HASH=$(node -e "console.log(require('bcryptjs').hashSync(process.argv[1], 12))" "$ADMIN_PASS")

cat > "$APP_DIR/.env" <<EOF
PORT=3000
SESSION_SECRET=${SESSION_SECRET}
ADMIN_PASSWORD_HASH=${PASS_HASH}
WG_INTERFACE=wg0
WG_PORT=${WG_PORT}
WG_ENDPOINT_IP=${SERVER_IP}
WG_SUBNET=${SUBNET}
WG_DNS=1.1.1.1
EOF
chmod 600 "$APP_DIR/.env"

echo "== Creating systemd service =="
cat > /etc/systemd/system/vpnet.service <<EOF
[Unit]
Description=VPNET - WireGuard manager web UI
After=network.target wg-quick@wg0.service

[Service]
Type=simple
WorkingDirectory=${APP_DIR}
ExecStart=/usr/bin/node ${APP_DIR}/server/server.js
Restart=on-failure
User=root
EnvironmentFile=${APP_DIR}/.env

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable vpnet
systemctl restart vpnet

echo "== Setting up nginx TLS reverse proxy (self-signed cert) =="
mkdir -p /etc/nginx/ssl
if [[ ! -f /etc/nginx/ssl/vpnet.crt ]]; then
  openssl req -x509 -nodes -days 825 -newkey rsa:2048 \
    -keyout /etc/nginx/ssl/vpnet.key \
    -out /etc/nginx/ssl/vpnet.crt \
    -subj "/CN=${SERVER_IP}"
fi

cat > /etc/nginx/sites-available/vpnet <<EOF
server {
    listen ${WEB_PORT} ssl;
    server_name ${SERVER_IP};

    ssl_certificate /etc/nginx/ssl/vpnet.crt;
    ssl_certificate_key /etc/nginx/ssl/vpnet.key;
    ssl_protocols TLSv1.2 TLSv1.3;

    add_header X-Frame-Options DENY;
    add_header X-Content-Type-Options nosniff;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-Proto https;
    }
}
EOF

ln -sf /etc/nginx/sites-available/vpnet /etc/nginx/sites-enabled/vpnet
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl restart nginx

echo ""
echo "======================================================"
echo " VPNET is live."
echo " URL:        https://${SERVER_IP}:${WEB_PORT}"
echo " (browser will warn about the self-signed cert —"
echo "  that's expected; proceed/accept the risk. See"
echo "  README for how to swap in a real cert if you"
echo "  later point a domain at this server.)"
echo " WireGuard port: ${WG_PORT}/udp"
echo "======================================================"
