import express from 'express';
import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { Address, Cell, contractAddress, loadStateInit } from '@ton/core';
import { TonClient, WalletContractV4 } from '@ton/ton';
import { sha256, signVerify } from '@ton/crypto';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json());

// خدمة ملفات الواجهة الأمامية (بما فيها public/index.html) من نفس السيرفر
app.use(express.static(path.join(__dirname, 'public')));

const BOT_TOKEN = process.env.BOT_TOKEN || '';
const EXPECTED_DOMAIN = process.env.TON_PROOF_DOMAIN || '';
const MAX_PROOF_AGE_SEC = 5 * 60;
const PAYLOAD_TTL_MS = 5 * 60 * 1000;

const client = new TonClient({
  endpoint: process.env.TON_RPC_ENDPOINT || 'https://toncenter.com/api/v2/jsonRPC',
  apiKey: process.env.TON_RPC_API_KEY || undefined
});

const pendingPayloads = new Map();
const verifiedWallets = new Map();

function cleanupExpiredPayloads() {
  const now = Date.now();
  for (const [key, item] of pendingPayloads.entries()) {
    if (item.expiresAt <= now) {
      pendingPayloads.delete(key);
    }
  }
}

setInterval(cleanupExpiredPayloads, 60 * 1000);

function verifyTelegramInitData(initData, botToken) {
  if (!initData || !botToken) {
    return { valid: false, user: null };
  }

  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) {
    return { valid: false, user: null };
  }

  params.delete('hash');
  const dataCheckString = Array.from(params.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');

  const secretKey = crypto
    .createHmac('sha256', 'WebAppData')
    .update(botToken)
    .digest();

  const computedHash = crypto
    .createHmac('sha256', secretKey)
    .update(dataCheckString)
    .digest('hex');

  const isValid =
    computedHash.length === hash.length &&
    crypto.timingSafeEqual(Buffer.from(computedHash, 'hex'), Buffer.from(hash, 'hex'));

  if (!isValid) {
    return { valid: false, user: null };
  }

  let user = null;
  const userRaw = params.get('user');
  if (userRaw) {
    try {
      user = JSON.parse(userRaw);
    } catch {
      user = null;
    }
  }

  return { valid: true, user };
}

async function resolvePublicKey(addressStr, stateInitBase64) {
  const addr = Address.parse(addressStr);

  if (stateInitBase64) {
    const stateInitCell = Cell.fromBase64(stateInitBase64);
    const stateInit = loadStateInit(stateInitCell.beginParse());

    if (stateInit.data) {
      const slice = stateInit.data.beginParse();
      if (slice.remainingBits >= 32 + 32 + 256) {
        slice.skip(64);
        const pubKeyBuf = slice.loadBuffer(32);
        const computedAddr = contractAddress(addr.workChain, stateInit);
        if (computedAddr.equals(addr)) {
          return pubKeyBuf;
        }
      }
    }
  }

  try {
    WalletContractV4.create({ workchain: addr.workChain, publicKey: Buffer.alloc(32) });
    const res = await client.runMethod(addr, 'get_public_key');
    const pubKeyBigInt = res.stack.readBigNumber();
    return Buffer.from(pubKeyBigInt.toString(16).padStart(64, '0'), 'hex');
  } catch {
    throw new Error('تعذر استخراج المفتاح العام للمحفظة');
  }
}

