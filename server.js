const express = require('express');
const app = express();

const PORT = process.env.PORT || 3000;
const PUBLIC_URL = process.env.PUBLIC_URL || 'https://YOUR-HOST-URL.com';
const ICON_URL = process.env.ICON_URL || `${PUBLIC_URL}/debo-icon.png`;
const TWA_RETURN_URL = process.env.TWA_RETURN_URL || 'https://t.me/Debo66bot/Debo';
const UPGRADE_RECEIVER_ADDRESS =
  process.env.UPGRADE_RECEIVER_ADDRESS || 'UQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAM9c';

app.use(express.json());

const users = new Map();

function getUser(tgUser) {
  const id = tgUser?.id ? String(tgUser.id) : 'guest';
  if (!users.has(id)) {
    users.set(id, {
      id,
      firstName: tgUser?.first_name || 'عضو',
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

app.get('/tonconnect-manifest.json', (req, res) => {
  res.json({
    url: PUBLIC_URL,
    name: 'Debo',
    iconUrl: ICON_URL
  });
});

app.get('/api/config', (req, res) => {
  res.json({
    manifestUrl: `${PUBLIC_URL}/tonconnect-manifest.json`,
    twaReturnUrl: TWA_RETURN_URL,
    upgradeReceiverAddress: UPGRADE_RECEIVER_ADDRESS
  });
});

app.post('/api/state', (req, res) => {
  res.json({ ok: true, user: getUser(req.body?.telegramUser) });
});

app.post('/api/mining/claim', (req, res) => {
  const u = getUser(req.body?.telegramUser);
  const claimed = Number((Number(u.pendingMining) || 0).toFixed(4));
  u.balance = Number((Number(u.balance) + claimed).toFixed(4));
  u.pendingMining = 0;
  res.json({ ok: true, claimed, user: u });
});

app.post('/api/mining/upgrade', (req, res) => {
  const u = getUser(req.body?.telegramUser);
  if (!req.body?.boc) {
    return res.status(400).json({ ok: false, error: 'معاملة غير مكتملة' });
  }
  u.level = Number(u.level || 1) + 1;
  u.ratePerHour = Number((Number(u.ratePerHour || 0.08) + 0.08).toFixed(2));
  res.json({ ok: true, user: u });
});

app.post('/api/tasks/complete', (req, res) => {
  const u = getUser(req.body?.telegramUser);
  const { taskId, reward } = req.body || {};
  if (taskId && !u.completedTasks.includes(taskId)) {
    u.completedTasks.push(taskId);
    u.balance = Number((Number(u.balance) + (Number(reward) || 0)).toFixed(4));
  }
  res.json({ ok: true, user: u });
});

app.post('/api/wallet/link', (req, res) => {
  const u = getUser(req.body?.telegramUser);
  u.wallet = req.body?.account || null;
  res.json({ ok: true, user: u });
});

app.get('/api/jetton-balance', (req, res) => {
  res.json({ ok: true, balance: '0.0000', symbol: 'DEBO' });
});

app.get('/', (req, res) => {
  res.type('html').send(`<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Debo</title>
  <script src="https://telegram.org/js/telegram-web-app.js"></script>
  <script src="https://unpkg.com/@tonconnect/ui@latest/dist/tonconnect-ui.min.js"></script>
  <style>
    :root {
      --bg: #050507;
      --card: #121116;
      --gold: #f0c456;
      --gold-dark: #b8841c;
      --text: #fbf8f1;
      --muted: #a69f8c;
      --border: rgba(240, 196, 86, 0.28);
    }
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: system-ui, Tahoma, sans-serif; }
    body { min-height: 100vh; background: var(--bg); color: var(--text); padding: 16px 16px 86px; }
    .app { max-width: 450px; margin: 0 auto; display: flex; flex-direction: column; gap: 14px; }
    .box { background: var(--card); border: 1px solid var(--border); border-radius: 20px; padding: 16px; }
    .top { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
    .gold-txt { color: var(--gold); font-weight: 800; }
    .muted { color: var(--muted); font-size: 0.82rem; }
    .big-num { font-size: 2rem; font-weight: 900; color: var(--gold); text-align: center; margin: 10px 0; direction: ltr; }
    .sub-num { text-align: center; color: var(--muted); font-size: 0.9rem; margin-bottom: 14px; direction: ltr; }
    .btn { width: 100%; padding: 13px; border-radius: 14px; border: none; font-weight: 800; font-size: 0.92rem; cursor: pointer; }
    .btn-gold { background: linear-gradient(135deg, #fff0b3, var(--gold), var(--gold-dark)); color: #090702; }
    .btn-dark { background: rgba(240,196,86,0.12); color: var(--gold); border: 1px solid var(--border); margin-top: 10px; }
    .task { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 12px; border: 1px solid var(--border); border-radius: 14px; margin-top: 10px; }
    .task-btn { padding: 8px 14px; border-radius: 10px; border: none; background: var(--gold); color: #090702; font-weight: 800; cursor: pointer; }
    .task-btn.done { background: rgba(52,211,153,0.18); color: #34d399; }
    .view { display: none; }
    .view.active { display: block; }
    .nav { position: fixed; bottom: 0; left: 0; right: 0; background: #09090c; border-top: 1px solid var(--border); display: grid; grid-template-columns: repeat(3, 1fr); padding: 10px; }
    .nav button { background: none; border: none; color: var(--muted); font-weight: 700; cursor: pointer; }
    .nav button.active { color: var(--gold); }
    .toast { position: fixed; top: 14px; left: 50%; transform: translateX(-50%); background: #1e190d; color: var(--gold); border: 1px solid var(--border); padding: 10px 16px; border-radius: 12px; display: none; z-index: 50; font-weight: 700; }
    .toast.show { display: block; }
  </style>
</head>
<body>
  <div id="toast" class="toast"></div>
  <div class="app">
    <div class="box top">
      <div>
        <div id="u-name" class="gold-txt">عضو</div>
        <div id="u-sub" class="muted">المستوى 1 • 0.08/ساعة</div>
      </div>
      <div id="u-wallet" class="muted" style="direction:ltr;">غير مربوط</div>
    </div>

    <div id="tab-mining" class="view active">
      <div class="box">
        <div class="muted" style="text-align:center;">الرصيد الكلي</div>
        <div id="bal-total" class="big-num">0.0000</div>
        <div id="bal-pending" class="sub-num">قيد التعدين: +0.0000 (0s/60s)</div>
        <button id="claim-btn" class="btn btn-gold" type="button">استلام الأرباح</button>
        <button id="upgrade-btn" class="btn btn-dark" type="button">ترقية المستوى (0.50 TON)</button>
      </div>
    </div>

    <div id="tab-tasks" class="view">
      <div class="box">
        <div class="gold-txt">المهام</div>
        <div id="tasks-list"></div>
      </div>
    </div>

    <div id="tab-wallet" class="view">
      <div class="box">
        <div class="gold-txt" style="margin-bottom:10px;">محفظة تليجرام (TON)</div>
        <button id="tg-wallet-btn" class="btn btn-gold" type="button" style="margin-bottom:10px;">ربط محفظة تليجرام</button>
        <div id="tc-btn" style="display:flex; justify-content:center; margin-bottom:12px;"></div>
        <div class="muted">العنوان: <span id="w-addr" style="color:var(--text); direction:ltr; word-break:break-all;">غير مربوط</span></div>
        <div class="muted" style="margin-top:8px;">رصيد TON: <span id="w-ton" style="color:var(--gold);">—</span></div>
        <div class="muted" style="margin-top:8px;">رصيد العملة: <span id="w-jetton" style="color:var(--gold);">—</span></div>
      </div>
    </div>
  </div>

  <div class="nav">
    <button class="active" data-t="mining" type="button">التعدين</button>
    <button data-t="tasks" type="button">المهام</button>
    <button data-t="wallet" type="button">المحفظة</button>
  </div>

  <script>
    const tg = window.Telegram?.WebApp || null;
    if (tg) { tg.ready(); tg.expand(); }
    const tgUser = tg?.initDataUnsafe?.user || null;

    let receiverAddr = '${UPGRADE_RECEIVER_ADDRESS}';
    const TASKS = [
      { id: 't1', title: 'الانضمام إلى القناة الرسمية', reward: 0.25 },
      { id: 't2', title: 'ربط محفظة تليجرام', reward: 0.50 }
    ];

    let state = { balance: 0, pendingMining: 0, ratePerHour: 0.08, level: 1, completedTasks: [], wallet: null };
    let sec = 0;
    let tonUI = null;

    function toast(msg) {
      const el = document.getElementById('toast');
      el.textContent = msg;
      el.classList.add('show');
      setTimeout(() => el.classList.remove('show'), 2400);
    }

    document.querySelectorAll('.nav button').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.nav button').forEach((b) => b.classList.remove('active'));
        document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
        btn.classList.add('active');
        document.getElementById('tab-' + btn.dataset.t).classList.add('active');
      });
    });

    function shortAddr(a) {
      return a && a.length > 10 ? a.slice(0, 6) + '...' + a.slice(-4) : (a || 'غير مربوط');
    }

    async function loadBalances(wallet) {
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
        document.getElementById('w-jetton').textContent = d?.ok ? d.balance + ' ' + (d.symbol || '') : '0.0000';
      } catch { document.getElementById('w-jetton').textContent = 'غير متاح'; }
    }

    function render(updateBal = false) {
      const addr = state.wallet?.friendlyAddress || state.wallet?.address || '';
      document.getElementById('u-name').textContent = tgUser?.first_name || 'عضو';
      document.getElementById('u-sub').textContent = 'المستوى ' + state.level + ' • ' + Number(state.ratePerHour).toFixed(2) + '/ساعة';
      document.getElementById('u-wallet').textContent = shortAddr(addr);
      document.getElementById('bal-total').textContent = Number(state.balance || 0).toFixed(4);
      document.getElementById('bal-pending').textContent = 'قيد التعدين: +' + Number(state.pendingMining || 0).toFixed(4) + ' (' + sec + 's/60s)';
      document.getElementById('upgrade-btn').textContent = 'ترقية إلى المستوى ' + (Number(state.level || 1) + 1) + ' (0.50 TON)';
      document.getElementById('w-addr').textContent = addr || 'غير مربوط';

      if (updateBal) loadBalances(state.wallet);

      const list = document.getElementById('tasks-list');
      list.innerHTML = '';
      TASKS.forEach((t) => {
        const done = state.completedTasks.includes(t.id);
        const row = document.createElement('div');
        row.className = 'task';
        row.innerHTML = '<div><div>' + t.title + '</div><div class="gold-txt" style="font-size:0.8rem;">+' + t.reward.toFixed(2) + '</div></div>';
        const b = document.createElement('button');
        b.className = 'task-btn' + (done ? ' done' : '');
        b.textContent = done ? 'مكتملة' : 'إتمام';
        b.disabled = done;
        if (!done) {
          b.addEventListener('click', async () => {
            const d = await (await fetch('/api/tasks/complete', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ telegramUser: tgUser, taskId: t.id, reward: t.reward })
            })).json();
            if (d?.ok) { state = d.user; render(false); toast('تمت المهمة'); }
          });
        }
        row.appendChild(b);
        list.appendChild(row);
      });
    }

    setInterval(() => {
      state.pendingMining = Number((Number(state.pendingMining || 0) + (Number(state.ratePerHour) || 0.08) / 3600).toFixed(4));
      sec = (sec + 1) % 60;
      document.getElementById('bal-pending').textContent = 'قيد التعدين: +' + Number(state.pendingMining || 0).toFixed(4) + ' (' + sec + 's/60s)';
    }, 1000);

    document.getElementById('claim-btn').addEventListener('click', async () => {
      const d = await (await fetch('/api/mining/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ telegramUser: tgUser })
      })).json();
      if (d?.ok) { state = d.user; sec = 0; render(false); toast('تم استلام الأرباح'); }
    });

    document.getElementById('upgrade-btn').addEventListener('click', async () => {
      if (!tonUI || !(state.wallet?.address)) return toast('اربط المحفظة أولاً');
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
        if (d?.ok) { state = d.user; render(true); toast('تمت الترقية'); }
      } catch { toast('تم إلغاء المعاملة'); }
    });

    async function init() {
      render(false);
      try {
        const st = await (await fetch('/api/state', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ telegramUser: tgUser })
        })).json();
        if (st?.ok) { state = st.user; render(true); }
      } catch {}

      let manifestUrl = window.location.origin + '/tonconnect-manifest.json';
      let twaReturnUrl = '${TWA_RETURN_URL}';
      try {
        const cfg = await (await fetch('/api/config')).json();
        if (cfg.manifestUrl) manifestUrl = cfg.manifestUrl;
        if (cfg.twaReturnUrl) twaReturnUrl = cfg.twaReturnUrl;
        if (cfg.upgradeReceiverAddress) receiverAddr = cfg.upgradeReceiverAddress;
      } catch {}

      tonUI = new TON_CONNECT_UI.TonConnectUI({
        manifestUrl,
        buttonRootId: 'tc-btn',
        uiPreferences: { theme: TON_CONNECT_UI.THEME.DARK },
        walletsListConfiguration: {
          includeWallets: [{
            appName: 'telegram-wallet',
            name: 'Wallet',
            imageUrl: 'https://wallet.tg/images/logo-288.png',
            aboutUrl: 'https://wallet.tg/',
            universalLink: 'https://t.me/wallet?attach=wallet',
            bridgeUrl: 'https://bridge.tonapi.io/bridge',
            platforms: ['ios', 'android', 'macos', 'windows', 'linux']
          }]
        },
        actionsConfiguration: { twaReturnUrl }
      });

      document.getElementById('tg-wallet-btn').addEventListener('click', () => {
        tonUI.openSingleWalletModal({ jsBridgeKey: 'telegramWallet' }).catch(() => tonUI.openModal());
      });

      tonUI.onStatusChange(async (wallet) => {
        if (!wallet?.account?.address) { state.wallet = null; render(true); return; }
        const friendlyAddress = TON_CONNECT_UI.toUserFriendlyAddress
          ? TON_CONNECT_UI.toUserFriendlyAddress(wallet.account.address, wallet.account.chain === -3)
          : wallet.account.address;
        const w = { address: wallet.account.address, friendlyAddress, chain: wallet.account.chain, appName: wallet.device?.appName || 'Telegram Wallet' };
        state.wallet = w;
        render(true);
        await fetch('/api/wallet/link', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ telegramUser: tgUser, account: w })
        });
        toast('تم ربط المحفظة');
      });
    }

    init();
  </script>
</body>
</html>`);
});

app.listen(PORT, () => console.log('Server running on', PORT));
