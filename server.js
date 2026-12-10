const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const PORT = process.env.PORT || 3000;
const ICON_URL = process.env.ICON_URL || 'https://wallet.tg/images/logo-288.png';
const TWA_RETURN_URL = process.env.TWA_RETURN_URL || 'https://t.me/Debo66bot/Debo';
const TG_WALLET_URL = 'https://t.me/wallet';
const DATA_FILE = path.join(__dirname, 'debo-users.json');
const MANIFEST_FILE = path.join(__dirname, 'tonconnect-manifest.json');

const users = new Map();

function loadUsers() {
  try {
    if (!fs.existsSync(DATA_FILE)) return;
    const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    Object.entries(parsed).forEach(([id, u]) => {
      users.set(id, { ...u, paused: false });
    });
  } catch (err) {
    console.error('Failed to load users:', err);
  }
}

function saveUsers() {
  try {
    const obj = Object.fromEntries(users.entries());
    fs.writeFileSync(DATA_FILE, JSON.stringify(obj, null, 2), 'utf8');
  } catch (err) {
    console.error('Failed to save users:', err);
  }
}

loadUsers();

function getUser(tgUser) {
  const id = tgUser?.id ? String(tgUser.id) : 'guest';
  if (!users.has(id)) {
    users.set(id, {
      id,
      firstName: tgUser?.first_name || 'عضو Debo',
      balance: 0.1254,
      ratePerHour: 24.3,
      hashRate: 12.5,
      level: 1,
      paused: false,
      invitedCount: 0,
      dailyClaimed: false,
      completedTasks: [],
      walletAddress: '',
      walletAppName: '',
      walletConnected: false,
      walletConnectedAt: null
    });
    saveUsers();
  }
  const u = users.get(id);
  u.paused = false;
  if (tgUser?.first_name) u.firstName = tgUser.first_name;
  return u;
}

function getBaseUrl(req) {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/$/, '');
  const proto = req.headers['x-forwarded-proto'] || 'https';
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000';
  return `${proto}://${host}`;
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*'
  });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
  });
}

