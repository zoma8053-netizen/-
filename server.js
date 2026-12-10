import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { Address, Cell, contractAddress, loadStateInit } from '@ton/core';
import { TonClient } from '@ton/ton';
import { sha256, signVerify } from '@ton/crypto';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const BOT_TOKEN = (process.env.BOT_TOKEN || '').trim();
const EXPECTED_DOMAIN = (process.env.TON_PROOF_DOMAIN || '').trim().toLowerCase();
const JETTON_MASTER = (process.env.JETTON_MASTER || 'EQDn0ZOUpzMgwDvGoFFvCNoVTd7G5TzimqfBIEQDo1aZ0Cnw').trim();
const MAX_PROOF_AGE_SEC = 5 * 60;
const PAYLOAD_TTL_MS = 5 * 60 * 1000;
const DB_FILE = path.join(__dirname, 'users_db.json');

const client = new TonClient({
  endpoint: process.env.TON_RPC_ENDPOINT || 'https://toncenter.com/api/v2/jsonRPC',
  apiKey: process.env.TON_RPC_API_KEY || undefined
});

const pendingPayloads = new Map();

function readDb() {
  try {
    if (!fs.existsSync(DB_FILE)) return { users: {} };
    const raw = fs.readFileSync(DB_FILE, 'utf8').trim();
    const parsed = raw ? JSON.parse(raw) : {};
    return { users: parsed.users || {} };
  } catch {
    return { users: {} };
  }
}

function writeDb(db) {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf8');
}

function getOrCreateUser(userId, meta = {}) {
  const db = readDb();
  const key = String(userId || 'guest');
  const now = Date.now();

  if (!db.users[key]) {
    db.users[key] = {
      telegramUserId: userId || null,
      username: meta.username || null,
      firstName: meta.firstName || 'عضو',
      level: 1,
      ratePerHour: 0.08,
      balance: 0,
      lastClaimAt: now,
      completedTasks: [],
      wallet: null
    };
    writeDb(db);
  } else if (meta.username || meta.firstName) {
    db.users[key].username = meta.username || db.users[key].username;
    db.users[key].firstName = meta.firstName || db.users[key].firstName;
    writeDb(db);
  }

  return { db, key, user: db.users[key] };
}

function computePendingMining(user) {
  const now = Date.now();
  const elapsedHours = Math.max(0, (now - (user.lastClaimAt || now)) / (1000 * 60 * 60));
  return Number((elapsedHours * (user.ratePerHour || 0.08)).toFixed(4));
}

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of pendingPayloads.entries()) {
    if (v.expiresAt <= now) pendingPayloads.delete(k);
  }
}, 60 * 1000);

