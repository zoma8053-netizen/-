const express = require("express");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 8080;
const BOT_TOKEN = process.env.BOT_TOKEN || "BOT_TOKEN_HERE";

const DATA_DIR = fs.existsSync("/data") ? "/data" : path.join(__dirname, "data");
const DB_FILE = path.join(DATA_DIR, "users.json");

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

function ensureDb() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DB_FILE)) fs.writeFileSync(DB_FILE, "{}", "utf8");
}

function loadUsers() {
  ensureDb();
  try {
    return JSON.parse(fs.readFileSync(DB_FILE, "utf8") || "{}");
  } catch {
    return {};
  }
}

function saveUsers(data) {
  ensureDb();
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), "utf8");
}

function getUserId(initData) {
  if (!initData || !BOT_TOKEN || BOT_TOKEN === "BOT_TOKEN_HERE") return null;
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) return null;

  params.delete("hash");
  const checkString = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");

  const secretKey = crypto.createHmac("sha256", "WebAppData").update(BOT_TOKEN).digest();
  const calcHash = crypto.createHmac("sha256", secretKey).update(checkString).digest("hex");
  if (calcHash !== hash) return null;

  try {
    const user = JSON.parse(params.get("user") || "{}");
    return user.id ? String(user.id) : null;
  } catch {
    return null;
  }
}

function defaultUser() {
  return {
    balance: 0,
    tap_power: 1,
    energy: 500,
    max_energy: 500,
    auto_cps: 1,
    wallet_address: "",
    wallet_network: "TON",
    daily_claimed: false,
    auto_task_claimed: false
  };
}

app.get("/state", (req, res) => {
  const uid = getUserId(req.header("x-init-data"));
  if (!uid) return res.status(401).json({ error: "unauthorized" });

  const users = loadUsers();
  if (!users[uid]) {
    users[uid] = defaultUser();
    saveUsers(users);
  }
  res.json({ ...defaultUser(), ...users[uid] });
});

app.post("/state", (req, res) => {
  const uid = getUserId(req.header("x-init-data"));
  if (!uid) return res.status(401).json({ error: "unauthorized" });

  const users = loadUsers();
  const prev = { ...defaultUser(), ...(users[uid] || {}) };
  const b = req.body || {};

  users[uid] = {
    balance: Number.isFinite(Number(b.balance)) ? Math.max(0, Math.floor(Number(b.balance))) : prev.balance,
    tap_power: Number.isFinite(Number(b.tap_power)) ? Math.max(1, Math.floor(Number(b.tap_power))) : prev.tap_power,
    energy: Number.isFinite(Number(b.energy)) ? Math.max(0, Math.floor(Number(b.energy))) : prev.energy,
    max_energy: Number.isFinite(Number(b.max_energy)) ? Math.max(100, Math.floor(Number(b.max_energy))) : prev.max_energy,
    auto_cps: Number.isFinite(Number(b.auto_cps)) ? Math.max(1, Math.floor(Number(b.auto_cps))) : prev.auto_cps,
    wallet_address: typeof b.wallet_address === "string" ? b.wallet_address.trim() : prev.wallet_address,
    wallet_network: typeof b.wallet_network === "string" && b.wallet_network.trim() ? b.wallet_network.trim() : prev.wallet_network,
    daily_claimed: typeof b.daily_claimed === "boolean" ? b.daily_claimed : prev.daily_claimed,
    auto_task_claimed: typeof b.auto_task_claimed === "boolean" ? b.auto_task_claimed : prev.auto_task_claimed
  };

  saveUsers(users);
  res.json({ ok: true });
});

app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
