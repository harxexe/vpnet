const { execSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const WG_INTERFACE = process.env.WG_INTERFACE || 'wg0';
const WG_CONF_DIR = '/etc/wireguard';
const WG_CONF_PATH = path.join(WG_CONF_DIR, `${WG_INTERFACE}.conf`);
const DB_PATH = path.join(WG_CONF_DIR, 'wg-manager-clients.json');

const SERVER_PORT = process.env.WG_PORT || '51820';
const SERVER_ENDPOINT = process.env.WG_ENDPOINT_IP; // public IP of the VPS
const CLIENT_SUBNET = process.env.WG_SUBNET || '10.8.0'; // /24, server = .1
const DNS = process.env.WG_DNS || '1.1.1.1';

function sh(cmd) {
  return execSync(cmd, { encoding: 'utf8' });
}

function loadDB() {
  if (!fs.existsSync(DB_PATH)) return { clients: [] };
  return JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
}

function saveDB(db) {
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2), { mode: 0o600 });
}

function getServerPublicKey() {
  return sh(`cat ${WG_CONF_DIR}/server_public.key`).trim();
}

function nextAvailableIP(db) {
  const used = new Set(db.clients.map(c => c.ip));
  for (let i = 2; i < 255; i++) {
    const candidate = `${CLIENT_SUBNET}.${i}`;
    if (!used.has(candidate)) return candidate;
  }
  throw new Error('No available IP addresses in subnet');
}

function genKeypair() {
  const privateKey = sh('wg genkey').trim();
  const publicKey = sh(`echo "${privateKey}" | wg pubkey`).trim();
  return { privateKey, publicKey };
}

function genPresharedKey() {
  return sh('wg genpsk').trim();
}

function listClients() {
  const db = loadDB();
  return db.clients.map(({ privateKey, presharedKey, ...safe }) => safe);
}

function addClient(name) {
  const db = loadDB();
  if (db.clients.find(c => c.name === name)) {
    throw new Error('A client with that name already exists');
  }
  const ip = nextAvailableIP(db);
  const { privateKey, publicKey } = genKeypair();
  const presharedKey = genPresharedKey();

  const client = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
    name,
    ip,
    publicKey,
    privateKey,
    presharedKey,
    createdAt: new Date().toISOString(),
  };

  db.clients.push(client);
  saveDB(db);

  // wg's "preshared-key -" stdin shortcut is only supported by wg-quick/
  // setconf, not `wg set`, and this system's wg appears confined (likely
  // AppArmor) to /etc/wireguard/ — writing elsewhere (e.g. /tmp) gets a
  // permission error even as root. So write the temp key file inside
  // /etc/wireguard/ itself, where wg already has confirmed access.
  const pskFile = path.join(WG_CONF_DIR, `.psk-${client.id}.tmp`);
  fs.writeFileSync(pskFile, presharedKey + '\n', { mode: 0o600 });
  try {
    sh(`wg set ${WG_INTERFACE} peer ${publicKey} preshared-key ${pskFile} allowed-ips ${ip}/32`);
  } finally {
    fs.unlinkSync(pskFile);
  }
  persistToConf();

  return client;
}

function removeClient(id) {
  const db = loadDB();
  const client = db.clients.find(c => c.id === id);
  if (!client) throw new Error('Client not found');

  try {
    sh(`wg set ${WG_INTERFACE} peer ${client.publicKey} remove`);
  } catch (e) {
    // peer may already be gone; continue
  }

  db.clients = db.clients.filter(c => c.id !== id);
  saveDB(db);
  persistToConf();

  return true;
}

function getClientConfig(id) {
  const db = loadDB();
  const client = db.clients.find(c => c.id === id);
  if (!client) throw new Error('Client not found');

  const serverPub = getServerPublicKey();

  return `[Interface]
PrivateKey = ${client.privateKey}
Address = ${client.ip}/32
DNS = ${DNS}

[Peer]
PublicKey = ${serverPub}
PresharedKey = ${client.presharedKey}
Endpoint = ${SERVER_ENDPOINT}:${SERVER_PORT}
AllowedIPs = 0.0.0.0/0, ::/0
PersistentKeepalive = 25
`;
}

// Rewrites the wg0.conf peer sections from the DB so config survives reboot.
// Uses `wg-quick save`-style approach: keep [Interface] block, rebuild [Peer] blocks.
function persistToConf() {
  const db = loadDB();
  const raw = fs.readFileSync(WG_CONF_PATH, 'utf8');
  const interfaceBlockMatch = raw.match(/\[Interface\][\s\S]*?(?=\n\[Peer\]|$)/);
  const interfaceBlock = interfaceBlockMatch ? interfaceBlockMatch[0].trim() : raw.trim();

  let out = interfaceBlock + '\n';
  for (const c of db.clients) {
    out += `\n[Peer]\n# ${c.name}\nPublicKey = ${c.publicKey}\nPresharedKey = ${c.presharedKey}\nAllowedIPs = ${c.ip}/32\n`;
  }

  fs.writeFileSync(WG_CONF_PATH, out, { mode: 0o600 });
}

function getStatus() {
  try {
    const dump = sh(`wg show ${WG_INTERFACE} dump`);
    const lines = dump.trim().split('\n').slice(1); // skip interface line
    const peers = {};
    for (const line of lines) {
      const parts = line.split('\t');
      const [publicKey, , , , latestHandshake, rx, tx] = parts;
      peers[publicKey] = {
        latestHandshake: parseInt(latestHandshake, 10),
        rx: parseInt(rx, 10),
        tx: parseInt(tx, 10),
      };
    }
    return peers;
  } catch (e) {
    return {};
  }
}

module.exports = {
  listClients,
  addClient,
  removeClient,
  getClientConfig,
  getServerPublicKey,
  getStatus,
  SERVER_ENDPOINT,
  SERVER_PORT,
};
