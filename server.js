const express = require("express");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const app = express();
app.use(express.json());

const PORT = process.env.PORT || 3000;
const DATA_PATH = path.join(__dirname, "data.json");
const STATE_PATH = path.join(__dirname, "server_state.json");

const activeTokens = new Map(); // token -> { username, deviceId }
const deviceLocks = new Map(); // username -> deviceId

function readStore() {
  const raw = fs.readFileSync(DATA_PATH, "utf8");
  return JSON.parse(raw);
}

function getWordKey(word) {
  if (word && word.id !== undefined && word.id !== null && String(word.id).trim() !== "") {
    return String(word.id).trim().toLowerCase();
  }
  const en = String(word?.english || word?.word || word?.term || "")
    .trim()
    .toLowerCase();
  const lesson = String(word?.lesson || "").trim().toLowerCase();
  return `${lesson}::${en}`;
}

function computeDiff(prevWords, nextWords) {
  const prevMap = new Map();
  for (const w of prevWords || []) {
    const key = getWordKey(w);
    if (key) prevMap.set(key, w);
  }

  const nextMap = new Map();
  for (const w of nextWords || []) {
    const key = getWordKey(w);
    if (key) nextMap.set(key, w);
  }

  const addedOrUpdated = [];
  const removedIds = [];

  for (const [key, nextWord] of nextMap.entries()) {
    if (!prevMap.has(key)) {
      addedOrUpdated.push(nextWord);
    } else {
      const prevWord = prevMap.get(key);
      if (JSON.stringify(prevWord) !== JSON.stringify(nextWord)) {
        addedOrUpdated.push(nextWord);
      }
    }
  }

  for (const [key, prevWord] of prevMap.entries()) {
    if (!nextMap.has(key)) {
      removedIds.push(prevWord?.id ?? key);
    }
  }

  return {
    hasChanges: addedOrUpdated.length > 0 || removedIds.length > 0,
    addedOrUpdated,
    removedIds
  };
}

function loadAndSyncState(store) {
  const currentWords = Array.isArray(store.words) ? store.words : [];
  const configuredVersion = Number(store.latestVersion || 1);

  if (!fs.existsSync(STATE_PATH)) {
    const initialState = {
      version: configuredVersion,
      words: currentWords,
      lastDelta: {
        addedOrUpdated: currentWords,
        removedIds: []
      }
    };
    fs.writeFileSync(STATE_PATH, JSON.stringify(initialState, null, 2), "utf8");
    return initialState;
  }

  const state = JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
  const diff = computeDiff(state.words || [], currentWords);

  if (diff.hasChanges) {
    const nextVersion = Math.max(Number(state.version || 1) + 1, configuredVersion);
    const updatedState = {
      version: nextVersion,
      words: currentWords,
      lastDelta: {
        addedOrUpdated: diff.addedOrUpdated,
        removedIds: diff.removedIds
      }
    };
    fs.writeFileSync(STATE_PATH, JSON.stringify(updatedState, null, 2), "utf8");
    return updatedState;
  }

  if (!state.lastDelta) {
    state.lastDelta = {
      addedOrUpdated: currentWords,
      removedIds: []
    };
  }
  return state;
}

app.get("/", (_req, res) => {
  res.json({ status: "ok", service: "VocabPro API" });
});

app.post("/api/login", (req, res) => {
  const username = String(req.body?.username || "").trim();
  const password = String(req.body?.password || "");
  const deviceId = String(req.body?.deviceId || "").trim();

  if (!username || !password || !deviceId) {
    return res.status(400).json({
      success: false,
      message:
        "لطفاً نام کاربری، رمز عبور و شناسه دستگاه را بررسی کنید. در صورت بروز مشکل یا برای خرید، در تلگرام به @danielnafiszadeh پیام دهید."
    });
  }

  const store = readStore();
  const user = (store.users || []).find(
    (u) => u.username === username && u.password === password && u.active !== false
  );

  if (!user) {
    return res.status(401).json({
      success: false,
      message:
        "نام کاربری یا رمز عبور نادرست است. در صورت بروز مشکل یا برای خرید، در تلگرام به @danielnafiszadeh پیام دهید."
    });
  }

  const lockedDevice = user.deviceId || deviceLocks.get(username);

  if (lockedDevice && lockedDevice !== deviceId) {
    return res.status(403).json({
      success: false,
      message:
        "این حساب کاربری قبلاً روی دستگاه دیگری فعال شده است. برای انتقال اکانت در تلگرام به @danielnafiszadeh پیام دهید."
    });
  }

  if (!lockedDevice) {
    deviceLocks.set(username, deviceId);
  }

  const token = crypto.randomBytes(24).toString("hex");
  activeTokens.set(token, { username, deviceId });

  return res.json({
    success: true,
    token,
    username: user.username
  });
});

app.get("/api/vocab/update", (req, res) => {
  const authHeader = String(req.headers.authorization || "");
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

  const session = activeTokens.get(token);
  if (!token || !session) {
    return res.status(401).json({
      message: "نشست شما منقضی شده است. لطفاً دوباره وارد شوید."
    });
  }

  const currentVersion = Number(req.query.currentVersion || 0);
  const store = readStore();
  const state = loadAndSyncState(store);

  if (currentVersion >= state.version) {
    return res.json({
      version: state.version,
      words: [],
      removedIds: []
    });
  }

  return res.json({
    version: state.version,
    words: state.lastDelta?.addedOrUpdated || state.words,
    removedIds: state.lastDelta?.removedIds || []
  });
});

app.listen(PORT, () => {
  console.log(`VocabPro server running on port ${PORT}`);
});
