const crypto = require("crypto");
const fs = require("fs/promises");
const path = require("path");

require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

const cookieParser = require("cookie-parser");
const express = require("express");
const { registerApiRoutes } = require("./api");
const { createAuthController } = require("./controller/authController");
const { createItemsController } = require("./controller/itemsController");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const PASSWORD = process.env.CELLAR_PASSWORD || "change-me";
const SESSION_COOKIE = "cellar_session";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const DATA_FILE = path.join(__dirname, "data", "cellar.json");
const FRONTEND_PUBLIC_DIR = path.join(__dirname, "..", "Frontend", "public");

class ItemStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.state = { nextId: 1, items: [] };
    this.writeChain = Promise.resolve();
  }

  async init() {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    try {
      const raw = await fs.readFile(this.filePath, "utf8");
      const parsed = JSON.parse(raw);
      if (
        parsed &&
        Number.isInteger(parsed.nextId) &&
        Array.isArray(parsed.items)
      ) {
        this.state = parsed;
      } else {
        await this.#persist();
      }
    } catch (err) {
      if (err.code === "ENOENT") {
        await this.#persist();
        return;
      }
      throw err;
    }
  }

  async listItems() {
    return [...this.state.items]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((item) => ({ ...item }));
  }

  async addItem(name) {
    return this.#transact(() => {
      const normalized = name.trim();
      if (!normalized) {
        const err = new Error("Name is required.");
        err.code = "INVALID_NAME";
        throw err;
      }
      const existing = this.state.items.find(
        (item) => item.name.toLowerCase() === normalized.toLowerCase(),
      );
      if (existing) {
        const err = new Error("Item already exists.");
        err.code = "DUPLICATE_ITEM";
        throw err;
      }
      const item = { id: this.state.nextId++, name: normalized, count: 0 };
      this.state.items.push(item);
      return { ...item };
    });
  }

  async adjustCount(id, delta) {
    return this.#transact(() => {
      const item = this.state.items.find((entry) => entry.id === id);
      if (!item) {
        const err = new Error("Item not found.");
        err.code = "ITEM_NOT_FOUND";
        throw err;
      }
      item.count = Math.max(0, item.count + delta);
      return { ...item };
    });
  }

  async removeItem(id) {
    return this.#transact(() => {
      const index = this.state.items.findIndex((item) => item.id === id);
      if (index === -1) {
        const err = new Error("Item not found.");
        err.code = "ITEM_NOT_FOUND";
        throw err;
      }
      this.state.items.splice(index, 1); // remove the item
      return { ok: true };
    });
  }

  async clearAllItems() {
    return this.#transact(() => {
      const removed = this.state.items.length;
      this.state.items = [];
      this.state.nextId = 1;
      return { removed };
    });
  }

  async #transact(mutator) {
    const operation = this.writeChain
      .catch(() => {})
      .then(async () => {
        const result = mutator();
        await this.#persist();
        return result;
      });

    this.writeChain = operation.then(
      () => undefined,
      () => undefined,
    );

    return operation;
  }

  async #persist() {
    const raw = JSON.stringify(this.state, null, 2);
    await fs.writeFile(this.filePath, raw, "utf8");
  }
}

const store = new ItemStore(DATA_FILE);
const sessions = new Map();

function createSession() {
  const token = crypto.randomBytes(32).toString("hex");
  const expiresAt = Date.now() + SESSION_TTL_MS;
  sessions.set(token, { expiresAt });
  return { token, expiresAt };
}

function getValidSession(req) {
  const token = req.cookies[SESSION_COOKIE];
  if (!token) return null;
  const entry = sessions.get(token);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    sessions.delete(token);
    return null;
  }
  return { token, expiresAt: entry.expiresAt };
}

function clearSession(token) {
  sessions.delete(token);
}

setInterval(() => {
  const now = Date.now();
  for (const [token, session] of sessions.entries()) {
    if (now > session.expiresAt) {
      sessions.delete(token);
    }
  }
}, 60_000);

app.use(express.json());
app.use(cookieParser());

const authController = createAuthController({
  password: PASSWORD,
  createSession,
  getValidSession,
  clearSession,
  sessionCookie: SESSION_COOKIE,
  sessionTtlMs: SESSION_TTL_MS,
});
const itemsController = createItemsController({ store });
registerApiRoutes(app, { authController, itemsController });

app.use(express.static(FRONTEND_PUBLIC_DIR));

app.get("*", (req, res) => {
  res.sendFile(path.join(FRONTEND_PUBLIC_DIR, "index.html"));
});

app.use((err, req, res, next) => {
  console.error(err);
  if (res.headersSent) {
    return next(err);
  }
  if (req.originalUrl.startsWith("/api/")) {
    return res.status(500).json({ error: "Internal server error." });
  }
  return res.status(500).send("Internal server error.");
});

async function start() {
  await store.init();
  app.listen(PORT, () => {
    console.log(`Cellar tracker listening on http://localhost:${PORT}`);
    if (PASSWORD === "change-me") {
      console.log("Warning: set CELLAR_PASSWORD to secure the app.");
    }
  });
}

start().catch((err) => {
  console.error(err);
  process.exit(1);
});