async function verifyTonProofSignature(account, tonProof, reqHost) {
  const {
    timestamp,
    domain: proofDomain,
    signature,
    payload,
    state_init: stateInit
  } = tonProof;

  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - Number(timestamp)) > MAX_PROOF_AGE_SEC) {
    return { ok: false, reason: 'انتهت صلاحية التوقيع' };
  }

  const expectedDomain = (EXPECTED_DOMAIN || reqHost || '').split(':')[0].toLowerCase();
  const domainValue = (typeof proofDomain === 'string' ? proofDomain : proofDomain?.value || '')
    .split(':')[0]
    .toLowerCase();

  if (!domainValue || domainValue !== expectedDomain) {
    return { ok: false, reason: 'النطاق (Domain) غير مطابق' };
  }

  const storedPayload = pendingPayloads.get(payload);
  if (!storedPayload || storedPayload.expiresAt < Date.now()) {
    return { ok: false, reason: 'Payload غير صالح أو منتهي الصلاحية' };
  }
  pendingPayloads.delete(payload);

  const addr = Address.parse(account.address);
  const pubKey = await resolvePublicKey(account.address, stateInit || account.walletStateInit);

  const tonProofPrefix = Buffer.from('ton-proof-item-v2/');
  const workchainBuf = Buffer.alloc(4);
  workchainBuf.writeInt32BE(addr.workChain, 0);

  const domainBuf = Buffer.from(domainValue, 'utf8');
  const domainLenBuf = Buffer.alloc(4);
  domainLenBuf.writeUInt32LE(domainBuf.length, 0);

  const timestampBuf = Buffer.alloc(8);
  timestampBuf.writeBigUInt64LE(BigInt(timestamp), 0);

  const payloadBuf = Buffer.from(payload, 'utf8');
  const payloadLenBuf = Buffer.alloc(4);
  payloadLenBuf.writeUInt32LE(payloadBuf.length, 0);

  const message = Buffer.concat([
    tonProofPrefix,
    workchainBuf,
    addr.hash,
    domainLenBuf,
    domainBuf,
    timestampBuf,
    payloadLenBuf,
    payloadBuf
  ]);

  const messageHash = await sha256(message);
  const finalHash = await sha256(
    Buffer.concat([Buffer.from([0xff, 0xff]), Buffer.from('ton-connect', 'utf8'), messageHash])
  );

  const sigBuffer = Buffer.from(signature, 'base64');
  const isSignatureValid = signVerify(finalHash, sigBuffer, pubKey);

  if (!isSignatureValid) {
    return { ok: false, reason: 'توقيع TON Proof غير صحيح' };
  }

  return { ok: true, address: addr.toString({ bounceable: false }) };
}

// تمرير الإعدادات العامة للواجهة تلقائياً من السيرفر
app.get('/api/config', (req, res) => {
  const host = req.get('host');
  const protocol = req.get('x-forwarded-proto') || req.protocol || 'https';
  const baseUrl = process.env.PUBLIC_BASE_URL || `${protocol}://${host}`;

  return res.json({
    manifestUrl: process.env.MANIFEST_URL || `${baseUrl}/tonconnect-manifest.json`,
    twaReturnUrl: process.env.TWA_RETURN_URL || ''
  });
});

// ملف تعريف التطبيق المطلوب لبروتوكول TON Connect
app.get('/tonconnect-manifest.json', (req, res) => {
  const host = req.get('host');
  const protocol = req.get('x-forwarded-proto') || req.protocol || 'https';
  const baseUrl = process.env.PUBLIC_BASE_URL || `${protocol}://${host}`;

  return res.json({
    url: baseUrl,
    name: process.env.APP_NAME || 'TON Wallet Connect',
    iconUrl: process.env.APP_ICON_URL || `${baseUrl}/icon.png`
  });
});

// 1. توليد payload مؤقت
app.post('/api/ton-proof/payload', (req, res) => {
  cleanupExpiredPayloads();
  const payload = crypto.randomBytes(24).toString('hex');

  pendingPayloads.set(payload, {
    createdAt: Date.now(),
    expiresAt: Date.now() + PAYLOAD_TTL_MS
  });

  return res.json({ payload });
});

// 2. التحقق من التوقيع وربط المحفظة بالعضو
app.post('/api/ton-proof/verify', async (req, res) => {
  try {
    const { initData, account, tonProof } = req.body;

    if (!account?.address || !tonProof?.signature || !tonProof?.payload) {
      return res.status(400).json({ verified: false, error: 'بيانات التحقق ناقصة' });
    }

    let telegramUserId = null;
    if (BOT_TOKEN) {
      const tgCheck = verifyTelegramInitData(initData, BOT_TOKEN);
      if (!tgCheck.valid || !tgCheck.user?.id) {
        return res.status(401).json({ verified: false, error: 'فشل التحقق من بيانات تليجرام' });
      }
      telegramUserId = tgCheck.user.id;
    }

    const proofResult = await verifyTonProofSignature(account, tonProof, req.get('host'));
    if (!proofResult.ok) {
      return res.status(400).json({ verified: false, error: proofResult.reason });
    }

    const record = {
      telegramUserId,
      walletAddress: proofResult.address,
      chain: account.chain,
      verifiedAt: new Date().toISOString()
    };

    if (telegramUserId) {
      verifiedWallets.set(telegramUserId, record);
    }

    return res.json({ verified: true, wallet: record });
  } catch (err) {
    console.error('TON Proof verification error:', err);
    return res.status(500).json({ verified: false, error: err.message || 'خطأ داخلي في الخادم' });
  }
});

// فتح index.html لأي مسار غير معروف للواجهة
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
