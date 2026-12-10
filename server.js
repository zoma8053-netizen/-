const express = require('express');

const app = express();
const PORT = process.env.PORT || 3000;

// غيّر هذه القيم إلى بيانات مشروعك الحقيقية على HTTPS
const PUBLIC_URL = process.env.PUBLIC_URL || 'https://YOUR-HOST-URL.com';
const ICON_URL = process.env.ICON_URL || `${PUBLIC_URL}/debo-icon.png`;
const TWA_RETURN_URL = process.env.TWA_RETURN_URL || 'https://t.me/Debo66bot/Debo';
const UPGRADE_RECEIVER_ADDRESS =
  process.env.UPGRADE_RECEIVER_ADDRESS || 'UQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAM9c';

app.use(express.json());

// تخزين مؤقت في الذاكرة (استبدله بقاعدة بيانات مثل SQLite/PostgreSQL في الإنتاج)
const usersStore = new Map();

function getUserKey(telegramUser) {
  if (telegramUser?.id) return String(telegramUser.id);
  return 'guest_user';
}

function getOrCreateUser(telegramUser) {
  const key = getUserKey(telegramUser);
  if (!usersStore.has(key)) {
    usersStore.set(key, {
      id: key,
      firstName: telegramUser?.first_name || 'عضو',
      balance: 0,
      pendingMining: 0,
      ratePerHour: 0.08,
      level: 1,
      completedTasks: [],
      wallet: null
    });
  }
  const user = usersStore.get(key);
  if (telegramUser?.first_name) {
    user.firstName = telegramUser.first_name;
  }
  return user;
}

// 1) تقديم ملف tonconnect-manifest.json تلقائياً
app.get('/tonconnect-manifest.json', (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.json({
    url: PUBLIC_URL,
    name: 'Debo',
    iconUrl: ICON_URL,
    termsOfUseUrl: `${PUBLIC_URL}/terms`,
    privacyPolicyUrl: `${PUBLIC_URL}/privacy`
  });
});

// 2) تقديم إعدادات التطبيق للواجهة الأمامية
app.get('/api/config', (req, res) => {
  res.json({
    manifestUrl: `${PUBLIC_URL}/tonconnect-manifest.json`,
    twaReturnUrl: TWA_RETURN_URL,
    upgradeReceiverAddress: UPGRADE_RECEIVER_ADDRESS
  });
});

// 3) مسارات حالة المستخدم والمهام والترقية والمحفظة
app.post('/api/state', (req, res) => {
  const user = getOrCreateUser(req.body?.telegramUser);
  res.json({ ok: true, user });
});

app.post('/api/mining/claim', (req, res) => {
  const user = getOrCreateUser(req.body?.telegramUser);
  const claimed = Number((Number(user.pendingMining) || 0).toFixed(4));
  user.balance = Number((Number(user.balance) + claimed).toFixed(4));
  user.pendingMining = 0;
  res.json({ ok: true, claimed, user });
});

app.post('/api/mining/upgrade', (req, res) => {
  const user = getOrCreateUser(req.body?.telegramUser);
  const { boc, amountTon } = req.body || {};
  if (!boc) {
    return res.status(400).json({ ok: false, error: 'بيانات المعاملة غير مكتملة' });
  }
  user.level = Number(user.level || 1) + 1;
  user.ratePerHour = Number((Number(user.ratePerHour || 0.08) + 0.08).toFixed(2));
  res.json({ ok: true, amountTon: amountTon || 0.5, user });
});

app.post('/api/tasks/complete', (req, res) => {
  const user = getOrCreateUser(req.body?.telegramUser);
  const { taskId, reward } = req.body || {};
  if (!taskId) {
    return res.status(400).json({ ok: false, error: 'معرف المهمة مطلوب' });
  }
  if (!user.completedTasks.includes(taskId)) {
    user.completedTasks.push(taskId);
    const bonus = Number(reward) || 0;
    user.balance = Number((Number(user.balance) + bonus).toFixed(4));
  }
  res.json({ ok: true, user });
});

app.post('/api/wallet/link', (req, res) => {
  const user = getOrCreateUser(req.body?.telegramUser);
  user.wallet = req.body?.account || null;
  res.json({ ok: true, user });
});

app.get('/api/jetton-balance', (req, res) => {
  res.json({ ok: true, balance: '0.0000', symbol: 'DEBO' });
});

