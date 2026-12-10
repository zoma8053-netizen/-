const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const PORT = process.env.PORT || 3000;
const ICON_URL = process.env.ICON_URL || 'https://wallet.tg/images/logo-288.png';
const TWA_RETURN_URL = 'https://t.me/Debo66bot/Debo';
const UPGRADE_RECEIVER = process.env.UPGRADE_RECEIVER_ADDRESS || 'UQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAM9c';

const users = new Map();

function getUser(tgUser) {
  const id = tgUser?.id ? String(tgUser.id) : 'guest';
  if (!users.has(id)) {
    users.set(id, {
      id,
      firstName: tgUser?.first_name || 'عضو Debo',
      balance: 0,
      pendingMining: 0,
      ratePerHour: 0.08,
      level: 1,
      completedTasks: [],
      wallet: null
    });
  }
  const u = users.get(id);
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
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch { resolve({}); }
    });
  });
}

const HTML_PAGE = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <title>DEBO • Golden Vault</title>
  <script src="https://telegram.org/js/telegram-web-app.js"></script>
  <script src="https://unpkg.com/@tonconnect/ui@latest/dist/tonconnect-ui.min.js"></script>
  <style>
    :root {
      --bg: #030304;
      --obsidian: #0c0c0f;
      --card: #131217;
      --gold-light: #fff3b8;
      --gold: #e8b948;
      --gold-deep: #9c6b12;
      --text: #faf7f0;
      --muted: #9a9280;
      --line: rgba(232, 185, 72, 0.24);
      --green: #2dd4bf;
    }

    * { box-sizing: border-box; margin: 0; padding: 0; font-family: system-ui, -apple-system, Tahoma, sans-serif; -webkit-tap-highlight-color: transparent; }

    body {
      min-height: 100vh;
      background:
        radial-gradient(circle at 15% 10%, rgba(232, 185, 72, 0.16), transparent 40%),
        radial-gradient(circle at 85% 90%, rgba(156, 107, 18, 0.18), transparent 45%),
        var(--bg);
      color: var(--text);
      padding: 14px 14px 32px;
    }

    .wrap { max-width: 440px; margin: 0 auto; display: flex; flex-direction: column; gap: 14px; }

    .vip-card {
      position: relative;
      overflow: hidden;
      border-radius: 24px;
      padding: 20px;
      background: linear-gradient(135deg, #1b1811 0%, #09090b 52%, #19140b 100%);
      border: 1px solid rgba(255, 243, 184, 0.38);
      box-shadow: 0 22px 45px rgba(0, 0, 0, 0.85), inset 0 1px 0 rgba(255, 243, 184, 0.35);
    }

    .vip-card::after {
      content: "";
      position: absolute;
      inset: 0;
      background: linear-gradient(120deg, transparent 30%, rgba(255, 243, 184, 0.08) 50%, transparent 70%);
      pointer-events: none;
    }

    .card-top { display: flex; justify-content: space-between; align-items: center; margin-bottom: 18px; }

    .brand-tag {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      font-weight: 900;
      letter-spacing: 1px;
      font-size: 0.95rem;
      color: var(--gold-light);
    }

    .chip-gold {
      width: 32px;
      height: 22px;
      border-radius: 6px;
      background: linear-gradient(135deg, #fff3b8, #d49b27, #7d5307);
      border: 1px solid rgba(255, 255, 255, 0.45);
    }

    .bal-caption { font-size: 0.78rem; color: var(--muted); }

    .bal-main {
      font-size: 2.5rem;
      font-weight: 900;
      direction: ltr;
      text-align: right;
      margin: 4px 0 16px;
      background: linear-gradient(90deg, #ffffff, var(--gold-light), var(--gold));
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
      font-variant-numeric: tabular-nums;
    }

    .card-footer {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding-top: 12px;
      border-top: 1px solid rgba(232, 185, 72, 0.18);
      font-size: 0.78rem;
    }

    .bento { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }

    .bento-box {
      background: var(--card);
      border: 1px solid var(--line);
      border-radius: 18px;
      padding: 14px;
      box-shadow: 0 10px 25px rgba(0, 0, 0, 0.6);
    }

    .bento-lbl { font-size: 0.74rem; color: var(--muted); margin-bottom: 5px; }
    .bento-val { font-size: 1.05rem; font-weight: 800; color: var(--gold-light); direction: ltr; text-align: right; font-variant-numeric: tabular-nums; }

    .stream-box {
      background: var(--obsidian);
      border: 1px solid var(--line);
      border-radius: 20px;
      padding: 15px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .stream-head { display: flex; justify-content: space-between; align-items: center; font-size: 0.82rem; }

    .track {
      height: 10px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.06);
      overflow: hidden;
      padding: 2px;
      border: 1px solid rgba(232, 185, 72, 0.15);
    }

    .fill {
      height: 100%;
      width: 0%;
      border-radius: 999px;
      background: linear-gradient(90deg, var(--gold-deep), var(--gold), var(--gold-light));
      box-shadow: 0 0 12px rgba(232, 185, 72, 0.65);
      transition: width 0.3s linear;
    }

    .actions-row { display: grid; grid-template-columns: 1.2fr 1fr; gap: 10px; }

    .btn-primary {
      padding: 13px 12px;
      border-radius: 14px;
      border: 1px solid rgba(255, 243, 184, 0.6);
      background: linear-gradient(135deg, #fff3b8, #e8b948 55%, #a87414);
      color: #080602;
      font-weight: 900;
      font-size: 0.88rem;
      cursor: pointer;
      box-shadow: 0 8px 22px rgba(232, 185, 72, 0.28);
    }

    .btn-secondary {
      padding: 12px;
      border-radius: 14px;
      border: 1px solid var(--line);
      background: rgba(232, 185, 72, 0.1);
      color: var(--gold-light);
      font-weight: 800;
      font-size: 0.84rem;
      cursor: pointer;
    }

    .pills {
      display: grid;
      grid-template-columns: 1fr 1fr;
      background: var(--obsidian);
      border: 1px solid var(--line);
      border-radius: 15px;
      padding: 4px;
      gap: 4px;
    }

    .pill {
      padding: 10px;
      border: none;
      border-radius: 11px;
      background: transparent;
      color: var(--muted);
      font-weight: 800;
      font-size: 0.85rem;
      cursor: pointer;
    }

    .pill.active {
      background: linear-gradient(135deg, rgba(232, 185, 72, 0.22), rgba(156, 107, 18, 0.25));
      color: var(--gold-light);
      border: 1px solid rgba(232, 185, 72, 0.35);
    }

    .section { display: none; flex-direction: column; gap: 10px; }
    .section.active { display: flex; }

    .panel {
      background: var(--card);
      border: 1px solid var(--line);
      border-radius: 20px;
      padding: 15px;
      display: flex;
      flex-direction: column;
      gap: 11px;
    }

    .task-card {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      padding: 12px;
      border-radius: 14px;
      background: rgba(255, 255, 255, 0.02);
      border: 1px solid rgba(232, 185, 72, 0.16);
    }

    .t-btn {
      padding: 8px 14px;
      border-radius: 10px;
      border: none;
      background: linear-gradient(135deg, var(--gold-light), var(--gold));
      color: #080602;
      font-weight: 900;
      font-size: 0.8rem;
      cursor: pointer;
    }

    .t-btn.done { background: rgba(45, 212, 191, 0.16); color: var(--green); }

    .info-line {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      padding: 10px 12px;
      border-radius: 12px;
      background: rgba(0, 0, 0, 0.42);
      border: 1px solid rgba(232, 185, 72, 0.14);
      font-size: 0.82rem;
    }

    .addr-input {
      width: 100%;
      padding: 11px 12px;
      border-radius: 12px;
      border: 1px solid var(--line);
      background: #09090c;
      color: var(--text);
      font-size: 0.82rem;
      direction: ltr;
    }

    .toast {
      position: fixed;
      top: 14px;
      left: 50%;
      transform: translateX(-50%);
      background: #1c170c;
      border: 1px solid var(--gold);
      color: var(--gold-light);
      padding: 9px 16px;
      border-radius: 12px;
      font-size: 0.84rem;
      font-weight: 800;
      display: none;
      z-index: 99;
      box-shadow: 0 10px 25px rgba(0, 0, 0, 0.85);
    }
    .toast.show { display: block; }
  </style>
</head>
<body>
  <div id="toast" class="toast"></div>

  <div class="wrap">
    <div class="vip-card">
      <div class="card-top">
        <div class="brand-tag">
          <div class="chip-gold"></div>
          <span>DEBO GOLD VAULT</span>
        </div>
        <span id="u-name" style="font-size:0.82rem; color:var(--gold-light); font-weight:700;">عضو</span>
      </div>

      <div class="bal-caption">الرصيد المتاح</div>
      <div id="bal-total" class="bal-main">0.0000</div>

      <div class="card-footer">
        <span id="u-level" style="color:var(--gold-light); font-weight:700;">المستوى 1</span>
        <span id="w-pill" style="color:var(--muted); direction:ltr;">Wallet: غير مربوط</span>
      </div>
    </div>

    <div class="bento">
      <div class="bento-box">
        <div class="bento-lbl">قيد التعدين الآن</div>
        <div id="bal-pending" class="bento-val">+0.0000</div>
      </div>
      <div class="bento-box">
        <div class="bento-lbl">سرعة التعدين</div>
        <div id="u-rate" class="bento-val">0.08 / h</div>
      </div>
    </div>

    <div class="stream-box">
      <div class="stream-head">
        <span style="color:var(--muted);">دورة التعدين التلقائية</span>
        <span id="sec-label" style="color:var(--gold-light); font-weight:800; direction:ltr;">00s / 60s</span>
      </div>
      <div class="track"><div id="bar-fill" class="fill"></div></div>
      <div class="actions-row">
        <button id="claim-btn" class="btn-primary" type="button">استلام الأرباح</button>
        <button id="upgrade-btn" class="btn-secondary" type="button">ترقية (0.5 TON)</button>
      </div>
    </div>

    <div class="pills">
      <button class="pill active" data-tab="wallet" type="button">محفظة تليجرام (TON)</button>
      <button class="pill" data-tab="tasks" type="button">المهام والمكافآت</button>
    </div>

    <div id="sec-wallet" class="section active">
      <div class="panel">
        <button id="open-tg-direct-btn" class="btn-primary" type="button">فتح محفظة تليجرام (@wallet)</button>
        <button id="tg-connect-btn" class="btn-secondary" type="button">ربط عبر TonConnect</button>
        <div id="tc-btn" style="display:flex; justify-content:center; min-height:36px;"></div>

        <input id="manual-addr" class="addr-input" type="text" placeholder="أو الصق عنوان محفظة TON (UQ... أو EQ...)" />
        <button id="save-addr-btn" class="btn-secondary" type="button">حفظ وعرض رصيد العنوان</button>

        <div class="info-line">
          <span style="color:var(--muted);">العنوان</span>
          <span id="w-addr" style="color:var(--gold-light); direction:ltr; font-weight:700;">غير مربوط</span>
        </div>
        <div class="info-line">
          <span style="color:var(--muted);">رصيد TON</span>
          <span id="w-ton" style="color:var(--gold-light); direction:ltr; font-weight:700;">—</span>
        </div>
        <div class="info-line">
          <span style="color:var(--muted);">رصيد عملة DEBO</span>
          <span id="w-jetton" style="color:var(--gold-light); direction:ltr; font-weight:700;">—</span>
        </div>
      </div>
    </div>

    <div id="sec-tasks" class="section">
      <div id="tasks-box" class="panel"></div>
    </div>
  </div>

  <script>
    const tg = window.Telegram?.WebApp || null;
    if (tg) {
      tg.ready();
      tg.expand();
      try { tg.setHeaderColor('#030304'); tg.setBackgroundColor('#030304'); } catch {}
    }
    const tgUser = tg?.initDataUnsafe?.user || null;

    let receiverAddr = '${UPGRADE_RECEIVER}';
    const TASKS = [
      { id: 't1', title: 'الانضمام إلى قناة Debo الرسمية', reward: 0.25 },
      { id: 't2', title: 'ربط محفظة تليجرام الحقيقية', reward: 0.50 },
      { id: 't3', title: 'تشغيل التعدين اليومي', reward: 0.15 }
    ];

    let state = { balance: 0, pendingMining: 0, ratePerHour: 0.08, level: 1, completedTasks: [], wallet: null };
    let sec = 0;
    let tonUI = null;

    function notify(msg) {
      const t = document.getElementById('toast');
      t.textContent = msg;
      t.classList.add('show');
      clearTimeout(notify._t);
      notify._t = setTimeout(() => t.classList.remove('show'), 2600);
    }

    document.querySelectorAll('.pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.pill').forEach((b) => b.classList.remove('active'));
        document.querySelectorAll('.section').forEach((s) => s.classList.remove('active'));
        btn.classList.add('active');
        document.getElementById('sec-' + btn.dataset.tab).classList.add('active');
      });
    });

    function shortAddr(a) {
      return a && a.length > 10 ? a.slice(0, 6) + '...' + a.slice(-4) : (a || 'غير مربوط');
    }

    async function fetchBalances(wallet) {
      const addr = wallet?.friendlyAddress || wallet?.address;
      if (!addr) {
        document.getElementById('w-ton').textContent = '—';
        document.getElementById('w-jetton').textContent = '—';
        return;
      }
      try {
        const rpc = wallet.chain === -3 ? 'https://testnet.toncenter.com/api/v2/getAddressBalance' : 'https://toncenter.com/api/v2/getAddressBalance';
        const d = await (await fetch(rpc + '?address=' + encodeURIComponent(addr))).json();
        document.getElementById('w-ton').textContent = d?.ok ? (Number(d.result) / 1e9).toFixed(4) + ' TON' : '0.0000 TON';
      } catch { document.getElementById('w-ton').textContent = 'غير متاح'; }

      try {
        const d = await (await fetch('/api/jetton-balance?owner=' + encodeURIComponent(addr))).json();
        document.getElementById('w-jetton').textContent = d?.ok ? d.balance + ' ' + (d.symbol || 'DEBO') : '0.0000 DEBO';
      } catch { document.getElementById('w-jetton').textContent = 'غير متاح'; }
    }

    function render(refreshWallet = false) {
      const addr = state.wallet?.friendlyAddress || state.wallet?.address || '';
      document.getElementById('u-name').textContent = tgUser?.first_name || 'عضو Debo';
      document.getElementById('bal-total').textContent = Number(state.balance || 0).toFixed(4);
      document.getElementById('bal-pending').textContent = '+' + Number(state.pendingMining || 0).toFixed(4);
      document.getElementById('u-level').textContent = 'المستوى ' + state.level;
      document.getElementById('u-rate').textContent = Number(state.ratePerHour || 0.08).toFixed(2) + ' / h';
      document.getElementById('w-pill').textContent = addr ? shortAddr(addr) : 'Wallet: غير مربوط';
      document.getElementById('w-addr').textContent = shortAddr(addr);

      if (refreshWallet) fetchBalances(state.wallet);

      const box = document.getElementById('tasks-box');
      box.innerHTML = '';
      TASKS.forEach((t) => {
        const done = state.completedTasks.includes(t.id);
        const row = document.createElement('div');
        row.className = 'task-card';
        row.innerHTML = '<div><div style="font-size:0.86rem; font-weight:700;">' + t.title + '</div><div style="font-size:0.78rem; color:var(--gold); margin-top:3px;">+' + t.reward.toFixed(2) + '</div></div>';
        const btn = document.createElement('button');
        btn.className = 't-btn' + (done ? ' done' : '');
        btn.textContent = done ? 'مكتملة' : 'إتمام';
        btn.disabled = done;
        if (!done) {
          btn.addEventListener('click', async () => {
            const d = await (await fetch('/api/tasks/complete', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ telegramUser: tgUser, taskId: t.id, reward: t.reward })
            })).json();
            if (d?.ok) { state = d.user; render(false); notify('تمت المهمة +' + t.reward); }
          });
        }
        row.appendChild(btn);
        box.appendChild(row);
      });
    }

    setInterval(() => {
      state.pendingMining = Number((Number(state.pendingMining || 0) + (Number(state.ratePerHour) || 0.08) / 3600).toFixed(4));
      sec = (sec + 1) % 60;
      document.getElementById('bal-pending').textContent = '+' + Number(state.pendingMining || 0).toFixed(4);
      document.getElementById('sec-label').textContent = String(sec).padStart(2, '0') + 's / 60s';
      document.getElementById('bar-fill').style.width = Math.round((sec / 60) * 100) + '%';
    }, 1000);

    document.getElementById('claim-btn').addEventListener('click', async () => {
      const d = await (await fetch('/api/mining/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ telegramUser: tgUser })
      })).json();
      if (d?.ok) { state = d.user; sec = 0; render(false); notify('تم استلام الأرباح'); }
    });

    document.getElementById('upgrade-btn').addEventListener('click', async () => {
      if (!tonUI || !(state.wallet?.address)) return notify('اربط المحفظة أولاً');
      try {
        const tx = await tonUI.sendTransaction({
          validUntil: Math.floor(Date.now() / 1000) + 300,
          messages: [{ address: receiverAddr, amount: '500000000' }]
        });
        const d = await (await fetch('/api/mining/upgrade', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ telegramUser: tgUser, boc: tx?.boc })
        })).json();
        if (d?.ok) { state = d.user; render(true); notify('تمت الترقية للمستوى ' + state.level); }
      } catch { notify('تم إلغاء المعاملة'); }
    });

    document.getElementById('open-tg-direct-btn').addEventListener('click', () => {
      const url = 'https://t.me/wallet?attach=wallet';
      if (tg?.openTelegramLink) {
        tg.openTelegramLink(url);
      } else {
        window.open(url, '_blank');
      }
    });

    document.getElementById('save-addr-btn').addEventListener('click', async () => {
      const raw = (document.getElementById('manual-addr').value || '').trim();
      if (!raw || raw.length < 24) return notify('أدخل عنوان TON صحيح');
      const w = { address: raw, friendlyAddress: raw, chain: -239, appName: 'Telegram Wallet' };
      state.wallet = w;
      render(true);
      await fetch('/api/wallet/link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ telegramUser: tgUser, account: w })
      });
      notify('تم حفظ العنوان وعرض الرصيد');
    });

    async function start() {
      render(false);
      try {
        const st = await (await fetch('/api/state', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ telegramUser: tgUser })
        })).json();
        if (st?.ok) { state = st.user; render(true); }
      } catch {}

      try {
        tonUI = new TON_CONNECT_UI.TonConnectUI({
          manifestUrl: window.location.origin + '/tonconnect-manifest.json',
          buttonRootId: 'tc-btn',
          uiPreferences: { theme: TON_CONNECT_UI.THEME.DARK },
          actionsConfiguration: { twaReturnUrl: '${TWA_RETURN_URL}' }
        });

        document.getElementById('tg-connect-btn').addEventListener('click', async () => {
          try { await tonUI.openModal(); } catch { notify('استخدم زر فتح محفظة تليجرام أو حفظ العنوان'); }
        });

        tonUI.onStatusChange(async (wallet) => {
          if (!wallet?.account?.address) return;
          const friendlyAddress = TON_CONNECT_UI.toUserFriendlyAddress
            ? TON_CONNECT_UI.toUserFriendlyAddress(wallet.account.address, wallet.account.chain === -3)
            : wallet.account.address;
          const w = { address: wallet.account.address, friendlyAddress, chain: wallet.account.chain, appName: wallet.device?.appName || 'Wallet' };
          state.wallet = w;
          render(true);
          await fetch('/api/wallet/link', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ telegramUser: tgUser, account: w })
          });
          notify('تم ربط المحفظة بنجاح');
        });
      } catch {}
    }

    start();
  </script>
