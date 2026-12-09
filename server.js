const express = require("express");
const path = require("path");
const fs = require("fs");

const app = express();
const PORT = process.env.PORT || 8080;

const RATE_PER_SECOND = 0.01 / 5;
const MAX_OFFLINE_SECONDS = 24 * 60 * 60;

const DATA_DIR = fs.existsSync("/data") ? "/data" : path.join(__dirname, "data");
const DB_FILE = path.join(DATA_DIR, "users.json");

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

function loadUsers() {
  try {
    if (!fs.existsSync(DB_FILE)) return new Map();
    const raw = fs.readFileSync(DB_FILE, "utf8");
    return new Map(Object.entries(JSON.parse(raw || "{}")));
  } catch (_) {
    return new Map();
  }
}

function saveUsers() {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(DB_FILE, JSON.stringify(Object.fromEntries(users), null, 2), "utf8");
  } catch (err) {
    console.error("Save error:", err.message);
  }
}

const users = loadUsers();

function getUser(userId, username = null) {
  const key = String(userId || "guest");
  const now = Date.now();

  if (!users.has(key)) {
    users.set(key, {
      userId: key,
      username: username || null,
      balance: 0,
      walletAddress: "",
      isMining: true,
      lastUpdate: now
    });
  }

  const user = users.get(key);
  if (username) user.username = username;

  if (user.isMining) {
    const elapsed = Math.min(Math.max(0, (now - user.lastUpdate) / 1000), MAX_OFFLINE_SECONDS);
    user.balance += elapsed * RATE_PER_SECOND;
  }

  user.lastUpdate = now;
  saveUsers();
  return user;
}

app.get("/api/state", (req, res) => {
  const user = getUser(req.query.userId, req.query.username);
  res.json({
    ok: true,
    balance: Number(user.balance.toFixed(4)),
    walletAddress: user.walletAddress || "",
    isMining: user.isMining,
    ratePerSecond: RATE_PER_SECOND
  });
});

app.post("/api/mine", (req, res) => {
  const { userId, username, bonus = 0, isMining } = req.body || {};
  const user = getUser(userId, username);

  if (typeof isMining === "boolean") user.isMining = isMining;
  if (typeof bonus === "number" && bonus > 0) user.balance += bonus;

  user.lastUpdate = Date.now();
  saveUsers();

  res.json({
    ok: true,
    balance: Number(user.balance.toFixed(4)),
    isMining: user.isMining
  });
});

app.post("/api/wallet", (req, res) => {
  const { userId, username, walletAddress } = req.body || {};
  const clean = typeof walletAddress === "string" ? walletAddress.trim() : "";

  if (clean.length < 6) {
    return res.status(400).json({ ok: false, error: "أدخل عنوان محفظة صحيح" });
  }

  const user = getUser(userId, username);
  user.walletAddress = clean;
  user.lastUpdate = Date.now();
  saveUsers();

  res.json({ ok: true, walletAddress: user.walletAddress });
});

app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Debo server running on ${PORT}`);
});
