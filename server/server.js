require('dotenv').config();
const express = require('express');
const session = require('express-session');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const QRCode = require('qrcode');
const path = require('path');

const wg = require('./wireguard');

const app = express();
const PORT = process.env.PORT || 3000;

if (!process.env.SESSION_SECRET || !process.env.ADMIN_PASSWORD_HASH) {
  console.error('Missing SESSION_SECRET or ADMIN_PASSWORD_HASH in .env — run setup first.');
  process.exit(1);
}

app.set('trust proxy', 1); // running behind nginx
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

app.use(
  session({
    name: 'wgm.sid',
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: true, // requires HTTPS (nginx terminates TLS)
      sameSite: 'strict',
      maxAge: 1000 * 60 * 60 * 8, // 8 hours
    },
  })
);

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 8,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Try again later.' },
});

const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
});

function requireAuth(req, res, next) {
  if (req.session && req.session.authed) return next();
  return res.status(401).json({ error: 'Not authenticated' });
}

// ---- Auth routes ----
app.post('/api/login', loginLimiter, async (req, res) => {
  const { password } = req.body || {};
  if (!password) return res.status(400).json({ error: 'Password required' });

  const ok = await bcrypt.compare(password, process.env.ADMIN_PASSWORD_HASH);
  if (!ok) return res.status(401).json({ error: 'Invalid password' });

  req.session.authed = true;
  req.session.regenerate ? null : null;
  res.json({ ok: true });
});

app.post('/api/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

app.get('/api/session', (req, res) => {
  res.json({ authed: !!(req.session && req.session.authed) });
});

// ---- Client management routes (protected) ----
app.use('/api/clients', requireAuth, apiLimiter);
app.use('/api/status', requireAuth, apiLimiter);

app.get('/api/clients', (req, res) => {
  try {
    const clients = wg.listClients();
    const status = wg.getStatus();
    const enriched = clients.map(c => ({
      ...c,
      online: status[c.publicKey]
        ? Date.now() / 1000 - status[c.publicKey].latestHandshake < 180
        : false,
      lastHandshake: status[c.publicKey]?.latestHandshake || 0,
      rx: status[c.publicKey]?.rx || 0,
      tx: status[c.publicKey]?.tx || 0,
    }));
    res.json({ clients: enriched, serverPublicKey: wg.getServerPublicKey() });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/clients', (req, res) => {
  const { name } = req.body || {};
  if (!name || !/^[a-zA-Z0-9_\- ]{1,32}$/.test(name)) {
    return res.status(400).json({ error: 'Invalid client name (1-32 chars, alphanumeric/-/_)' });
  }
  try {
    const client = wg.addClient(name.trim());
    const { privateKey, presharedKey, ...safe } = client;
    res.json({ client: safe });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.delete('/api/clients/:id', (req, res) => {
  try {
    wg.removeClient(req.params.id);
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.get('/api/clients/:id/config', requireAuth, (req, res) => {
  try {
    const config = wg.getClientConfig(req.params.id);
    const clients = wg.listClients();
    const client = clients.find(c => c.id === req.params.id);
    res.setHeader('Content-Disposition', `attachment; filename="${client.name}.conf"`);
    res.setHeader('Content-Type', 'text/plain');
    res.send(config);
  } catch (e) {
    res.status(404).json({ error: e.message });
  }
});

app.get('/api/clients/:id/qr', requireAuth, async (req, res) => {
  try {
    const config = wg.getClientConfig(req.params.id);
    res.setHeader('Content-Type', 'image/png');
    const buffer = await QRCode.toBuffer(config, { width: 400, margin: 1 });
    res.send(buffer);
  } catch (e) {
    res.status(404).json({ error: e.message });
  }
});

app.listen(PORT, '127.0.0.1', () => {
  console.log(`wg-manager listening on 127.0.0.1:${PORT}`);
});