</body>
</html>`;

const server = http.createServer(async (req, res) => {
  const parsed = new URL(req.url, getBaseUrl(req));
  const pathname = parsed.pathname;

  if (req.method === 'GET' && pathname === '/tonconnect-manifest.json') {
    const manifestFile = path.join(__dirname, 'tonconnect-manifest.json');
    if (fs.existsSync(manifestFile)) {
      try {
        const content = fs.readFileSync(manifestFile, 'utf8');
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Access-Control-Allow-Origin': '*'
        });
        return res.end(content);
      } catch {}
    }
    const baseUrl = getBaseUrl(req);
    return sendJson(res, 200, {
      url: baseUrl,
      name: 'Debo',
      iconUrl: ICON_URL
    });
  }

  if (req.method === 'GET' && pathname === '/api/config') {
    const baseUrl = getBaseUrl(req);
    return sendJson(res, 200, {
      manifestUrl: `${baseUrl}/tonconnect-manifest.json`,
      twaReturnUrl: TWA_RETURN_URL,
      upgradeReceiverAddress: UPGRADE_RECEIVER
    });
  }

  if (req.method === 'GET' && pathname === '/api/jetton-balance') {
    return sendJson(res, 200, { ok: true, balance: '0.0000', symbol: 'DEBO' });
  }

  if (req.method === 'POST' && pathname === '/api/state') {
    const body = await readBody(req);
    return sendJson(res, 200, { ok: true, user: getUser(body.telegramUser) });
  }

  if (req.method === 'POST' && pathname === '/api/mining/claim') {
    const body = await readBody(req);
    const u = getUser(body.telegramUser);
    const claimed = Number((Number(u.pendingMining) || 0).toFixed(4));
    u.balance = Number((Number(u.balance) + claimed).toFixed(4));
    u.pendingMining = 0;
    return sendJson(res, 200, { ok: true, claimed, user: u });
  }

  if (req.method === 'POST' && pathname === '/api/mining/upgrade') {
    const body = await readBody(req);
    const u = getUser(body.telegramUser);
    if (!body.boc) return sendJson(res, 400, { ok: false, error: 'معاملة غير مكتملة' });
    u.level = Number(u.level || 1) + 1;
    u.ratePerHour = Number((Number(u.ratePerHour || 0.08) + 0.08).toFixed(2));
    return sendJson(res, 200, { ok: true, user: u });
  }

  if (req.method === 'POST' && pathname === '/api/tasks/complete') {
    const body = await readBody(req);
    const u = getUser(body.telegramUser);
    if (body.taskId && !u.completedTasks.includes(body.taskId)) {
      u.completedTasks.push(body.taskId);
      u.balance = Number((Number(u.balance) + (Number(body.reward) || 0)).toFixed(4));
    }
    return sendJson(res, 200, { ok: true, user: u });
  }

  if (req.method === 'POST' && pathname === '/api/wallet/link') {
    const body = await readBody(req);
    const u = getUser(body.telegramUser);
    u.wallet = body.account || null;
    return sendJson(res, 200, { ok: true, user: u });
  }

  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(HTML_PAGE);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('Debo server listening on port', PORT);
});
