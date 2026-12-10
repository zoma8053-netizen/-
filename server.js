import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const JETTON_MASTER = (process.env.JETTON_MASTER || 'EQDn0ZOUpzMgwDvGoFFvCNoVTd7G5TzimqfBIEQDo1aZ0Cnw').trim();
const DB_FILE = path.join(__dirname, 'users_db.json');

function readDb() {
  try {
    if (!fs.existsSync(DB_FILE)) return { users: {} };
    const raw = fs.readFileSync(DB_FILE, 'utf8').trim();
    const data = raw ? JSON.parse(raw) : {};
    return { users: data.users || {} };
  } catch {
    return { users: {} };
  }
}

function writeDb(db) {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf8');
}

function getOrCreateUser(rawUser) {
  const db = readDb();
  const id = String(rawUser?.id || 'guest');
  const now = Date.now();

  if (!db.users[id]) {
    db.users[id] = {
      telegramUserId: rawUser?.id || null,
      username: rawUser?.username || null,
      firstName: rawUser?.first_name || 'عضو',
      level: 1,
      ratePerHour: 0.08,
      balance: 0,
      lastClaimAt: now,
      completedTasks: [],
      wallet: null
    };
    writeDb(db);
  } else if (rawUser?.username || rawUser?.first_name) {
    db.users[id].username = rawUser.username || db.users[id].username;
    db.users[id].firstName = rawUser.first_name || db.users[id].firstName;
    writeDb(db);
  }

  const user = db.users[id];
  const elapsedHours = Math.max(0, (now - (user.lastClaimAt || now)) / 3600000);
  const pendingMining = Number((elapsedHours * (user.ratePerHour || 0.08)).toFixed(4));

  return { db, id, user, pendingMining };
}

app.get('/api/config', (req, res) => {
  const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
  const host = req.get('host');
  const baseUrl = (process.env.PUBLIC_BASE_URL || `${proto}://${host}`).replace(/\/+$/, '');
  res.json({
    manifestUrl: `${baseUrl}/tonconnect-manifest.json`,
    twaReturnUrl: process.env.TWA_RETURN_URL || ''
  });
});

app.get('/tonconnect-manifest.json', (req, res) => {
  const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
  const host = req.get('host');
  const baseUrl = (process.env.PUBLIC_BASE_URL || `${proto}://${host}`).replace(/\/+$/, '');
  res.json({
    url: baseUrl,
    name: process.env.APP_NAME || 'Mini App',
    iconUrl: process.env.APP_ICON_URL || `${baseUrl}/icon.png`
  });
});

app.post('/api/state', (req, res) => {
  const { user, pendingMining } = getOrCreateUser(req.body?.telegramUser);
  res.json({ ok: true, user: { ...user, pendingMining } });
});

app.post('/api/mining/claim', (req, res) => {
  const { db, id, user, pendingMining } = getOrCreateUser(req.body?.telegramUser);
  user.balance = Number(((user.balance || 0) + pendingMining).toFixed(4));
  user.lastClaimAt = Date.now();
  db.users[id] = user;
  writeDb(db);
  res.json({ ok: true, claimed: pendingMining, user: { ...user, pendingMining: 0 } });
});

app.post('/api/tasks/complete', (req, res) => {
  const { taskId, reward, telegramUser } = req.body || {};
  if (!taskId) return res.status(400).json({ ok: false, error: 'معرف المهمة مطلوب' });

  const { db, id, user, pendingMining } = getOrCreateUser(telegramUser);
  if (user.completedTasks.includes(taskId)) {
    return res.status(400).json({ ok: false, error: 'المهمة مكتملة بالفعل' });
  }

  const amount = Number(reward) > 0 && Number(reward) <= 5 ? Number(reward) : 0.25;
  user.completedTasks.push(taskId);
  user.balance = Number(((user.balance || 0) + amount).toFixed(4));
  db.users[id] = user;
  writeDb(db);

  res.json({ ok: true, reward: amount, user: { ...user, pendingMining } });
});

app.post('/api/wallet/link', (req, res) => {
  const { telegramUser, account } = req.body || {};
  if (!account?.address) {
    return res.status(400).json({ ok: false, error: 'عنوان المحفظة مطلوب' });
  }

  const { db, id, user, pendingMining } = getOrCreateUser(telegramUser);
  user.wallet = {
    address: account.address,
    chain: account.chain ?? -239,
    linkedAt: new Date().toISOString()
  };
  db.users[id] = user;
  writeDb(db);

  res.json({ ok: true, wallet: user.wallet, user: { ...user, pendingMining } });
});

app.get('/api/jetton-balance', async (req, res) => {
  try {
    const owner = (req.query.owner || '').trim();
    if (!owner || !JETTON_MASTER) {
      return res.status(400).json({ ok: false, error: 'العنوان مطلوب' });
    }

    const url = `https://tonapi.io/v2/accounts/${encodeURIComponent(owner)}/jettons/${encodeURIComponent(JETTON_MASTER)}`;
    const r = await fetch(url);
    if (!r.ok) return res.status(502).json({ ok: false, error: 'تعذر قراءة الرصيد' });

    const data = await r.json();
    const decimals = Number(data?.jetton?.decimals ?? 9);
    const raw = BigInt(data?.balance || '0');
    const div = BigInt(10) ** BigInt(decimals);
    const whole = raw / div;
    const frac = (raw % div).toString().padStart(decimals, '0').slice(0, 4);

    res.json({
      ok: true,
      symbol: data?.jetton?.symbol || 'TOKEN',
      balance: `${whole}.${frac}`
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message || 'خطأ في السيرفر' });
  }
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