function buildHtmlPage(twaReturnUrl, tgWalletUrl) {
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <title>Debo • Mini App</title>
  <script src="https://telegram.org/js/telegram-web-app.js"></script>
  <script src="https://unpkg.com/@tonconnect/ui@latest/dist/tonconnect-ui.min.js"></script>
  <style>
    :root {
      --bg: #050508;
      --card: #15141e;
      --card-elev: #1b1927;
      --gold-light: #fff3b8;
      --gold: #e8b948;
      --gold-deep: #9c6b12;
      --violet-btn: #252138;
      --green-badge: rgba(34, 197, 94, 0.18);
      --green-txt: #4ade80;
      --red-badge: rgba(239, 68, 68, 0.16);
      --red-txt: #f87171;
      --text: #f8f7fc;
      --muted: #9a96ab;
      --line: rgba(232, 185, 72, 0.22);
    }

    * { box-sizing: border-box; margin: 0; padding: 0; font-family: system-ui, -apple-system, Tahoma, sans-serif; -webkit-tap-highlight-color: transparent; }

    body {
      min-height: 100vh;
      background:
        radial-gradient(circle at 50% 0%, rgba(232, 185, 72, 0.14), transparent 45%),
        radial-gradient(circle at 80% 35%, rgba(109, 93, 252, 0.08), transparent 45%),
        var(--bg);
      color: var(--text);
      padding: 12px 12px 86px;
    }

    .app { max-width: 440px; margin: 0 auto; display: flex; flex-direction: column; gap: 12px; }

    .brand-hdr {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 7px;
      padding: 4px 0 2px;
    }

    .brand-row {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 1.15rem;
      font-weight: 900;
      color: var(--text);
    }

    .mini-chip {
      display: inline-flex;
      align-items: center;
      background: rgba(232, 185, 72, 0.12);
      border: 1px solid var(--line);
      color: var(--gold-light);
      padding: 4px 12px;
      border-radius: 999px;
      font-size: 0.74rem;
      font-weight: 700;
    }

    .card {
      background: linear-gradient(160deg, var(--card-elev) 0%, var(--card) 100%);
      border: 1px solid var(--line);
      border-radius: 20px;
      padding: 15px;
      box-shadow: 0 14px 32px rgba(0, 0, 0, 0.65);
    }

    .bal-lbl { font-size: 0.82rem; color: var(--muted); margin-bottom: 8px; }

    .bal-flex {
      display: flex;
      align-items: center;
      gap: 10px;
      direction: ltr;
      justify-content: flex-end;
    }

    .bal-num {
      font-size: 2rem;
      font-weight: 900;
      color: var(--text);
      font-variant-numeric: tabular-nums;
      letter-spacing: -0.5px;
    }

    .bal-unit { font-size: 1.05rem; font-weight: 800; color: var(--gold-light); }

    .today-gain {
      margin-top: 8px;
      font-size: 0.82rem;
      font-weight: 800;
      color: var(--green-txt);
      direction: ltr;
      text-align: right;
    }

    .active-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 14px;
    }

    .active-title {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 0.98rem;
      font-weight: 800;
      color: var(--gold-light);
    }

    .badge-live {
      background: var(--green-badge);
      color: var(--green-txt);
      border: 1px solid rgba(74, 222, 128, 0.35);
      padding: 4px 11px;
      border-radius: 999px;
      font-size: 0.74rem;
      font-weight: 800;
    }

    .metrics-3 {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
      text-align: center;
      margin-bottom: 14px;
    }

    .m-lbl { font-size: 0.74rem; color: var(--muted); margin-bottom: 5px; }
    .m-val { font-size: 0.98rem; font-weight: 800; color: var(--text); direction: ltr; font-variant-numeric: tabular-nums; }
    .m-val.gold { color: var(--gold-light); }
    .m-sub { font-size: 0.7rem; color: var(--green-txt); margin-top: 3px; direction: ltr; }
    .m-sub.muted { color: var(--muted); }

    .prog-track {
      height: 8px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.08);
      overflow: hidden;
      margin-bottom: 6px;
    }

    .prog-fill {
      height: 100%;
      width: 68%;
      border-radius: 999px;
      background: linear-gradient(90deg, var(--gold-deep), var(--gold), var(--gold-light));
      transition: width 0.3s linear;
    }

    .prog-meta {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 0.75rem;
      color: var(--muted);
      direction: ltr;
    }

    .ctrl-grid {
      display: grid;
      grid-template-columns: 1fr;
      gap: 10px;
      margin-top: 12px;
    }

    .btn-boost {
      width: 100%;
      padding: 12px;
      border-radius: 14px;
      border: 1px solid rgba(255, 243, 184, 0.45);
      background: linear-gradient(135deg, var(--gold-light), var(--gold) 55%, var(--gold-deep));
      color: #090702;
      font-weight: 900;
      font-size: 0.88rem;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 7px;
    }

    .sec-heading { font-size: 1rem; font-weight: 800; color: var(--text); margin: 2px 2px; }

    .quest-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      background: var(--card);
      border: 1px solid var(--line);
      border-radius: 18px;
      padding: 13px;
    }

    .quest-left { display: flex; align-items: center; gap: 11px; }

    .q-icon {
      width: 42px;
      height: 42px;
      border-radius: 13px;
      background: rgba(232, 185, 72, 0.14);
      border: 1px solid var(--line);
      display: grid;
      place-items: center;
      flex-shrink: 0;
    }

    .q-title { font-size: 0.9rem; font-weight: 800; color: var(--text); }
    .q-sub { font-size: 0.76rem; color: var(--muted); margin-top: 2px; }

    .q-btn {
      padding: 8px 14px;
      border-radius: 11px;
      border: 1px solid rgba(255, 255, 255, 0.14);
      background: var(--violet-btn);
      color: var(--text);
      font-weight: 800;
      font-size: 0.8rem;
      cursor: pointer;
      white-space: nowrap;
    }

    .q-btn.claimed {
      background: var(--green-badge);
      color: var(--green-txt);
      border-color: rgba(74, 222, 128, 0.35);
    }

    .tab-pane { display: none; flex-direction: column; gap: 12px; }
    .tab-pane.active { display: flex; }

    .tg-wallet-btn {
      width: 100%;
      padding: 14px;
      border-radius: 15px;
      border: 1px solid rgba(255, 243, 184, 0.55);
      background: linear-gradient(135deg, var(--gold-light), var(--gold) 55%, var(--gold-deep));
      color: #090702;
      font-weight: 900;
      font-size: 0.92rem;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 9px;
    }

    .btn-secondary {
      width: 100%;
      padding: 11px;
      border-radius: 13px;
      border: 1px solid var(--line);
      background: var(--violet-btn);
      color: var(--gold-light);
      font-weight: 800;
      font-size: 0.84rem;
      cursor: pointer;
    }

    .btn-disconnect {
      width: 100%;
      padding: 11px;
      border-radius: 13px;
      border: 1px solid rgba(248, 113, 113, 0.35);
      background: var(--red-badge);
      color: var(--red-txt);
      font-weight: 800;
      font-size: 0.84rem;
      cursor: pointer;
      display: none;
    }
    .btn-disconnect.show { display: block; }

    .kv-box {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      padding: 10px 12px;
      border-radius: 12px;
      background: rgba(0, 0, 0, 0.35);
      border: 1px solid rgba(232, 185, 72, 0.14);
      font-size: 0.82rem;
    }

    .b-nav {
      position: fixed;
      bottom: 0;
      left: 0;
      right: 0;
      background: rgba(12, 12, 18, 0.97);
      backdrop-filter: blur(14px);
      border-top: 1px solid var(--line);
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      padding: 7px 4px 10px;
      z-index: 40;
    }

    .b-item {
      background: none;
      border: none;
      color: var(--muted);
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 3px;
      font-size: 0.69rem;
      font-weight: 700;
      cursor: pointer;
    }

    .b-item.active { color: var(--gold-light); }

    .toast {
      position: fixed;
      top: 14px;
      left: 50%;
      transform: translateX(-50%);
      background: #1d180c;
      border: 1px solid var(--gold);
      color: var(--gold-light);
      padding: 9px 16px;
      border-radius: 12px;
      font-size: 0.84rem;
      font-weight: 800;
      display: none;
      z-index: 99;
    }
    .toast.show { display: block; }
  </style>
