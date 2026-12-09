require('dotenv').config();
const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const crypto = require('crypto');
const initSqlJs = require('sql.js');

const app = express();
app.use(cors());
app.use(express.json());

const BOT_TOKEN = process.env.BOT_TOKEN || '';
const DB_PATH = path.join(__dirname, 'miner.db');
let db;

function saveDb() {
  const data = db.export();
  fs.writeFileSync(DB_PATH, Buffer.from(data));
}

function queryAll(sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject());
  }
  stmt.free();
  return rows;
}

function queryOne(sql, params = []) {
  const rows = queryAll(sql, params);
  return rows[0] || null;
}

function runSql(sql, params = []) {
  db.run(sql, params);
  saveDb();
}

function verifyTelegramInitData(initData) {
  if (!BOT_TOKEN || !initData) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return null;
  params.delete('hash');

  const dataCheckString = Array.from(params.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');

  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest();
  const calculatedHash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

  if (calculatedHash !== hash) return null;
  const userStr = params.get('user');
  return userStr ? JSON.parse(userStr) : null;
}

function authMiddleware(req, res, next) {
  const initData = req.headers['x-telegram-init-data'];
  if (BOT_TOKEN) {
    const tgUser = verifyTelegramInitData(initData);
    if (!tgUser) return res.status(401).json({ error: 'بيانات تليجرام غير صالحة' });
    req.tgUser = { id: String(tgUser.id), username: tgUser.username || tgUser.first_name || 'User' };
  } else {
    const devId = req.headers['x-dev-user-id'] || '8844685081';
    req.tgUser = { id: String(devId), username: 'Hashem' };
  }
  next();
}

function calculatePending(user) {
  const now = Date.now();
  const elapsedHours = Math.min((now - Number(user.last_claim_at)) / 3600000, 24);
  const pending = Math.max(0, elapsedHours * Number(user.rate_per_hour));
  return Number(pending.toFixed(6));
}

async function startServer() {
  const SQL = await initSqlJs();
  if (fs.existsSync(DB_PATH)) {
    const fileBuffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }

  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      telegram_id TEXT PRIMARY KEY,
      username TEXT,
      balance REAL DEFAULT 0,
      level INTEGER DEFAULT 1,
      rate_per_hour REAL DEFAULT 0.08,
      last_claim_at INTEGER NOT NULL,
      referred_by TEXT,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      reward REAL NOT NULL,
      url TEXT
    );

    CREATE TABLE IF NOT EXISTS user_tasks (
      telegram_id TEXT,
      task_id TEXT,
      completed_at INTEGER,
      PRIMARY KEY (telegram_id, task_id)
    );
  `);

  const countRow = queryOne('SELECT COUNT(*) as c FROM tasks');
  if (!countRow || Number(countRow.c) === 0) {
    runSql(
      'INSERT INTO tasks (id, title, reward, url) VALUES (?, ?, ?, ?), (?, ?, ?, ?)',
      [
        'join_channel', 'الانضمام إلى القناة الرسمية', 0.5, 'https://t.me/telegram',
        'daily_check', 'تسجيل الدخول اليومي', 0.25, ''
      ]
    );
  } else {
    saveDb();
  }

  app.post('/api/auth', authMiddleware, (req, res) => {
    const { id, username } = req.tgUser;
    const { ref } = req.body || {};
    const now = Date.now();

    let user = queryOne('SELECT * FROM users WHERE telegram_id = ?', [id]);
    if (!user) {
      const validRef = ref && String(ref) !== id ? String(ref) : null;
      runSql(
        `INSERT INTO users (telegram_id, username, balance, level, rate_per_hour, last_claim_at, referred_by, created_at)
         VALUES (?, ?, 0, 1, 0.08, ?, ?, ?)`,
        [id, username, now, validRef, now]
      );

      if (validRef) {
        runSql('UPDATE users SET balance = ROUND(balance + 0.20, 6) WHERE telegram_id = ?', [validRef]);
      }
      user = queryOne('SELECT * FROM users WHERE telegram_id = ?', [id]);
    }

    const refRow = queryOne('SELECT COUNT(*) as c FROM users WHERE referred_by = ?', [id]);
    res.json({
      user: {
        ...user,
        pending: calculatePending(user),
        referrals_count: refRow ? Number(refRow.c) : 0
      }
    });
  });

  app.post('/api/claim', authMiddleware, (req, res) => {
    const { id } = req.tgUser;
    const user = queryOne('SELECT * FROM users WHERE telegram_id = ?', [id]);
    if (!user) return res.status(404).json({ error: 'المستخدم غير موجود' });

    const claimed = calculatePending(user);
    if (claimed < 0.0001) {
      return res.status(400).json({ error: 'المبلغ المتراكم صغير جداً للاستلام حالياً' });
    }

    const now = Date.now();
    const newBalance = Number((Number(user.balance) + claimed).toFixed(6));
    runSql('UPDATE users SET balance = ?, last_claim_at = ? WHERE telegram_id = ?', [newBalance, now, id]);

    res.json({
      claimed,
      balance: newBalance,
      last_claim_at: now
    });
  });

  app.post('/api/upgrade', authMiddleware, (req, res) => {
    const { id } = req.tgUser;
    const user = queryOne('SELECT * FROM users WHERE telegram_id = ?', [id]);
    if (!user) return res.status(404).json({ error: 'المستخدم غير موجود' });

    const upgradeCost = Number((Number(user.level) * 1.5).toFixed(4));
    if (Number(user.balance) < upgradeCost) {
      return res.status(400).json({ error: `الرصيد غير كافٍ. التكلفة: ${upgradeCost}` });
    }

    const pending = calculatePending(user);
    const now = Date.now();
    const newBalance = Number((Number(user.balance) + pending - upgradeCost).toFixed(6));
    const newLevel = Number(user.level) + 1;
    const newRate = Number((Number(user.rate_per_hour) + 0.08).toFixed(4));

    runSql(
      'UPDATE users SET balance = ?, level = ?, rate_per_hour = ?, last_claim_at = ? WHERE telegram_id = ?',
      [newBalance, newLevel, newRate, now, id]
    );

    res.json({ level: newLevel, rate_per_hour: newRate, balance: newBalance });
  });

  app.get('/api/tasks', authMiddleware, (req, res) => {
    const { id } = req.tgUser;
    const tasks = queryAll(
      `SELECT t.*, CASE WHEN ut.task_id IS NOT NULL THEN 1 ELSE 0 END as completed
       FROM tasks t
       LEFT JOIN user_tasks ut ON t.id = ut.task_id AND ut.telegram_id = ?`,
      [id]
    );
    res.json({ tasks });
  });

  app.post('/api/tasks/complete', authMiddleware, (req, res) => {
    const { id } = req.tgUser;
    const { taskId } = req.body || {};
    const task = queryOne('SELECT * FROM tasks WHERE id = ?', [taskId]);
    if (!task) return res.status(404).json({ error: 'المهمة غير موجودة' });

    const already = queryOne('SELECT 1 as ok FROM user_tasks WHERE telegram_id = ? AND task_id = ?', [id, taskId]);
    if (already) return res.status(400).json({ error: 'تم إكمال هذه المهمة مسبقاً' });

    const now = Date.now();
    runSql('INSERT INTO user_tasks (telegram_id, task_id, completed_at) VALUES (?, ?, ?)', [id, taskId, now]);
    runSql('UPDATE users SET balance = ROUND(balance + ?, 6) WHERE telegram_id = ?', [Number(task.reward), id]);

    const updated = queryOne('SELECT balance FROM users WHERE telegram_id = ?', [id]);
    res.json({ reward: task.reward, balance: updated.balance });
  });

  app.use(express.static(path.join(__dirname, "public")));
const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
}

startServer();