// 4) تقديم واجهة المستخدم المجمعة (HTML + CSS + JS)
app.get('/', (req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(`<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <title>Debo — التعدين التلقائي والمهام والمحفظة</title>
  <script src="https://telegram.org/js/telegram-web-app.js"></script>
  <script src="https://unpkg.com/@tonconnect/ui@latest/dist/tonconnect-ui.min.js"></script>
  <style>
    :root {
      --bg-black: #040406;
      --bg-gloss:
        radial-gradient(ellipse 85% 45% at 50% -8%, rgba(255, 214, 102, 0.24), rgba(180, 130, 28, 0.08) 45%, transparent 75%),
        radial-gradient(circle at 85% 25%, rgba(229, 184, 75, 0.09), transparent 45%),
        linear-gradient(180deg, #09090d 0%, #040406 60%, #020203 100%);
      --surface: linear-gradient(155deg, rgba(34, 31, 24, 0.88) 0%, rgba(14, 14, 18, 0.95) 48%, rgba(8, 8, 11, 0.98) 100%);
      --surface-elev: linear-gradient(165deg, rgba(52, 43, 20, 0.52) 0%, rgba(18, 17, 22, 0.94) 42%, rgba(7, 7, 10, 0.99) 100%);
      --gold-1: #fff6cc;
      --gold-2: #f0c456;
      --gold-3: #c78d1c;
      --gold-4: #6e4806;
      --text: #fbf8f1;
      --muted: #ada590;
      --border: rgba(240, 196, 86, 0.22);
      --border-strong: rgba(255, 222, 128, 0.52);
      --ok: #34d399;
      --danger: #f87171;
    }

    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
      font-family: system-ui, -apple-system, "Segoe UI", Tahoma, sans-serif;
      -webkit-tap-highlight-color: transparent;
    }

    body {
      min-height: 100vh;
      background-color: var(--bg-black);
      background-image: var(--bg-gloss);
      background-attachment: fixed;
      color: var(--text);
      padding-bottom: 94px;
      overflow-x: hidden;
    }

    .gold-text {
      background: linear-gradient(135deg, #ffffff 0%, var(--gold-1) 25%, var(--gold-2) 60%, var(--gold-3) 100%);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
    }

    .tabular {
      font-variant-numeric: tabular-nums;
    }

    .app {
      max-width: 460px;
      margin: 0 auto;
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }

    .top-bar {
      position: relative;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      background: var(--surface);
      backdrop-filter: blur(16px);
      border: 1px solid var(--border);
      border-radius: 20px;
      padding: 11px 14px;
      box-shadow:
        0 14px 34px rgba(0, 0, 0, 0.78),
        0 0 24px rgba(240, 196, 86, 0.06),
        inset 0 1px 0 rgba(255, 246, 204, 0.22);
    }

    .user-meta {
      display: flex;
      align-items: center;
      gap: 11px;
      min-width: 0;
    }

    .avatar-ring {
      width: 42px;
      height: 42px;
      flex-shrink: 0;
      border-radius: 15px;
      background: radial-gradient(circle at 30% 25%, rgba(255, 235, 165, 0.28), rgba(14, 14, 18, 0.96) 72%);
      border: 1px solid var(--border-strong);
      display: grid;
      place-items: center;
      box-shadow: 0 0 20px rgba(240, 196, 86, 0.2), inset 0 1px 1px rgba(255, 255, 255, 0.25);
    }

    .u-name {
      font-weight: 800;
      font-size: 0.95rem;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .u-sub {
      font-size: 0.75rem;
      color: var(--muted);
      margin-top: 2px;
    }

    .wallet-chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
      background: linear-gradient(135deg, rgba(240, 196, 86, 0.16), rgba(18, 16, 12, 0.9));
      border: 1px solid var(--border-strong);
      padding: 7px 12px;
      border-radius: 999px;
      font-size: 0.77rem;
      font-weight: 700;
      color: var(--gold-1);
      direction: ltr;
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 246, 204, 0.2);
      cursor: pointer;
    }

    .wallet-chip.connected {
      border-color: rgba(52, 211, 153, 0.45);
      box-shadow: 0 0 16px rgba(52, 211, 153, 0.14);
    }

    .mining-card {
      position: relative;
      overflow: hidden;
      background: var(--surface-elev);
      backdrop-filter: blur(20px);
      border: 1px solid var(--border-strong);
      border-radius: 26px;
      padding: 22px 18px 20px;
      box-shadow:
        0 24px 55px rgba(0, 0, 0, 0.9),
        0 0 42px rgba(229, 184, 75, 0.11),
        inset 0 1px 0 rgba(255, 246, 204, 0.32);
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 15px;
    }

    .mining-card::before {
      content: "";
      position: absolute;
      top: -20%;
      left: -120%;
      width: 75%;
      height: 140%;
      background: linear-gradient(
        105deg,
        transparent 20%,
        rgba(255, 246, 204, 0.03) 42%,
        rgba(255, 232, 145, 0.13) 50%,
        rgba(255, 246, 204, 0.03) 58%,
        transparent 80%
      );
      transform: skewX(-18deg);
      animation: sheen 6.5s ease-in-out infinite;
      pointer-events: none;
    }

    @keyframes sheen {
      0%, 68% { left: -120%; }
      100% { left: 160%; }
    }

    .bal-label {
      font-size: 0.82rem;
      color: var(--muted);
      letter-spacing: 0.4px;
    }

    .bal-value {
      font-size: 2.35rem;
      font-weight: 900;
      direction: ltr;
      line-height: 1.08;
      filter: drop-shadow(0 4px 20px rgba(240, 196, 86, 0.28));
    }

    .meter-wrap {
      position: relative;
      width: 174px;
      height: 174px;
      display: grid;
      place-items: center;
      margin: 2px 0;
    }

    .meter-wrap::after {
      content: "";
      position: absolute;
      inset: 14px;
      border-radius: 50%;
      background: radial-gradient(circle, rgba(240, 196, 86, 0.14) 0%, transparent 72%);
      pointer-events: none;
    }

    .meter-svg {
      width: 174px;
      height: 174px;
      transform: rotate(-90deg);
      filter: drop-shadow(0 0 16px rgba(240, 196, 86, 0.32));
    }

    .meter-track {
      fill: none;
      stroke: rgba(255, 246, 204, 0.08);
      stroke-width: 9.5;
    }

    .meter-progress {
      fill: none;
      stroke: url(#goldGrad);
      stroke-width: 9.5;
      stroke-linecap: round;
      stroke-dasharray: 427.25;
      stroke-dashoffset: 427.25;
      transition: stroke-dashoffset 0.25s linear;
    }

    .meter-center {
      position: relative;
      z-index: 2;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
    }

    .live-badge {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 0.69rem;
      font-weight: 800;
      color: var(--gold-1);
      background: linear-gradient(135deg, rgba(240, 196, 86, 0.2), rgba(110, 72, 6, 0.25));
      border: 1px solid var(--border-strong);
      padding: 3px 9px;
      border-radius: 999px;
    }

    .pulse-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--gold-1);
      box-shadow: 0 0 10px var(--gold-2);
      animation: pulse 1.3s infinite ease-in-out;
    }

    @keyframes pulse {
      0%, 100% { transform: scale(0.88); opacity: 0.65; }
      50% { transform: scale(1.3); opacity: 1; }
    }

    .pending-amount {
      font-size: 1.24rem;
      font-weight: 900;
      color: var(--gold-1);
      direction: ltr;
    }

    .cycle-timer {
      font-size: 0.73rem;
      color: var(--muted);
      direction: ltr;
    }

    .bar-meter {
      width: 100%;
      background: rgba(4, 4, 6, 0.65);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 11px 13px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      box-shadow: inset 0 1px 4px rgba(0, 0, 0, 0.75);
    }

    .bar-head {
      display: flex;
      justify-content: space-between;
      font-size: 0.77rem;
      color: var(--muted);
    }

    .bar-track {
      width: 100%;
      height: 8px;
      background: rgba(255, 255, 255, 0.06);
      border-radius: 999px;
      overflow: hidden;
    }

    .bar-fill {
      height: 100%;
      width: 0%;
      border-radius: 999px;
      background: linear-gradient(90deg, var(--gold-4), var(--gold-3), var(--gold-2), var(--gold-1));
      box-shadow: 0 0 14px rgba(240, 196, 86, 0.55);
      transition: width 0.25s linear;
    }

    .btn-gold {
      position: relative;
      overflow: hidden;
      width: 100%;
      padding: 14px 16px;
      border: 1px solid rgba(255, 248, 214, 0.65);
      border-radius: 16px;
      background: linear-gradient(135deg, #fff0b3 0%, #ecc04d 38%, #c78d1c 78%, #8f610a 100%);
      color: #090702;
      font-weight: 900;
      font-size: 0.96rem;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      box-shadow:
        0 12px 28px rgba(214, 158, 46, 0.34),
        0 0 22px rgba(255, 224, 130, 0.16),
        inset 0 1.5px 0 rgba(255, 255, 255, 0.75);
      transition: transform 0.14s ease, filter 0.14s ease, box-shadow 0.14s ease;
    }

    .btn-gold:active {
      transform: scale(0.982);
      filter: brightness(0.96);
    }

    .btn-gold:disabled {
      opacity: 0.65;
      cursor: wait;
    }

    .upgrade-box {
      width: 100%;
      background: rgba(0, 0, 0, 0.42);
      border: 1px solid var(--border);
      border-radius: 18px;
      padding: 13px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .upgrade-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      font-size: 0.82rem;
    }

    .upgrade-title {
      font-weight: 800;
      color: var(--gold-1);
    }

    .upgrade-cost {
      font-weight: 800;
      color: var(--gold-2);
      direction: ltr;
    }

    .btn-tg-wallet {
      width: 100%;
      padding: 12px 15px;
      border-radius: 15px;
      border: 1px solid var(--border-strong);
      background: linear-gradient(145deg, rgba(240, 196, 86, 0.18), rgba(18, 16, 12, 0.94));
      color: var(--gold-1);
      font-weight: 800;
      font-size: 0.88rem;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      box-shadow: 0 8px 22px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(255, 246, 204, 0.25);
      transition: transform 0.14s ease, border-color 0.14s ease;
    }

    .btn-tg-wallet:active {
      transform: scale(0.985);
    }

    .btn-disconnect {
      width: 100%;
      padding: 10px 14px;
      border-radius: 13px;
      border: 1px solid rgba(248, 113, 113, 0.35);
      background: rgba(248, 113, 113, 0.08);
      color: var(--danger);
      font-weight: 700;
      font-size: 0.82rem;
      cursor: pointer;
    }

    .section-hdr {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 1rem;
      font-weight: 800;
      color: var(--gold-1);
    }

    .panel {
      background: var(--surface);
      backdrop-filter: blur(16px);
      border: 1px solid var(--border);
      border-radius: 22px;
      padding: 17px;
      box-shadow:
        0 16px 38px rgba(0, 0, 0, 0.82),
        inset 0 1px 0 rgba(255, 246, 204, 0.18);
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .wallet-actions-box {
      display: flex;
      flex-direction: column;
      gap: 10px;
      background: rgba(0, 0, 0, 0.38);
      border: 1px solid var(--border);
      border-radius: 18px;
      padding: 13px;
    }

    .tc-slot {
      display: flex;
      justify-content: center;
      align-items: center;
      min-height: 44px;
    }

    .task-item {
      background: linear-gradient(145deg, rgba(255, 235, 165, 0.05), rgba(10, 10, 13, 0.88));
      border: 1px solid var(--border);
      border-radius: 18px;
      padding: 13px 14px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      box-shadow: 0 8px 20px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 246, 204, 0.08);
    }

    .task-left {
      display: flex;
      align-items: center;
      gap: 11px;
    }

    .task-icon {
      width: 40px;
      height: 40px;
      border-radius: 13px;
      background: radial-gradient(circle at 30% 25%, rgba(255, 235, 165, 0.2), rgba(14, 14, 18, 0.95));
      border: 1px solid var(--border-strong);
      display: grid;
      place-items: center;
      flex-shrink: 0;
    }

    .task-title {
      font-weight: 700;
      font-size: 0.89rem;
    }

    .task-reward {
      color: var(--gold-2);
      font-size: 0.8rem;
      font-weight: 800;
      margin-top: 3px;
      direction: ltr;
      text-align: right;
    }

    .task-btn {
      padding: 8px 15px;
      border-radius: 12px;
      border: 1px solid rgba(255, 246, 204, 0.45);
      background: linear-gradient(135deg, var(--gold-1), var(--gold-2), var(--gold-3));
      color: #090702;
      font-weight: 900;
      font-size: 0.82rem;
      cursor: pointer;
      box-shadow: 0 4px 14px rgba(229, 184, 75, 0.22);
    }

    .task-btn.done {
      background: rgba(52, 211, 153, 0.14);
      border-color: rgba(52, 211, 153, 0.4);
      color: var(--ok);
      box-shadow: none;
      cursor: default;
    }

    .stat-row {
      background: rgba(0, 0, 0, 0.42);
      border: 1px solid rgba(240, 196, 86, 0.16);
      border-radius: 14px;
      padding: 11px 13px;
    }

    .stat-lbl {
      font-size: 0.74rem;
      color: var(--muted);
      margin-bottom: 4px;
    }

    .stat-val {
      font-size: 0.84rem;
      color: var(--gold-1);
      direction: ltr;
      text-align: left;
      word-break: break-all;
      font-weight: 700;
    }

    .view {
      display: none;
      flex-direction: column;
      gap: 12px;
    }

    .view.active {
      display: flex;
      animation: fadeUp 0.2s ease;
    }

    @keyframes fadeUp {
      from { opacity: 0; transform: translateY(6px); }
      to { opacity: 1; transform: translateY(0); }
    }

    .bottom-nav {
      position: fixed;
      bottom: 0;
      left: 0;
      right: 0;
      background: linear-gradient(180deg, rgba(18, 17, 22, 0.96), rgba(5, 5, 8, 0.99));
      backdrop-filter: blur(18px);
      border-top: 1px solid var(--border-strong);
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      padding: 8px 6px 12px;
      z-index: 30;
      box-shadow: 0 -12px 32px rgba(0, 0, 0, 0.9), 0 -2px 18px rgba(240, 196, 86, 0.08);
    }

    .nav-btn {
      background: transparent;
      border: none;
      color: var(--muted);
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      font-size: 0.76rem;
      font-weight: 700;
      padding: 5px 4px;
      cursor: pointer;
      transition: color 0.15s ease;
    }

    .nav-btn svg {
      width: 22px;
      height: 22px;
      stroke: currentColor;
      transition: transform 0.15s ease, filter 0.15s ease;
    }

    .nav-btn.active {
      color: var(--gold-1);
    }

    .nav-btn.active svg {
      transform: translateY(-2px);
      filter: drop-shadow(0 0 10px rgba(240, 196, 86, 0.6));
    }

    .toast {
      position: fixed;
      top: 16px;
      left: 50%;
      transform: translateX(-50%);
      background: linear-gradient(145deg, #2b2412, #0d0d10);
      border: 1px solid var(--border-strong);
      color: var(--gold-1);
      padding: 10px 18px;
      border-radius: 15px;
      font-size: 0.85rem;
      font-weight: 800;
      box-shadow: 0 14px 32px rgba(0, 0, 0, 0.9), 0 0 20px rgba(240, 196, 86, 0.2);
      display: none;
      z-index: 60;
      white-space: nowrap;
    }

    .toast.show {
      display: block;
    }
  </style>
</head>
<body>
  <svg width="0" height="0" style="position:absolute">
    <defs>
      <linearGradient id="goldGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#fff8d6" />
        <stop offset="45%" stop-color="#f0c456" />
        <stop offset="100%" stop-color="#a8700b" />
      </linearGradient>
    </defs>
  </svg>

  <div id="toast" class="toast"></div>

  <div class="app">
    <header class="top-bar">
      <div class="user-meta">
        <div class="avatar-ring">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="url(#goldGrad)" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 2l2.6 5.4L20 10l-4.5 4.2L16.6 20 12 17.3 7.4 20l1.1-5.8L4 10l5.4-2.6L12 2z" />
          </svg>
        </div>
        <div>
          <div id="u-name" class="u-name gold-text">عضو</div>
          <div id="u-sub" class="u-sub tabular">المستوى 1 • 0.08/ساعة</div>
        </div>
      </div>

      <button id="top-wallet-pill" class="wallet-chip" type="button" title="إدارة المحفظة">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="url(#goldGrad)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <rect x="2" y="6" width="20" height="14" rx="3" />
          <path d="M16 13h2" />
          <path d="M6 6V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v2" />
        </svg>
        <span id="u-wallet-pill">غير مربوط</span>
      </button>
    </header>

    <section id="tab-mining" class="view active">
      <div class="mining-card">
        <div class="bal-label">الرصيد الكلي</div>
        <div id="bal-total" class="bal-value gold-text tabular">0.0000</div>

        <div class="meter-wrap">
          <svg class="meter-svg" viewBox="0 0 174 174">
            <circle class="meter-track" cx="87" cy="87" r="68" />
            <circle id="meter-ring" class="meter-progress" cx="87" cy="87" r="68" />
          </svg>

          <div class="meter-center">
            <div class="live-badge">
              <span class="pulse-dot"></span>
              <span>عداد تلقائي</span>
            </div>
            <div id="bal-pending" class="pending-amount tabular">+0.0000</div>
            <div id="cycle-sec" class="cycle-timer tabular">00s / 60s</div>
          </div>
        </div>

        <div class="bar-meter">
          <div class="bar-head">
            <span>مؤشر دورة التعدين الحية</span>
            <span id="cycle-pct" class="tabular" style="color:var(--gold-1); font-weight:800; direction:ltr;">0%</span>
          </div>
          <div class="bar-track">
            <div id="cycle-bar" class="bar-fill"></div>
          </div>
        </div>

        <button id="claim-btn" class="btn-gold" type="button">
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#090702" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" />
          </svg>
          <span>استلام أرباح التعدين</span>
        </button>

        <div class="upgrade-box">
          <div class="upgrade-top">
            <span id="upgrade-label" class="upgrade-title">ترقية إلى المستوى 2 (+0.08/ساعة)</span>
            <span id="upgrade-cost" class="upgrade-cost tabular">0.50 TON</span>
          </div>
          <button id="upgrade-ton-btn" class="btn-tg-wallet" type="button">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="url(#goldGrad)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 19V5" />
              <path d="M5 12l7-7 7 7" />
            </svg>
            <span>ترقية الآن عبر محفظة TON</span>
          </button>
        </div>
      </div>
    </section>

    <section id="tab-tasks" class="view">
      <div class="section-hdr">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="url(#goldGrad)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M9 11l3 3L22 4" />
          <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
        </svg>
        <span>المهام والمكافآت</span>
      </div>
      <div id="tasks-box" style="display:flex; flex-direction:column; gap:10px;"></div>
    </section>

    <section id="tab-wallet" class="view">
      <div class="panel">
        <div class="section-hdr">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="url(#goldGrad)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="2" y="6" width="20" height="14" rx="3" />
            <path d="M16 13h2" />
            <path d="M6 6V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v2" />
          </svg>
          <span>محفظة تليجرام و TON</span>
        </div>

        <p style="font-size:0.82rem; color:var(--muted); line-height:1.55;">
          اربط محفظة تليجرام الحقيقية (<span style="color:var(--gold-1); font-weight:700;">Telegram Wallet</span>) أو أي محفظة TON لعرض رصيدك وإرسال معاملات الترقية بأمان تام.
        </p>

        <div class="wallet-actions-box">
          <button id="connect-tg-wallet-btn" class="btn-tg-wallet" type="button">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="url(#goldGrad)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M22 2L11 13" />
              <path d="M22 2l-7 20-4-9-9-4 20-7z" />
            </svg>
            <span>ربط محفظة تليجرام الحقيقية</span>
          </button>

          <div id="tc-btn" class="tc-slot"></div>

          <button id="disconnect-wallet-btn" class="btn-disconnect" type="button" style="display:none;">
            فصل ربط المحفظة
          </button>
        </div>

        <div class="stat-row">
          <div class="stat-lbl">نوع المحفظة</div>
          <div id="w-provider" class="stat-val">—</div>
        </div>

        <div class="stat-row">
          <div class="stat-lbl">عنوان المحفظة المربوط</div>
          <div id="w-addr" class="stat-val">غير مربوط</div>
        </div>

        <div class="stat-row">
          <div class="stat-lbl">رصيد TON</div>
          <div id="w-ton" class="stat-val">—</div>
        </div>

        <div class="stat-row">
          <div class="stat-lbl">رصيد العملة</div>
          <div id="w-jetton" class="stat-val">—</div>
        </div>
      </div>
    </section>
  </div>

  <nav class="bottom-nav">
    <button class="nav-btn active" data-t="mining" type="button">
      <svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M14.5 6.5l3 3" />
        <path d="M9 12l8.5-8.5a2.12 2.12 0 1 1 3 3L12 15" />
        <path d="M12 15l-6 6-3-3 6-6" />
      </svg>
      <span>التعدين</span>
    </button>

    <button class="nav-btn" data-t="tasks" type="button">
      <svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <rect x="4" y="3" width="16" height="18" rx="2" />
        <path d="M8 9h8" />
        <path d="M8 13h6" />
        <path d="M8 17h4" />
      </svg>
      <span>المهام</span>
    </button>

    <button class="nav-btn" data-t="wallet" type="button">
      <svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <rect x="2" y="6" width="20" height="14" rx="3" />
        <path d="M16 13h2" />
        <path d="M6 6V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v2" />
      </svg>
      <span>المحفظة</span>
    </button>
  </nav>

  <script>
    const tg = window.Telegram?.WebApp || null;
    if (tg) {
      tg.ready();
      tg.expand();
      try {
        tg.setHeaderColor('#07070a');
        tg.setBackgroundColor('#040406');
      } catch {}
    }
    const tgUser = tg?.initDataUnsafe?.user || null;

    let UPGRADE_RECEIVER_ADDRESS = 'UQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAM9c';
    const UPGRADE_COST_TON = 0.5;
    const UPGRADE_BONUS_PER_HOUR = 0.08;

    const TASKS = [
      { id: 't1', title: 'الانضمام إلى القناة الرسمية', reward: 0.25 },
      { id: 't2', title: 'ربط محفظة تليجرام الخاصة بك', reward: 0.50 },
      { id: 't3', title: 'تفعيل التعدين اليومي', reward: 0.15 }
    ];

    const CIRCUMFERENCE = 2 * Math.PI * 68;
    const CYCLE_SECONDS = 60;

    let state = {
      balance: 0,
      pendingMining: 0,
      ratePerHour: 0.08,
      level: 1,
      completedTasks: [],
      wallet: null
    };

    let cycleElapsed = 0;
    let tonConnectUI = null;
    let lastFetchedWalletKey = null;
    let isUpgrading = false;

    function notify(text) {
      const m = document.getElementById('toast');
      m.textContent = text;
      m.classList.add('show');
      clearTimeout(notify._timer);
      notify._timer = setTimeout(() => m.classList.remove('show'), 2700);
    }

    function switchTab(tabName) {
      document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.t === tabName));
      document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === \`tab-\${tabName}\`));
    }

    document.querySelectorAll('.nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.t));
    });

    document.getElementById('top-wallet-pill').addEventListener('click', () => switchTab('wallet'));

    function shortAddr(a) {
      if (!a || a.length < 12) return a || 'غير مربوط';
      return \`\${a.slice(0, 6)}...\${a.slice(-4)}\`;
    }

    function getDisplayAddress(wallet) {
      return wallet?.friendlyAddress || wallet?.address || '';
    }

    function tonToNano(tonAmount) {
      return Math.round(Number(tonAmount) * 1e9).toString();
    }

    function updateCounterIndicator() {
      const ratio = Math.min(1, cycleElapsed / CYCLE_SECONDS);
      const offset = CIRCUMFERENCE * (1 - ratio);
      const pct = Math.round(ratio * 100);

      document.getElementById('meter-ring').style.strokeDashoffset = offset.toFixed(2);
      document.getElementById('cycle-bar').style.width = \`\${pct}%\`;
      document.getElementById('cycle-pct').textContent = \`\${pct}%\`;
      document.getElementById('cycle-sec').textContent = \`\${String(cycleElapsed).padStart(2, '0')}s / \${CYCLE_SECONDS}s\`;
      document.getElementById('bal-pending').textContent = \`+\${Number(state.pendingMining || 0).toFixed(4)}\`;
    }

    async function fetchBalances(wallet, force = false) {
      const addr = getDisplayAddress(wallet);
      if (!addr) {
        lastFetchedWalletKey = null;
        document.getElementById('w-ton').textContent = '—';
        document.getElementById('w-jetton').textContent = '—';
        return;
      }

      const key = \`\${addr}:\${wallet.chain ?? 0}\`;
      if (!force && lastFetchedWalletKey === key) return;
      lastFetchedWalletKey = key;

      document.getElementById('w-ton').textContent = 'جاري الجلب...';
      document.getElementById('w-jetton').textContent = 'جاري الجلب...';

      try {
        const rpc = wallet.chain === -3
          ? 'https://testnet.toncenter.com/api/v2/getAddressBalance'
          : 'https://toncenter.com/api/v2/getAddressBalance';
        const r = await fetch(\`\${rpc}?address=\${encodeURIComponent(addr)}\`);
        const d = await r.json();
        if (d?.ok && d.result !== undefined) {
          document.getElementById('w-ton').textContent = \`\${(Number(d.result) / 1e9).toFixed(4)} TON\`;
        } else {
          document.getElementById('w-ton').textContent = '0.0000 TON';
        }
      } catch {
        document.getElementById('w-ton').textContent = 'غير متاح';
      }

      try {
        const r = await fetch(\`/api/jetton-balance?owner=\${encodeURIComponent(addr)}\`);
        const d = await r.json();
        document.getElementById('w-jetton').textContent = d?.ok ? \`\${d.balance} \${d.symbol || ''}\`.trim() : '0.0000';
      } catch {
        document.getElementById('w-jetton').textContent = 'غير متاح';
      }
    }

    function render(refreshBalances = false) {
      const addr = getDisplayAddress(state.wallet);
      const isConnected = Boolean(addr);
      const currentLevel = Number(state.level || 1);
      const nextLevel = currentLevel + 1;

      document.getElementById('u-name').textContent = tgUser?.first_name || 'عضو';
      document.getElementById('u-sub').textContent = \`المستوى \${currentLevel} • \${Number(state.ratePerHour || 0.08).toFixed(2)}/ساعة\`;
      document.getElementById('bal-total').textContent = Number(state.balance || 0).toFixed(4);

      document.getElementById('upgrade-label').textContent = \`ترقية إلى المستوى \${nextLevel} (+\${UPGRADE_BONUS_PER_HOUR.toFixed(2)}/ساعة)\`;
      document.getElementById('upgrade-cost').textContent = \`\${UPGRADE_COST_TON.toFixed(2)} TON\`;

      const pillBtn = document.getElementById('top-wallet-pill');
      pillBtn.classList.toggle('connected', isConnected);
      document.getElementById('u-wallet-pill').textContent = isConnected ? shortAddr(addr) : 'غير مربوط';

      document.getElementById('w-provider').textContent = state.wallet?.appName || (isConnected ? 'TON Wallet' : '—');
      document.getElementById('w-addr').textContent = isConnected ? addr : 'غير مربوط';
      document.getElementById('disconnect-wallet-btn').style.display = isConnected ? 'block' : 'none';
      document.getElementById('connect-tg-wallet-btn').style.display = isConnected ? 'none' : 'inline-flex';

      updateCounterIndicator();
      if (refreshBalances) fetchBalances(state.wallet, true);

      const tasksBox = document.getElementById('tasks-box');
      tasksBox.innerHTML = '';
      TASKS.forEach((t) => {
        const done = Array.isArray(state.completedTasks) && state.completedTasks.includes(t.id);
        const el = document.createElement('div');
        el.className = 'task-item';
        el.innerHTML = \`
          <div class="task-left">
            <div class="task-icon">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="url(#goldGrad)" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
              </svg>
            </div>
            <div>
              <div class="task-title">\${t.title}</div>
              <div class="task-reward tabular">+\${t.reward.toFixed(2)}</div>
            </div>
          </div>
          <button class="task-btn \${done ? 'done' : ''}" type="button" \${done ? 'disabled' : ''}>\${done ? 'مكتملة' : 'إتمام'}</button>
        \`;
        if (!done) el.querySelector('button').addEventListener('click', () => doTask(t));
        tasksBox.appendChild(el);
      });
    }

    setInterval(() => {
      state.pendingMining = Number((Number(state.pendingMining || 0) + (Number(state.ratePerHour) || 0.08) / 3600).toFixed(4));
      cycleElapsed = (cycleElapsed + 1) % CYCLE_SECONDS;
      updateCounterIndicator();
    }, 1000);

    async function loadState() {
      try {
        const r = await fetch('/api/state', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ telegramUser: tgUser })
        });
        const d = await r.json();
        if (d?.ok && d.user) {
          state = { ...state, ...d.user };
          render(true);
        }
      } catch {}
    }

    document.getElementById('claim-btn').addEventListener('click', async () => {
      try {
        const r = await fetch('/api/mining/claim', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ telegramUser: tgUser })
        });
        const d = await r.json();
        if (d?.ok && d.user) {
          state = { ...state, ...d.user };
          cycleElapsed = 0;
          render(false);
          notify(\`تم استلام +\${Number(d.claimed || 0).toFixed(4)}\`);
        }
      } catch {
        notify('تعذر الاستلام');
      }
    });

    document.getElementById('upgrade-ton-btn').addEventListener('click', async () => {
      if (isUpgrading) return;

      if (!tonConnectUI || !getDisplayAddress(state.wallet)) {
        notify('اربط محفظة تليجرام أولاً');
        switchTab('wallet');
        return;
      }

      isUpgrading = true;
      const btn = document.getElementById('upgrade-ton-btn');
      btn.disabled = true;

      try {
        const txResult = await tonConnectUI.sendTransaction({
          validUntil: Math.floor(Date.now() / 1000) + 300,
          messages: [
            {
              address: UPGRADE_RECEIVER_ADDRESS,
              amount: tonToNano(UPGRADE_COST_TON)
            }
          ]
        });

        const nextLevel = Number(state.level || 1) + 1;
        const nextRate = Number((Number(state.ratePerHour || 0.08) + UPGRADE_BONUS_PER_HOUR).toFixed(2));

        try {
          const r = await fetch('/api/mining/upgrade', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              telegramUser: tgUser,
              boc: txResult?.boc,
              amountTon: UPGRADE_COST_TON,
              targetLevel: nextLevel
            })
          });
          const d = await r.json();
          if (d?.ok && d.user) {
            state = { ...state, ...d.user };
          } else {
            state.level = nextLevel;
            state.ratePerHour = nextRate;
          }
        } catch {
          state.level = nextLevel;
          state.ratePerHour = nextRate;
        }

        render(true);
        notify(\`تمت الترقية إلى المستوى \${state.level}\`);
      } catch {
        notify('تم إلغاء المعاملة أو تعذر إرسالها');
      } finally {
        isUpgrading = false;
        btn.disabled = false;
      }
    });

    async function doTask(task) {
      try {
        const r = await fetch('/api/tasks/complete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ telegramUser: tgUser, taskId: task.id, reward: task.reward })
        });
        const d = await r.json();
        if (r.ok && d?.ok && d.user) {
          state = { ...state, ...d.user };
          render(false);
          notify(\`تمت المهمة +\${task.reward.toFixed(2)}\`);
        } else {
          notify(d?.error || 'تعذر الإتمام');
        }
      } catch {
        notify('خطأ في الاتصال');
      }
    }

    async function syncWalletToServer(accountPayload) {
      try {
        const r = await fetch('/api/wallet/link', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ telegramUser: tgUser, account: accountPayload })
        });
        const d = await r.json();
        if (d?.ok && d.user) {
          state = { ...state, ...d.user };
        }
      } catch {}
    }

    document.getElementById('connect-tg-wallet-btn').addEventListener('click', async () => {
      if (!tonConnectUI) return;
      try {
        await tonConnectUI.openSingleWalletModal({
          jsBridgeKey: 'telegramWallet'
        });
      } catch {
        await tonConnectUI.openModal();
      }
    });

    document.getElementById('disconnect-wallet-btn').addEventListener('click', async () => {
      if (!tonConnectUI) return;
      try {
        await tonConnectUI.disconnect();
        state.wallet = null;
        await syncWalletToServer(null);
        render(true);
        notify('تم فصل المحفظة');
      } catch {
        notify('تعذر فصل المحفظة');
      }
    });

    async function initWallet() {
      let manifestUrl = \`\${window.location.origin}/tonconnect-manifest.json\`;
      let twaReturnUrl = tg?.botUsername ? \`https://t.me/\${tg.botUsername}\` : 'https://t.me/Debo66bot/Debo';

      try {
        const cfgR = await fetch('/api/config');
        if (cfgR.ok) {
          const cfg = await cfgR.json();
          if (cfg.manifestUrl) manifestUrl = cfg.manifestUrl;
          if (cfg.twaReturnUrl) twaReturnUrl = cfg.twaReturnUrl;
          if (cfg.upgradeReceiverAddress) UPGRADE_RECEIVER_ADDRESS = cfg.upgradeReceiverAddress;
        }
      } catch {}

      tonConnectUI = new TON_CONNECT_UI.TonConnectUI({
        manifestUrl,
        buttonRootId: 'tc-btn',
        uiPreferences: {
          theme: TON_CONNECT_UI.THEME.DARK,
          colorsSet: {
            [TON_CONNECT_UI.THEME.DARK]: {
              accent: '#e5b84b',
              background: {
                primary: '#0c0c10',
                secondary: '#17161c',
                tint: '#241f14'
              },
              text: {
                primary: '#fbf8f1',
                secondary: '#ada590'
              }
            }
          }
        },
        walletsListConfiguration: {
          includeWallets: [
            {
              appName: 'telegram-wallet',
              name: 'Wallet',
              imageUrl: 'https://wallet.tg/images/logo-288.png',
              aboutUrl: 'https://wallet.tg/',
              universalLink: 'https://t.me/wallet?attach=wallet',
              bridgeUrl: 'https://bridge.tonapi.io/bridge',
              platforms: ['ios', 'android', 'macos', 'windows', 'linux']
            }
          ]
        },
        ...(twaReturnUrl ? { actionsConfiguration: { twaReturnUrl } } : {})
      });

      tonConnectUI.onStatusChange(async (wallet) => {
        if (!wallet?.account?.address) {
          state.wallet = null;
          render(true);
          return;
        }

        const friendlyAddress = TON_CONNECT_UI.toUserFriendlyAddress
          ? TON_CONNECT_UI.toUserFriendlyAddress(wallet.account.address, wallet.account.chain === -3)
          : wallet.account.address;

        const walletData = {
          address: wallet.account.address,
          friendlyAddress,
          chain: wallet.account.chain,
          publicKey: wallet.account.publicKey,
          appName: wallet.device?.appName || 'Telegram Wallet'
        };

        state.wallet = walletData;
        render(true);
        await syncWalletToServer(walletData);
        notify('تم ربط محفظة تليجرام بنجاح');
      });
    }

    (async () => {
      render(false);
      await loadState();
      await initWallet();
      if (state.wallet) fetchBalances(state.wallet, true);
    })();
  </script>
</body>
</html>`);
});

app.listen(PORT, () => {
  console.log(\`Debo unified server running on port \${PORT}\`);
});
