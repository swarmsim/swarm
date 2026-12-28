import { createHash, randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { Router, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { deviceCodeLifetimeMs } from "../game/protocol.ts";

const year = 365 * 86400000;
const cookie = {
  httpOnly: true,
  sameSite: "strict",
  secure: process.env.SECURE_COOKIE === "1",
} as const;

export function hash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

// A browser shares cookies across ports. Persist one namespace per database
// so restarts and port changes keep both the home and linked sessions.
function sessionCookies(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS instance(
    id INTEGER PRIMARY KEY CHECK(id=1), namespace TEXT NOT NULL
  );
  INSERT OR IGNORE INTO instance VALUES(1, lower(hex(randomblob(12))))`);
  const suffix =
    "_" + db.prepare("SELECT namespace FROM instance").get()!.namespace;
  const deviceName = "swarm_device" + suffix;
  function setSession(res: Response, token: string, linked = false) {
    res.cookie(linked ? deviceName : "swarm" + suffix, token, {
      ...cookie,
      maxAge: year,
    });
  }
  function read<T>(
    cookies: Map<string, string>,
    res: Response,
    base: string,
    find: (key: string) => T,
  ) {
    const scoped = cookies.get(base + suffix);
    const token = scoped ?? cookies.get(base);
    if (!token?.match(/^[a-f0-9]{64}$/)) return;
    const key = hash(token);
    const row = find(key);
    if (!row) return;
    if (!scoped) setSession(res, token, base === "swarm_device");
    return { key, row };
  }
  return { read, setSession, deviceName };
}

// The original swarm cookie stays in place. Signing out or revoking a
// device restores its previous colony without copying or merging saves.
export function devices(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS device_sessions(
      secret TEXT PRIMARY KEY, player TEXT NOT NULL REFERENCES players(id), expires INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS device_player ON device_sessions(player);
    CREATE TABLE IF NOT EXISTS device_codes(
      player TEXT PRIMARY KEY REFERENCES players(id), secret TEXT UNIQUE NOT NULL, expires INTEGER NOT NULL
    );
  `);
  const linked = db.prepare(`SELECT id,name,version,state FROM players
    JOIN device_sessions ON players.id=device_sessions.player
    WHERE device_sessions.secret=? AND expires>?`);
  const home = db.prepare(
    "SELECT id,name,version,state FROM players WHERE secret=?",
  );
  const { read, setSession, deviceName } = sessionCookies(db);
  function lookup(req: Request, res: Response) {
    const cookies = new Map(
      req.headers.cookie?.split(/;\s*/).map((pair) => {
        const [name, value] = pair.split("=");
        return [name, value];
      }),
    );
    const device = read(cookies, res, "swarm_device", (key) =>
      linked.get(key, Date.now()),
    );
    const original = read(cookies, res, "swarm", (key) => home.get(key));
    if (device) res.locals.device = device.key;
    return device?.row ?? original?.row;
  }

  // A random row ID distinguishes replacements even within the same
  // millisecond. Limit it to 53 bits so JS can represent it exactly.
  // Other tabs receive only this ID, never the secret.
  const current = db.prepare(
    "SELECT rowid AS id FROM device_codes WHERE player=? AND expires>?",
  );
  const issue =
    db.prepare(`INSERT OR REPLACE INTO device_codes(rowid,player,secret,expires)
    VALUES(random() & 0x1fffffffffffff,?,?,?) RETURNING rowid AS id`);
  const redeem =
    db.prepare(`DELETE FROM device_codes WHERE secret=? AND expires>? AND player<>?
    RETURNING player`);
  const connect = db.prepare(
    "INSERT INTO device_sessions(secret,player,expires) VALUES(?,?,?)",
  );
  const prune = db.prepare("DELETE FROM device_sessions WHERE expires<=?");
  const disconnect = db.prepare("DELETE FROM device_sessions WHERE secret=?");
  const revoke = db.prepare("DELETE FROM device_sessions WHERE player=?");
  const cancel = db.prepare("DELETE FROM device_codes WHERE player=?");
  const router = Router();
  router.get("/status", (_req, res) => {
    res.json(current.get(res.locals.player.id, Date.now()) ?? {});
  });
  router.use((req, res, next) => {
    const expected = res.locals.player ? res.locals.player.id : null;
    if (req.body?.playerId !== expected) return res.sendStatus(409);
    next();
  });
  router.post("/code", (req, res) => {
    const code = randomBytes(6).toString("hex").toUpperCase();
    const expires = Date.now() + deviceCodeLifetimeMs;
    const { id } = issue.get(req.body.playerId, hash(code), expires)!;
    res.json({ id, expires, code: code.match(/.{4}/g)!.join("-") });
  });
  router.post(
    "/signin",
    rateLimit({ windowMs: 60000, limit: 10 }),
    (req, res) => {
      if (res.locals.device) return res.sendStatus(409);
      const { code, playerId } = req.body;
      const normalized =
        typeof code === "string"
          ? code.replace(/[\s-]/g, "").toUpperCase()
          : "";
      const now = Date.now();
      // DELETE ... RETURNING consumes the code exactly once, even on parallel submissions.
      const target = redeem.get(hash(normalized), now, playerId ?? "");
      if (!target)
        return res.status(400).json({ error: "Invalid sign-in code" });
      const token = randomBytes(32).toString("hex");
      prune.run(now);
      connect.run(hash(token), target.player, now + year);
      setSession(res, token, true);
      res.json({});
    },
  );
  router.post("/signout", (_req, res) => {
    if (!res.locals.device) return res.sendStatus(409);
    disconnect.run(res.locals.device);
    res.clearCookie(deviceName, cookie);
    res.json({});
  });
  router.post("/revoke", (req, res) => {
    if (res.locals.device) return res.sendStatus(409);
    revoke.run(req.body.playerId);
    cancel.run(req.body.playerId);
    res.json({});
  });
  return { lookup, router, setSession };
}