</head>
<body>
  <svg width="0" height="0" style="position:absolute">
    <defs>
      <linearGradient id="deboGold" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#fff3b8" />
        <stop offset="55%" stop-color="#e8b948" />
        <stop offset="100%" stop-color="#9c6b12" />
      </linearGradient>
    </defs>

    <symbol id="ic-debo-hex" viewBox="0 0 28 28">
      <path d="M14 2L24.4 8v12L14 26 3.6 20V8L14 2z" fill="none" stroke="url(#deboGold)" stroke-width="2.2" />
      <path d="M10.5 9.5h3.5a4.5 4.5 0 0 1 0 9h-3.5v-9zm3 2.3v4.4h.5a2.2 2.2 0 0 0 0-4.4h-.5z" fill="url(#deboGold)" />
    </symbol>

    <symbol id="ic-pickaxe" viewBox="0 0 24 24">
      <path d="M14.5 4.5l5 5" stroke="url(#deboGold)" stroke-width="2.2" stroke-linecap="round" />
      <path d="M11 8l6 6" stroke="url(#deboGold)" stroke-width="2.2" stroke-linecap="round" />
      <path d="M13 10l-8.5 8.5a1.5 1.5 0 0 0 2.1 2.1L15 12" stroke="url(#deboGold)" stroke-width="2.2" stroke-linecap="round" fill="none" />
      <path d="M16 3c2.5 0 5 2.5 5 5" stroke="url(#deboGold)" stroke-width="2.2" stroke-linecap="round" fill="none" />
    </symbol>

    <symbol id="ic-tg-wallet" viewBox="0 0 24 24">
      <path d="M21.5 4.5L3.2 11.6c-1.2.5-1.2 1.2-.2 1.5l4.7 1.5 10.9-6.9c.5-.3 1-.1.6.2l-8.8 8-.3 4.8c.5 0 .7-.2 1-.5l2.3-2.2 4.7 3.5c.9.5 1.5.2 1.7-.8L23 6c.3-1.2-.5-1.8-1.5-1.5z" fill="currentColor" />
    </symbol>

    <symbol id="ic-tasks" viewBox="0 0 24 24">
      <path d="M9 6h11M9 12h11M9 18h11" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" />
      <circle cx="5" cy="6" r="1.4" fill="currentColor" />
      <circle cx="5" cy="12" r="1.4" fill="currentColor" />
      <circle cx="5" cy="18" r="1.4" fill="currentColor" />
    </symbol>

    <symbol id="ic-friends" viewBox="0 0 24 24">
      <circle cx="9" cy="8.5" r="3.2" fill="none" stroke="currentColor" stroke-width="2" />
      <path d="M3.5 19a5.5 5.5 0 0 1 11 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
      <circle cx="17" cy="9.5" r="2.4" fill="none" stroke="currentColor" stroke-width="1.9" />
      <path d="M16 19a4.5 4.5 0 0 1 5-3.8" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" />
    </symbol>

    <symbol id="ic-gear" viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" fill="none" stroke="currentColor" stroke-width="1.8" />
    </symbol>

    <symbol id="ic-gift" viewBox="0 0 24 24">
      <rect x="3" y="9" width="18" height="12" rx="2" fill="none" stroke="url(#deboGold)" stroke-width="2" />
      <path d="M12 9v12M3 13.5h18" stroke="url(#deboGold)" stroke-width="2" />
      <path d="M12 9c-1.5-2.5-5-2.5-5-.5S10 9 12 9zm0 0c1.5-2.5 5-2.5 5-.5S14 9 12 9z" fill="none" stroke="url(#deboGold)" stroke-width="1.9" />
    </symbol>

    <symbol id="ic-star" viewBox="0 0 24 24">
      <polygon points="12 3 14.8 8.8 21.2 9.7 16.6 14.2 17.7 20.6 12 17.6 6.3 20.6 7.4 14.2 2.8 9.7 9.2 8.8 12 3" fill="none" stroke="url(#deboGold)" stroke-width="2" stroke-linejoin="round" />
    </symbol>
  </svg>

  <div id="toast" class="toast"></div>

  <div class="app">
    <header class="brand-hdr">
      <div class="brand-row">
        <svg width="24" height="24"><use href="#ic-debo-hex"></use></svg>
        <span>Debo</span>
      </div>
      <div class="mini-chip">
        <span>تعدين عملات رقمية • Mini App</span>
      </div>
    </header>

    <div id="pane-mining" class="tab-pane active">
      <div class="card">
        <div class="bal-lbl">رصيدك الحالي</div>
        <div class="bal-flex">
          <svg width="28" height="28"><use href="#ic-debo-hex"></use></svg>
          <span id="bal-main" class="bal-num">0.1254</span>
          <span class="bal-unit">DEBO</span>
        </div>
        <div class="today-gain">+0.82 اليوم ↗</div>
      </div>

      <div class="card">
        <div class="active-top">
          <div class="active-title">
            <svg width="20" height="20"><use href="#ic-pickaxe"></use></svg>
            <span id="mining-status-title">التعدين نشط</span>
          </div>
          <span id="mining-badge" class="badge-live">نشط الآن</span>
        </div>

        <div class="metrics-3">
          <div>
            <div class="m-lbl">سرعة التعدين</div>
            <div id="m-hash" class="m-val">12.5 H/s</div>
            <div class="m-sub">↑ +2.1</div>
          </div>
          <div>
            <div class="m-lbl">المكسب بالساعة</div>
            <div id="m-rate" class="m-val gold">+24.3 DEBO</div>
            <div class="m-sub muted">≈ 0.0024 USDT</div>
          </div>
          <div>
            <div class="m-lbl">وقت التشغيل</div>
            <div id="m-uptime" class="m-val">02:14:32</div>
            <div class="m-sub muted">منذ اليوم</div>
          </div>
        </div>

        <div class="prog-track">
          <div id="prog-fill" class="prog-fill"></div>
        </div>
        <div class="prog-meta">
          <span id="prog-pct">68%</span>
          <span id="prog-left">تقدم جلسة التعدين 68% • ينتهي خلال 01:45:28</span>
        </div>

        <div class="ctrl-grid">
          <button id="boost-btn" class="btn-boost" type="button">
            <span>تعزيز ×2</span>
            <span>🚀</span>
          </button>
        </div>
      </div>

      <div class="sec-heading">مهام للحصول على DEBO</div>

      <div class="quest-row">
        <div class="quest-left">
          <div class="q-icon">
            <svg width="22" height="22"><use href="#ic-gift"></use></svg>
          </div>
          <div>
            <div class="q-title">دعوة صديق</div>
            <div class="q-sub">احصل على +100 DEBO لكل صديق</div>
          </div>
        </div>
        <button id="invite-quick-btn" class="q-btn" type="button">دعوة</button>
      </div>

      <div class="quest-row">
        <div class="quest-left">
          <div class="q-icon">
            <svg width="22" height="22"><use href="#ic-star"></use></svg>
          </div>
          <div>
            <div class="q-title">تسجيل الدخول اليومي</div>
            <div class="q-sub">+25 DEBO المكافأة اليومية</div>
          </div>
        </div>
        <button id="daily-claim-btn" class="q-btn" type="button">مطالبة ✓</button>
      </div>
    </div>

    <div id="pane-wallet" class="tab-pane">
      <div class="card" style="display:flex; flex-direction:column; gap:10px;">
        <div class="q-title" style="color:var(--gold-light);">ربط محفظة تليجرام بـ Debo</div>
        <div class="q-sub">اضغط ربط محفظة تليجرام ثم أكّد الاتصال من داخل المحفظة ليتم جلب العنوان وربطه تلقائياً.</div>

        <button id="tg-wallet-btn" class="tg-wallet-btn" type="button">
          <svg width="18" height="18"><use href="#ic-tg-wallet"></use></svg>
          <span id="tg-wallet-btn-txt">ربط محفظة تليجرام</span>
        </button>

        <button id="open-tg-wallet-direct-btn" class="btn-secondary" type="button">
          فتح محفظة تليجرام مباشرة
        </button>

        <button id="disconnect-wallet-btn" class="btn-disconnect" type="button">
          فصل ربط المحفظة
        </button>

        <div class="kv-box">
          <span class="q-sub">حالة الربط</span>
          <span id="w-status" style="color:var(--gold-light); font-weight:700;">غير مربوطة</span>
        </div>
        <div class="kv-box">
          <span class="q-sub">المحفظة المتصلة</span>
          <span id="w-provider" style="color:var(--gold-light); font-weight:700;">—</span>
        </div>
        <div class="kv-box">
          <span class="q-sub">عنوان العضو</span>
          <span id="w-addr" style="color:var(--gold-light); direction:ltr; font-weight:700;">—</span>
        </div>
      </div>
    </div>

    <div id="pane-tasks" class="tab-pane">
      <div class="card" style="display:flex; flex-direction:column; gap:10px;">
        <div class="q-title" style="color:var(--gold-light);">جميع المهام المتاحة</div>
        <div id="tasks-container" style="display:flex; flex-direction:column; gap:8px;"></div>
      </div>
    </div>

    <div id="pane-friends" class="tab-pane">
      <div class="card" style="display:flex; flex-direction:column; gap:10px;">
        <div class="q-title" style="color:var(--gold-light);">برنامج دعوة الأصدقاء</div>
        <div class="q-sub">شارك رابط البوت واحصل على +100 DEBO عن كل صديق ينضم.</div>
        <div class="kv-box">
          <span class="q-sub">عدد المدعوين</span>
          <span id="f-count" style="color:var(--gold-light); font-weight:800;">0</span>
        </div>
        <button id="copy-ref-btn" class="tg-wallet-btn" type="button">نسخ رابط الدعوة</button>
      </div>
    </div>

    <div id="pane-settings" class="tab-pane">
      <div class="card" style="display:flex; flex-direction:column; gap:10px;">
        <div class="q-title" style="color:var(--gold-light);">إعدادات الحساب</div>
        <div class="kv-box">
          <span class="q-sub">العضو</span>
          <span id="s-name" style="font-weight:700;">عضو Debo</span>
        </div>
        <div class="kv-box">
          <span class="q-sub">المستوى</span>
          <span id="s-level" style="color:var(--gold-light); font-weight:700;">المستوى 1</span>
        </div>
      </div>
    </div>
  </div>

  <nav class="b-nav">
    <button class="b-item active" data-p="mining" type="button">
      <svg width="21" height="21"><use href="#ic-pickaxe"></use></svg>
      <span>التعدين</span>
    </button>
    <button class="b-item" data-p="wallet" type="button">
      <svg width="21" height="21"><use href="#ic-tg-wallet"></use></svg>
      <span>المحفظة</span>
    </button>
    <button class="b-item" data-p="tasks" type="button">
      <svg width="21" height="21"><use href="#ic-tasks"></use></svg>
      <span>المهام</span>
    </button>
    <button class="b-item" data-p="friends" type="button">
      <svg width="21" height="21"><use href="#ic-friends"></use></svg>
      <span>الأصدقاء</span>
    </button>
    <button class="b-item" data-p="settings" type="button">
      <svg width="21" height="21"><use href="#ic-gear"></use></svg>
      <span>الإعدادات</span>
    </button>
  </nav>

  <script>
    const TWA_RETURN_URL = ${JSON.stringify(twaReturnUrl)};
    const TG_WALLET_URL = ${JSON.stringify(tgWalletUrl)};

    const tg = window.Telegram?.WebApp || null;
    if (tg) {
      tg.ready();
      tg.expand();
      try { tg.setHeaderColor('#050508'); tg.setBackgroundColor('#050508'); } catch {}
    }
    const tgUser = tg?.initDataUnsafe?.user || null;

    let tonConnectUI = null;
    try {
      if (window.TON_CONNECT_UI) {
        tonConnectUI = new window.TON_CONNECT_UI.TonConnectUI({
          manifestUrl: window.location.origin + '/tonconnect-manifest.json',
          actionsConfiguration: {
            twaReturnUrl: TWA_RETURN_URL
          }
        });
      }
    } catch (err) {
      console.error('TON Connect init error:', err);
    }

    const TASKS = [
      { id: 't1', title: 'الانضمام إلى قناة Debo الرسمية', reward: 50 },
      { id: 't2', title: 'ربط محفظة تليجرام بحساب Debo', reward: 100 },
      { id: 't3', title: 'تفعيل تعزيز التعدين ×2', reward: 75 }
    ];

    let state = {
      balance: 0.1254,
      ratePerHour: 24.3,
      hashRate: 12.5,
      level: 1,
      paused: false,
      invitedCount: 0,
      dailyClaimed: false,
      completedTasks: [],
      walletAddress: '',
      walletAppName: '',
      walletConnected: false
    };

    let uptimeSec = 2 * 3600 + 14 * 60 + 32;
    let progressPct = 68;

    function notify(msg) {
      const el = document.getElementById('toast');
      el.textContent = msg;
      el.classList.add('show');
      clearTimeout(notify._t);
      notify._t = setTimeout(() => el.classList.remove('show'), 2500);
    }

    function switchPane(name) {
      document.querySelectorAll('.b-item').forEach((b) => b.classList.toggle('active', b.dataset.p === name));
      document.querySelectorAll('.tab-pane').forEach((p) => p.classList.toggle('active', p.id === 'pane-' + name));
    }

    document.querySelectorAll('.b-item').forEach((btn) => {
      btn.addEventListener('click', () => switchPane(btn.dataset.p));
    });

    function shortAddr(a) {
      return a && a.length > 10 ? a.slice(0, 6) + '...' + a.slice(-4) : (a || '—');
    }

    function formatHMS(total) {
      const h = String(Math.floor(total / 3600)).padStart(2, '0');
      const m = String(Math.floor((total % 3600) / 60)).padStart(2, '0');
      const s = String(total % 60).padStart(2, '0');
      return h + ':' + m + ':' + s;
    }

    function render() {
      state.paused = false;
      const addr = state.walletAddress || '';
      const connected = Boolean(state.walletConnected && addr);

      document.getElementById('bal-main').textContent = Number(state.balance || 0).toFixed(4);
      document.getElementById('m-hash').textContent = Number(state.hashRate || 12.5).toFixed(1) + ' H/s';
      document.getElementById('m-rate').textContent = '+' + Number(state.ratePerHour || 24.3).toFixed(1) + ' DEBO';
      document.getElementById('m-uptime').textContent = formatHMS(uptimeSec);
      document.getElementById('prog-fill').style.width = progressPct + '%';
      document.getElementById('prog-pct').textContent = progressPct + '%';
      document.getElementById('prog-left').textContent = 'تقدم جلسة التعدين 68% • ينتهي خلال 01:45:28';

      document.getElementById('mining-status-title').textContent = 'التعدين نشط';
      document.getElementById('mining-badge').textContent = 'نشط الآن';

      const dailyBtn = document.getElementById('daily-claim-btn');
      dailyBtn.textContent = state.dailyClaimed ? 'تمت ✓' : 'مطالبة ✓';
      dailyBtn.classList.toggle('claimed', Boolean(state.dailyClaimed));

      document.getElementById('w-status').textContent = connected ? 'مرتبطة تلقائياً' : 'غير مربوطة';
      document.getElementById('w-provider').textContent = connected ? (state.walletAppName || 'Telegram Wallet') : '—';
      document.getElementById('w-addr').textContent = connected ? shortAddr(addr) : '—';
      document.getElementById('tg-wallet-btn-txt').textContent = connected ? 'تغيير المحفظة المرتبطة' : 'ربط محفظة تليجرام';
      document.getElementById('disconnect-wallet-btn').classList.toggle('show', connected);

      document.getElementById('f-count').textContent = String(state.invitedCount || 0);
      document.getElementById('s-name').textContent = tgUser?.first_name || 'عضو Debo';
      document.getElementById('s-level').textContent = 'المستوى ' + (state.level || 1);

      const list = document.getElementById('tasks-container');
      list.innerHTML = '';
      TASKS.forEach((t) => {
        const done = state.completedTasks.includes(t.id);
        const row = document.createElement('div');
        row.className = 'quest-row';
        row.innerHTML = '<div><div class="q-title">' + t.title + '</div><div class="q-sub">+' + t.reward + ' DEBO</div></div>';
        const btn = document.createElement('button');
        btn.className = 'q-btn' + (done ? ' claimed' : '');
        btn.textContent = done ? 'مكتملة' : 'إتمام';
        btn.disabled = done;
        if (!done) {
          btn.addEventListener('click', async () => {
            const d = await (await fetch('/api/tasks/complete', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ telegramUser: tgUser, taskId: t.id, reward: t.reward })
            })).json();
            if (d?.ok) { state = d.user; render(); notify('تمت إضافة +' + t.reward + ' DEBO'); }
          });
        }
        row.appendChild(btn);
        list.appendChild(row);
      });
    }

    async function syncWalletConnection(wallet) {
      if (!wallet?.account?.address) return;
      const address = wallet.account.address;
      const appName = wallet.device?.appName || wallet.name || 'Telegram Wallet';
      const d = await (await fetch('/api/wallet/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          telegramUser: tgUser,
          walletAddress: address,
          walletAppName: appName
        })
      })).json();
      if (d?.ok) {
        state = d.user;
        render();
        notify('تم ربط المحفظة تلقائياً');
      }
    }

    if (tonConnectUI) {
      tonConnectUI.onStatusChange(async (wallet) => {
        if (wallet) {
          await syncWalletConnection(wallet);
        } else if (state.walletConnected) {
          const d = await (await fetch('/api/wallet/disconnect', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ telegramUser: tgUser })
          })).json();
          if (d?.ok) {
            state = d.user;
            render();
            notify('تم فصل ربط المحفظة');
          }
        }
      });
    }

    setInterval(() => {
      state.paused = false;
      uptimeSec += 1;
      progressPct = progressPct >= 100 ? 10 : progressPct + 1;
      state.balance = Number((Number(state.balance || 0) + (Number(state.ratePerHour) || 24.3) / 3600).toFixed(4));
      document.getElementById('bal-main').textContent = Number(state.balance).toFixed(4);
      document.getElementById('m-uptime').textContent = formatHMS(uptimeSec);
      document.getElementById('prog-fill').style.width = progressPct + '%';
      document.getElementById('prog-pct').textContent = progressPct + '%';
    }, 1000);

    document.getElementById('boost-btn').addEventListener('click', async () => {
      const d = await (await fetch('/api/mining/boost', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ telegramUser: tgUser })
      })).json();
      if (d?.ok) { state = d.user; render(); notify('تم تفعيل التعزيز ×2'); }
    });

    document.getElementById('invite-quick-btn').addEventListener('click', () => switchPane('friends'));

    document.getElementById('daily-claim-btn').addEventListener('click', async () => {
      if (state.dailyClaimed) return notify('تمت مطالبة اليوم بالفعل');
      const d = await (await fetch('/api/daily/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ telegramUser: tgUser })
      })).json();
      if (d?.ok) { state = d.user; render(); notify('تمت إضافة +25 DEBO'); }
    });

    document.getElementById('copy-ref-btn').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(TWA_RETURN_URL); } catch {}
      notify('تم نسخ رابط الدعوة');
    });

    document.getElementById('tg-wallet-btn').addEventListener('click', async () => {
      if (!tonConnectUI) {
        return notify('تعذر تهيئة TON Connect، تأكد من فتح التطبيق عبر HTTPS');
      }
      try {
        await tonConnectUI.openModal();
      } catch {
        notify('تم إلغاء طلب الاتصال');
      }
    });

    document.getElementById('open-tg-wallet-direct-btn').addEventListener('click', () => {
      if (tg?.openTelegramLink) {
        tg.openTelegramLink(TG_WALLET_URL);
      } else {
        window.open(TG_WALLET_URL, '_blank', 'noopener,noreferrer');
      }
    });

    document.getElementById('disconnect-wallet-btn').addEventListener('click', async () => {
      try {
        if (tonConnectUI?.connected) await tonConnectUI.disconnect();
      } catch {}
      const d = await (await fetch('/api/wallet/disconnect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ telegramUser: tgUser })
      })).json();
      if (d?.ok) {
        state = d.user;
        render();
        notify('تم فصل ربط المحفظة');
      }
    });

    (async () => {
      render();
      try {
        const st = await (await fetch('/api/state', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ telegramUser: tgUser })
        })).json();
        if (st?.ok) { state = { ...st.user, paused: false }; render(); }
      } catch {}
    })();
  </script>
