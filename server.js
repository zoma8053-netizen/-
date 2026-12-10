const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const PORT = process.env.PORT || 3000;
const ICON_URL = process.env.ICON_URL || 'https://wallet.tg/images/logo-288.png';
const TWA_RETURN_URL = process.env.TWA_RETURN_URL || 'https://t.me/Debo66bot/Debo';
const DATA_FILE = path.join(__dirname, 'debo-users.json');

const users = new Map();

function loadUsers() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
      Object.entries(parsed).forEach(([id, u]) => users.set(id, u));
    }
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
      username: tgUser?.username || '',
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
      walletChain: '',
      walletAppName: '',
      walletConnected: false,
      walletConnectedAt: null
    });
    saveUsers();
  }
  const u = users.get(id);
  if (tgUser?.first_name) u.firstName = tgUser.first_name;
  if (tgUser?.username) u.username = tgUser.username;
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
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch { resolve({}); }
    });
  });
}

function buildHtmlPage(twaReturnUrl) {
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
    .card {
      background: linear-gradient(160deg, var(--card-elev) 0%, var(--card) 100%);
      border: 1px solid var(--line);
      border-radius: 20px;
      padding: 15px;
      box-shadow: 0 14px 32px rgba(0, 0, 0, 0.65);
    }
    .q-title { font-size: 0.95rem; font-weight: 800; color: var(--text); }
    .q-sub { font-size: 0.78rem; color: var(--muted); margin-top: 2px; line-height: 1.5; }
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
  <div id="toast" class="toast"></div>
  <div class="app">
    <div class="card" style="display:flex; flex-direction:column; gap:10px;">
      <div class="q-title" style="color:var(--gold-light);">ربط محفظة تليجرام بحساب Debo</div>
      <div class="q-sub">اضغط على الزر لفتح نافذة الاتصال واختيار محفظة تليجرام (Telegram Wallet) وتأكيد الربط لحفظ العنوان تلقائياً.</div>

      <button id="tg-wallet-btn" class="tg-wallet-btn" type="button">
        <span id="tg-wallet-btn-txt">ربط محفظة تليجرام</span>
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

  <script>
    const tg = window.Telegram?.WebApp || null;
    if (tg) {
      tg.ready();
      tg.expand();
    }
    const tgUser = tg?.initDataUnsafe?.user || null;

    let tonConnectUI = null;
    try {
      if (window.TON_CONNECT_UI) {
        tonConnectUI = new window.TON_CONNECT_UI.TonConnectUI({
          manifestUrl: window.location.origin + '/tonconnect-manifest.json',
          actionsConfiguration: {
            twaReturnUrl: ${JSON.stringify(twaReturnUrl)}
          }
        });
      }
    } catch (err) {
      console.error('TON Connect init error:', err);
    }

    let state = {
      walletAddress: '',
      walletAppName: '',
      walletConnected: false
    };

    function notify(msg) {
      const el = document.getElementById('toast');
      el.textContent = msg;
      el.classList.add('show');
      clearTimeout(notify._t);
      notify._t = setTimeout(() => el.classList.remove('show'), 2500);
    }

    function shortAddr(a) {
      return a && a.length > 12 ? a.slice(0, 7) + '...' + a.slice(-5) : (a || '—');
    }

    function renderWallet() {
      const addr = state.walletAddress || '';
      const connected = Boolean(state.walletConnected && addr);
      document.getElementById('w-status').textContent = connected ? 'مرتبطة تلقائياً' : 'غير مربوطة';
      document.getElementById('w-provider').textContent = connected ? (state.walletAppName || 'Telegram Wallet') : '—';
      document.getElementById('w-addr').textContent = connected ? shortAddr(addr) : '—';
      document.getElementById('tg-wallet-btn-txt').textContent = connected ? 'تغيير المحفظة المرتبطة' : 'ربط محفظة تليجرام';
      document.getElementById('disconnect-wallet-btn').classList.toggle('show', connected);
    }

    async function syncWalletConnection(wallet) {
      if (!wallet?.account?.address) return;
      const address = wallet.account.address;
      const chain = wallet.account.chain || '';
      const appName = wallet.device?.appName || wallet.name || 'Telegram Wallet';

      const res = await fetch('/api/wallet/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          telegramUser: tgUser,
          walletAddress: address,
          walletChain: chain,
          walletAppName: appName
        })
      });
      const d = await res.json();
      if (d?.ok) {
        state = d.user;
        renderWallet();
        notify('تم ربط المحفظة بنجاح');
      }
    }

    if (tonConnectUI) {
      tonConnectUI.onStatusChange(async (wallet) => {
        if (wallet) {
          await syncWalletConnection(wallet);
        } else if (state.walletConnected) {
          const res = await fetch('/api/wallet/disconnect', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ telegramUser: tgUser })
          });
          const d = await res.json();
          if (d?.ok) {
            state = d.user;
            renderWallet();
            notify('تم فصل ربط المحفظة');
          }
        }
      });
    }

    document.getElementById('tg-wallet-btn').addEventListener('click', async () => {
      if (!tonConnectUI) {
        return notify('تعذر تهيئة TON Connect، تأكد من فتح الرابط عبر HTTPS');
      }
      try {
        await tonConnectUI.openModal();
      } catch {
        notify('تم إلغاء طلب الاتصال');
      }
    });

    document.getElementById('disconnect-wallet-btn').addEventListener('click', async () => {
      try {
        if (tonConnectUI?.connected) await tonConnectUI.disconnect();
      } catch {}
      const res = await fetch('/api/wallet/disconnect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ telegramUser: tgUser })
      });
      const d = await res.json();
      if (d?.ok) {
        state = d.user;
        renderWallet();
        notify('تم فصل ربط المحفظة');
      }
    });

    (async () => {
      renderWallet();
      try {
        const res = await fetch('/api/state', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ telegramUser: tgUser })
        });
        const st = await res.json();
        if (st?.ok) {
          state = st.user;
          renderWallet();
        }
        if (tonConnectUI?.wallet && !state.walletConnected) {
          await syncWalletConnection(tonConnectUI.wallet);
        }
      } catch {}
    })();
  </script>
</body>
</html>`;
}

const server = http.createServer(async (req, res) => {
  const parsed = new URL(req.url, getBaseUrl(req));
  const pathname = parsed.pathname;

  if (req.method === 'GET' && pathname === '/tonconnect-manifest.json') {
    const baseUrl = getBaseUrl(req);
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

  if (req.method === 'POST' && pathname === '/api/wallet/connect') {
    const body = await readBody(req);
    const u = getUser(body.telegramUser);
    const address = String(body.walletAddress || '').trim();
    if (!address) {
      return sendJson(res, 400, { ok: false, error: 'عنوان المحفظة مطلوب' });
    }
    u.walletAddress = address;
    u.walletChain = String(body.walletChain || '').trim();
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
    u.walletChain = '';
    u.walletAppName = '';
    u.walletConnected = false;
    u.walletConnectedAt = null;
    saveUsers();
    return sendJson(res, 200, { ok: true, user: u });
  }

  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(buildHtmlPage(TWA_RETURN_URL));
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('Debo server listening on port', PORT);
});