function verifyTelegramInitData(initData, botToken) {
  if (!initData || !botToken) return { valid: false, user: null };
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return { valid: false, user: null };

  params.delete('hash');
  const dataCheckString = Array.from(params.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');

  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const computedHash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

  const valid =
    computedHash.length === hash.length &&
    crypto.timingSafeEqual(Buffer.from(computedHash, 'hex'), Buffer.from(hash, 'hex'));

  if (!valid) return { valid: false, user: null };

  let user = null;
  if (params.get('user')) {
    try {
      user = JSON.parse(params.get('user'));
    } catch {
      user = null;
    }
  }
  return { valid: true, user };
}

function resolveUserId(body) {
  if (BOT_TOKEN && body?.initData) {
    const tg = verifyTelegramInitData(body.initData, BOT_TOKEN);
    if (tg.valid && tg.user?.id) {
      return { id: tg.user.id, username: tg.user.username, firstName: tg.user.first_name };
    }
  }
  if (body?.telegramUser?.id) {
    return {
      id: body.telegramUser.id,
      username: body.telegramUser.username,
      firstName: body.telegramUser.first_name
    };
  }
  return { id: 'guest', username: null, firstName: 'زائر' };
}

function extractPubKeyFromDataSlice(slice) {
  if (slice.remainingBits >= 32 + 32 + 256) {
    const copy = slice.clone();
    copy.skip(64);
    return copy.loadBuffer(32);
  }
  return null;
}

async function resolvePublicKey(addressStr, stateInitBase64) {
  const addr = Address.parse(addressStr);
  if (stateInitBase64) {
    const stateInitCell = Cell.fromBase64(stateInitBase64);
    const stateInit = loadStateInit(stateInitCell.beginParse());
    const computedAddr = contractAddress(addr.workChain, stateInit);
    if (computedAddr.equals(addr) && stateInit.data) {
      const pubKey = extractPubKeyFromDataSlice(stateInit.data.beginParse());
      if (pubKey) return pubKey;
    }
  }
  const res = await client.runMethod(addr, 'get_public_key');
  const pubKeyBigInt = res.stack.readBigNumber();
  return Buffer.from(pubKeyBigInt.toString(16).padStart(64, '0'), 'hex');
}

async function verifyTonProof(account, tonProof, reqHost) {
  const { timestamp, domain, signature, payload, state_init: stateInit } = tonProof || {};
  if (!timestamp || !signature || !payload) {
    return { ok: false, reason: 'بيانات التوقيع غير مكتملة' };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - Number(timestamp)) > MAX_PROOF_AGE_SEC) {
    return { ok: false, reason: 'انتهت صلاحية التوقيع' };
  }

  const domainStr = (typeof domain === 'string' ? domain : domain?.value || '')
    .split(':')[0]
    .trim()
    .toLowerCase();
  const expected = (EXPECTED_DOMAIN || (reqHost || '').split(':')[0] || '').trim().toLowerCase();

  if (!domainStr || domainStr !== expected) {
    return { ok: false, reason: `عدم تطابق النطاق (${domainStr} != ${expected})` };
  }

  const stored = pendingPayloads.get(payload);
  if (!stored || stored.expiresAt < Date.now()) {
    return { ok: false, reason: 'Payload غير صالح أو منتهي الصلاحية' };
  }
  pendingPayloads.delete(payload);

  const addr = Address.parse(account.address);
  const pubKey = await resolvePublicKey(account.address, stateInit || account.walletStateInit);

  const workchainBuf = Buffer.alloc(4);
  workchainBuf.writeInt32BE(addr.workChain, 0);

  const domainBuf = Buffer.from(domainStr, 'utf8');
  const domainLenBuf = Buffer.alloc(4);
  domainLenBuf.writeUInt32LE(domainBuf.length, 0);

  const tsBuf = Buffer.alloc(8);
  tsBuf.writeBigUInt64LE(BigInt(timestamp), 0);

  const payloadBuf = Buffer.from(payload, 'utf8');
  const payloadLenBuf = Buffer.alloc(4);
  payloadLenBuf.writeUInt32LE(payloadBuf.length, 0);

  const msg = Buffer.concat([
    Buffer.from('ton-proof-item-v2/'),
    workchainBuf,
    addr.hash,
    domainLenBuf,
    domainBuf,
    tsBuf,
    payloadLenBuf,
    payloadBuf
  ]);

  const msgHash = await sha256(msg);
  const finalHash = await sha256(
    Buffer.concat([Buffer.from([0xff, 0xff]), Buffer.from('ton-connect', 'utf8'), msgHash])
  );

  const sigBuf = Buffer.from(signature, 'base64');
  if (!signVerify(finalHash, sigBuf, pubKey)) {
    return { ok: false, reason: 'فشل التحقق الرياضي من التوقيع' };
  }

  return {
    ok: true,
    address: addr.toString({ bounceable: false, testOnly: account.chain === -3 })
  };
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
    name: process.env.APP_NAME || 'Miner & Wallet Mini App',
    iconUrl: process.env.APP_ICON_URL || `${baseUrl}/icon.png`
  });
});

app.post('/api/state', (req, res) => {
  const meta = resolveUserId(req.body);
  const { user } = getOrCreateUser(meta.id, meta);
  res.json({
    user: {
      ...user,
      pendingMining: computePendingMining(user)
    }
  });
});

