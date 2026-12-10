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
const MAX_PROOF_AGE_SEC = 5 * 60;
const PAYLOAD_TTL_MS = 5 * 60 * 1000;
const DB_FILE = path.join(__dirname, 'wallets.json');

const client = new TonClient({
  endpoint: process.env.TON_RPC_ENDPOINT || 'https://toncenter.com/api/v2/jsonRPC',
  apiKey: process.env.TON_RPC_API_KEY || undefined
});

const pendingPayloads = new Map();

function readDb() {
  try {
    if (!fs.existsSync(DB_FILE)) return {};
    const raw = fs.readFileSync(DB_FILE, 'utf8').trim();
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeDb(data) {
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), 'utf8');
}

function saveUserWallet(record) {
  const db = readDb();
  const key = record.telegramUserId ? `tg_${record.telegramUserId}` : `addr_${record.walletAddress}`;
  db[key] = record;
  writeDb(db);
  return record;
}

function getUserWallet(telegramUserId) {
  if (!telegramUserId) return null;
  const db = readDb();
  return db[`tg_${telegramUserId}`] || null;
}

setInterval(() => {
  const now = Date.now();
  for (const [key, item] of pendingPayloads.entries()) {
    if (item.expiresAt <= now) pendingPayloads.delete(key);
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

function resolveTelegramUser(initData, fallbackUser) {
  if (BOT_TOKEN && initData) {
    const check = verifyTelegramInitData(initData, BOT_TOKEN);
    if (check.valid && check.user?.id) {
      return { verifiedByBotToken: true, user: check.user };
    }
  }
  if (fallbackUser?.id) {
    return { verifiedByBotToken: false, user: fallbackUser };
  }
  return { verifiedByBotToken: false, user: null };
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
  const valid = signVerify(finalHash, sigBuf, pubKey);

  if (!valid) {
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
    name: process.env.APP_NAME || 'Telegram TON Wallet Connect',
    iconUrl: process.env.APP_ICON_URL || `${baseUrl}/icon.png`
  });
});

app.get('/api/wallet/:telegramId', (req, res) => {
  const record = getUserWallet(req.params.telegramId);
  if (!record) {
    return res.status(404).json({ linked: false, error: 'لا توجد محفظة مربوطة لهذا العضو' });
  }
  return res.json({ linked: true, wallet: record });
});

app.post('/api/ton-proof/payload', (req, res) => {
  const payload = crypto.randomBytes(24).toString('hex');
  pendingPayloads.set(payload, { expiresAt: Date.now() + PAYLOAD_TTL_MS });
  res.json({ payload });
});

app.post('/api/ton-proof/verify', async (req, res) => {
  try {
    const { initData, telegramUser, account, tonProof, allowUnverifiedLink } = req.body || {};
    if (!account?.address) {
      return res.status(400).json({ verified: false, error: 'عنوان المحفظة مطلوب' });
    }

    const { verifiedByBotToken, user } = resolveTelegramUser(initData, telegramUser);

    if (BOT_TOKEN && initData && !verifiedByBotToken) {
      return res.status(401).json({ verified: false, error: 'فشل التحقق من initData الخاص بتليجرام' });
    }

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
      return res.status(400).json({ verified: false, error: 'لم يتم إرسال توقيع TON Proof من المحفظة' });
    }

    const record = {
      telegramUserId: user?.id || null,
      username: user?.username || null,
      firstName: user?.first_name || null,
      walletAddress: finalAddress,
      chain: account.chain ?? -239,
      proofVerified,
      verifiedByBotToken,
      updatedAt: new Date().toISOString()
    };

    saveUserWallet(record);

    return res.json({
      verified: true,
      wallet: record
    });
  } catch (err) {
    return res.status(500).json({ verified: false, error: err.message || 'خطأ داخلي في السيرفر' });
  }
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
