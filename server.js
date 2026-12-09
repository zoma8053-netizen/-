const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 8080;

// معدل التعدين التلقائي في الخلفية: 0.0100 لكل 5 ثوانٍ = 0.0020 في الثانية
const RATE_PER_SECOND = 0.01 / 5;
const MAX_OFFLINE_SECONDS = 24 * 60 * 60; // حد أقصى 24 ساعة تراكم بدون فتح

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

// تخزين بيانات المستخدمين في الذاكرة (يمكن ربطه بقاعدة بيانات لاحقًا لعدم ضياعها عند إعادة تشغيل السيرفر)
const users = new Map();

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
  console.log(`Server running on port ${PORT}`);
});
