const express = require("express");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const app = express();
app.use(express.json());

const PORT = process.env.PORT || 3000;
const DATA_PATH = path.join(__dirname, "data.json");
const activeTokens = new Map();

function readStore() {
  const raw = fs.readFileSync(DATA_PATH, "utf8");
  return JSON.parse(raw);
}

app.get("/", (_req, res) => {
  res.json({ status: "ok", service: "VocabPro API" });
});

app.post("/api/login", (req, res) => {
  const username = String(req.body?.username || "").trim();
  const password = String(req.body?.password || "");

  if (!username || !password) {
    return res.status(400).json({
      success: false,
      message: "لطفاً نام کاربری و رمز عبور را وارد کنید. در صورت بروز مشکل یا برای خرید، در تلگرام به @danielnafiszadeh پیام دهید."
    });
  }

  const store = readStore();
  const user = (store.users || []).find(
    (u) => u.username === username && u.password === password && u.active !== false
  );

  if (!user) {
    return res.status(401).json({
      success: false,
      message: "نام کاربری یا رمز عبور نادرست است. در صورت بروز مشکل یا برای خرید، در تلگرام به @danielnafiszadeh پیام دهید."
    });
  }

  const token = crypto.randomBytes(24).toString("hex");
  activeTokens.set(token, username);

  return res.json({
    success: true,
    token,
    username: user.username
  });
});

app.get("/api/vocab/update", (req, res) => {
  const authHeader = String(req.headers.authorization || "");
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

  if (!token || !activeTokens.has(token)) {
    return res.status(401).json({
      message: "نشست شما منقضی شده است. لطفاً دوباره وارد شوید."
    });
  }

  const currentVersion = Number(req.query.currentVersion || 0);
  const store = readStore();
  const latestVersion = Number(store.latestVersion || 1);

  if (currentVersion >= latestVersion) {
    return res.json({
      version: latestVersion,
      words: []
    });
  }

  return res.json({
    version: latestVersion,
    words: store.words || []
  });
});

app.listen(PORT, () => {
  console.log(`VocabPro server running on port ${PORT}`);
});