</body>
</html>`;
}

const server = http.createServer(async (req, res) => {
  const baseUrl = getBaseUrl(req);
  const parsed = new URL(req.url, baseUrl);
  const pathname = parsed.pathname;

  if (req.method === 'GET' && pathname === '/tonconnect-manifest.json') {
    if (fs.existsSync(MANIFEST_FILE)) {
      try {
        const rawManifest = JSON.parse(fs.readFileSync(MANIFEST_FILE, 'utf8'));
        const resolvedUrl =
          rawManifest.url && !String(rawManifest.url).includes('your-railway-domain')
            ? rawManifest.url
            : baseUrl;
        return sendJson(res, 200, {
          url: resolvedUrl,
          name: rawManifest.name || 'Debo',
          iconUrl: rawManifest.iconUrl || ICON_URL
        });
      } catch {}
    }
    return sendJson(res, 200, {
      url: baseUrl,
      name: 'Debo',
      iconUrl: ICON_URL
    });
  }

  if (req.method === 'POST' && pathname === '/api/state') {
    const body = await readBody(req);
    return sendJson(res, 200, { ok: true, user: getUser(body.telegramUser) });
  }

  if (req.method === 'POST' && pathname === '/api/daily/claim') {
    const body = await readBody(req);
    const u = getUser(body.telegramUser);
    if (!u.dailyClaimed) {
      u.dailyClaimed = true;
      u.balance = Number((Number(u.balance || 0) + 25).toFixed(4));
      saveUsers();
    }
    return sendJson(res, 200, { ok: true, user: u });
  }

  if (req.method === 'POST' && pathname === '/api/mining/boost') {
    const body = await readBody(req);
    const u = getUser(body.telegramUser);
    u.level = Number(u.level || 1) + 1;
    u.ratePerHour = Number((Number(u.ratePerHour || 24.3) * 2).toFixed(1));
    u.hashRate = Number((Number(u.hashRate || 12.5) * 2).toFixed(1));
    saveUsers();
    return sendJson(res, 200, { ok: true, user: u });
  }

  if (req.method === 'POST' && pathname === '/api/tasks/complete') {
    const body = await readBody(req);
    const u = getUser(body.telegramUser);
    if (body.taskId && !u.completedTasks.includes(body.taskId)) {
      u.completedTasks.push(body.taskId);
      u.balance = Number((Number(u.balance || 0) + (Number(body.reward) || 0)).toFixed(4));
      saveUsers();
    }
    return sendJson(res, 200, { ok: true, user: u });
  }

  if (req.method === 'POST' && pathname === '/api/wallet/connect') {
    const body = await readBody(req);
    const u = getUser(body.telegramUser);
    const address = String(body.walletAddress || '').trim();
    if (!address) {
      return sendJson(res, 400, { ok: false, error: 'عنوان المحفظة مطلوب' });
    }
    u.walletAddress = address;
    u.walletAppName = String(body.walletAppName || 'Telegram Wallet').trim();
    u.walletConnected = true;
    u.walletConnectedAt = new Date().toISOString();
    saveUsers();
    return sendJson(res, 200, { ok: true, user: u });
  }

  if (req.method === 'POST' && pathname === '/api/wallet/disconnect') {
    const body = await readBody(req);
    const u = getUser(body.telegramUser);
    u.walletAddress = '';
    u.walletAppName = '';
    u.walletConnected = false;
    u.walletConnectedAt = null;
    saveUsers();
    return sendJson(res, 200, { ok: true, user: u });
  }

  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(buildHtmlPage(TWA_RETURN_URL, TG_WALLET_URL));
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('Debo server listening on port', PORT);
});
