const express = require("express");
const path = require("path");
const fs = require("fs");

const app = express();
const PORT = process.env.PORT || 8080;

// معدل التعدين التلقائي في الخلفية: 0.0100 لكل 5 ثوانٍ = 0.0020 في الثانية
const RATE_PER_SECOND = 0.01 / 5;
const MAX_OFFLINE_SECONDS = 24 * 60 * 60; // حد أقصى 24 ساعة تراكم بدون فتح

// استخدام /data إذا كان Railway Volume مفعلاً، وإلا استخدام مجلد المشروع كاحتياطي
const DATA_DIR = fs.existsSync("/data") ? "/data" : path.join(__dirname, "data");
const DB_FILE = path.join(DATA_DIR, "users.json");

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function loadUsers() {
  ensureDataDir();
  if (!fs.existsSync(DB_FILE)) {
    return new Map();
  }
  try {
    const raw = fs.readFileSync(DB_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return new Map(Object.entries(parsed || {}));
  } catch (_) {
    return new Map();
  }
}

function saveUsers() {
  try {
    ensureDataDir();
    const obj = Object.fromEntries(users.entries());
    fs.writeFileSync(DB_FILE, JSON.stringify(obj, null, 2), "utf8");
  } catch (err) {
    console.error("Failed to save users.json:", err.message);
  }
}

const users = loadUsers();

function getOrCreateUser(userId, username = null) {
  const key = String(userId || "guest");
  const now = Date.now();

  if (!users.has(key)) {
    users.set(key, {
      userId: key,
      username,
      balance: 0,
      lastUpdate: now,
      isMining: true
    });
  }

  const user = users.get(key);
  if (username) user.username = username;

  if (user.isMining) {
    const elapsedSeconds = Math.min(
      Math.max(0, (now - user.lastUpdate) / 1000),
      MAX_OFFLINE_SECONDS
    );
    user.balance += elapsedSeconds * RATE_PER_SECOND;
  }

  user.lastUpdate = now;
  saveUsers();
  return user;
}

app.get("/api/state", (req, res) => {
  const user = getOrCreateUser(req.query.userId, req.query.username);
  res.json({
    ok: true,
    userId: user.userId,
    username: user.username,
    balance: Number(user.balance.toFixed(4)),
    isMining: user.isMining,
    ratePerSecond: RATE_PER_SECOND
  });
});

app.post("/api/mine", (req, res) => {
  const { userId, username, bonus = 0, isMining } = req.body || {};
  const user = getOrCreateUser(userId, username);

  if (typeof isMining === "boolean") {
    user.isMining = isMining;
  }

  if (typeof bonus === "number" && bonus > 0) {
    user.balance += bonus;
  }

  user.lastUpdate = Date.now();
  saveUsers();

  res.json({
    ok: true,
    balance: Number(user.balance.toFixed(4)),
    isMining: user.isMining
  });
});

app.post("/api/claim", (req, res) => {
  const { userId, username } = req.body || {};
  const user = getOrCreateUser(userId, username);
  user.lastUpdate = Date.now();
  saveUsers();

  res.json({
    ok: true,
    claimedBalance: Number(user.balance.toFixed(4)),
    isMining: user.isMining
  });
});

app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Server running on port ${PORT} using storage: ${DB_FILE}`);
});