app.post('/api/mining/claim', (req, res) => {
  const meta = resolveUserId(req.body);
  const { db, key, user } = getOrCreateUser(meta.id, meta);
  const claimed = computePendingMining(user);

  user.balance = Number(((user.balance || 0) + claimed).toFixed(4));
  user.lastClaimAt = Date.now();
  db.users[key] = user;
  writeDb(db);

  res.json({
    claimed,
    user: {
      ...user,
      pendingMining: 0
    }
  });
});

app.post('/api/tasks/complete', (req, res) => {
  const { taskId, reward } = req.body || {};
  if (!taskId) return res.status(400).json({ ok: false, error: 'معرف المهمة مطلوب' });

  const meta = resolveUserId(req.body);
  const { db, key, user } = getOrCreateUser(meta.id, meta);

  if (user.completedTasks.includes(taskId)) {
    return res.status(400).json({ ok: false, error: 'تم إتمام هذه المهمة مسبقاً' });
  }

  const amount = Number(reward) > 0 && Number(reward) <= 5 ? Number(reward) : 0.25;
  user.completedTasks.push(taskId);
  user.balance = Number(((user.balance || 0) + amount).toFixed(4));
  db.users[key] = user;
  writeDb(db);

  res.json({
    ok: true,
    reward: amount,
    user: {
      ...user,
      pendingMining: computePendingMining(user)
    }
  });
});

app.get('/api/jetton-balance', async (req, res) => {
  try {
    const owner = (req.query.owner || '').trim();
    if (!owner || !JETTON_MASTER) {
      return res.status(400).json({ ok: false, error: 'بيانات المحفظة غير مكتملة' });
    }

    const url = `https://tonapi.io/v2/accounts/${encodeURIComponent(owner)}/jettons/${encodeURIComponent(JETTON_MASTER)}`;
    const r = await fetch(url);
    if (!r.ok) return res.status(502).json({ ok: false, error: 'تعذر قراءة الرصيد' });

    const data = await r.json();
    const decimals = Number(data?.jetton?.decimals ?? 9);
    const rawBalance = BigInt(data?.balance || '0');
    const divisor = BigInt(10) ** BigInt(decimals);
    const whole = rawBalance / divisor;
    const frac = (rawBalance % divisor).toString().padStart(decimals, '0').slice(0, 4);

    res.json({
      ok: true,
      symbol: data?.jetton?.symbol || 'TOKEN',
      balance: `${whole}.${frac}`
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message || 'خطأ في قراءة الرصيد' });
  }
});

app.post('/api/ton-proof/payload', (req, res) => {
  const payload = crypto.randomBytes(24).toString('hex');
  pendingPayloads.set(payload, { expiresAt: Date.now() + PAYLOAD_TTL_MS });
  res.json({ payload });
});

app.post('/api/ton-proof/verify', async (req, res) => {
  try {
    const { account, tonProof, allowUnverifiedLink } = req.body || {};
    if (!account?.address) {
      return res.status(400).json({ verified: false, error: 'عنوان المحفظة مطلوب' });
    }

    const meta = resolveUserId(req.body);
    const { db, key, user } = getOrCreateUser(meta.id, meta);

    let finalAddress = '';
    let proofVerified = false;

    if (tonProof && tonProof.signature && tonProof.payload) {
      const check = await verifyTonProof(account, tonProof, req.get('host'));
      if (!check.ok) {
        return res.status(400).json({ verified: false, error: check.reason });
      }
      finalAddress = check.address;
      proofVerified = true;
    } else if (allowUnverifiedLink) {
      const parsed = Address.parse(account.address);
      finalAddress = parsed.toString({ bounceable: false, testOnly: account.chain === -3 });
    } else {
      return res.status(400).json({ verified: false, error: 'لم يتم إرسال توقيع TON Proof' });
    }

    user.wallet = {
      address: finalAddress,
      chain: account.chain ?? -239,
      proofVerified,
      linkedAt: new Date().toISOString()
    };

    db.users[key] = user;
    writeDb(db);

    return res.json({
      verified: true,
      wallet: user.wallet,
      user: {
        ...user,
        pendingMining: computePendingMining(user)
      }
    });
  } catch (err) {
    return res.status(500).json({ verified: false, error: err.message || 'خطأ في السيرفر' });
  }
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
