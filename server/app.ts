import { randomBytes, randomUUID } from "node:crypto";
import { command } from "../game/orders.ts";
import { devices, hash } from "./devices.ts";
import { DatabaseSync } from "node:sqlite";
import express, {
  type Request,
  type Response,
  type NextFunction,
} from "express";
import compression from "compression";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { start, advance, buy, ascend, type Colony } from "../game/model.ts";
import { colonyReader } from "./migration.ts";
import { projections } from "./projection.ts";
import { leaderboard } from "./standings.ts";
import { stats, metrics, type Metric } from "../game/rank.ts";
import { validName } from "../game/protocol.ts";
import type { Player, Standing } from "../game/protocol.ts";

export type Options = {
  // How long computed standings stay valid. Purchases no longer invalidate
  // them, so ranking work is bounded by time rather than by player activity.
  refreshMs?: number;
  // New colonies allowed per client IP per hour.
  signupsPerHour?: number;
};
function read(
  row: Record<string, unknown>,
  restore: ReturnType<typeof colonyReader>,
): Player {
  return {
    id: String(row.id),
    name: String(row.name),
    version: Number(row.version),
    colony: advance(restore(String(row.state)), Date.now()),
  };
}
function standing({
  id,
  name,
  colony,
}: Pick<Player, "id" | "name"> & {
  colony: Colony;
}): Standing {
  const { at, ascensions, harvest, stock, projects, title, emblem, world } =
    colony;
  return {
    id,
    name,
    at,
    ascensions,
    harvest,
    stock,
    projects,
    skills: colony.skills,
    cooldowns: colony.cooldowns,
    title,
    emblem: emblem || undefined,
    world,
  };
}
function apply(p: Player, body: Record<string, unknown>) {
  switch (body.type) {
    case "rename": {
      p.name = validName(body.name);
      break;
    }
    case "buy": {
      if (
        typeof body.id !== "string" ||
        (typeof body.order !== "number" && body.order !== "max")
      )
        throw Error("Invalid order");
      p.colony = buy(p.colony, body.id, body.order);
      break;
    }
    case "ascend":
      p.colony = ascend(p.colony);
      break;
    default:
      p.colony = command(p.colony, body);
  }
  p.version++;
}
const duplicateName = (e: unknown) =>
  e instanceof Error &&
  /UNIQUE constraint failed: players\.name/.test(e.message);
export function openServer(file: string, options: Options = {}) {
  const refreshMs = options.refreshMs ?? 2000;
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA journal_mode=WAL;
 PRAGMA synchronous=NORMAL;
 CREATE TABLE IF NOT EXISTS players(id TEXT PRIMARY KEY, secret TEXT UNIQUE, name TEXT UNIQUE COLLATE NOCASE, version INTEGER, state TEXT)`);
  const restore = colonyReader(db);
  const access = devices(db);
  const save = db.prepare(
    "UPDATE players SET name=?,state=?,version=? WHERE id=? AND version=?",
  );
  const insert = db.prepare("INSERT INTO players VALUES(?,?,?,?,?)");

  const { colonies, board, rankOf, remember } = createRankings(
    db,
    refreshMs,
    restore,
  );
  function register(res: Response) {
    const token = randomBytes(32).toString("hex");
    const id = randomUUID();
    const colony = start(Date.now());
    // Random default names can collide; retry rather than fail the signup.
    for (let attempt = 0; ; attempt++) {
      const name = "Nova-" + randomBytes(4).toString("hex");
      try {
        insert.run(id, hash(token), name, 0, JSON.stringify(colony));
        const p = { id, name, version: 0, colony };
        remember(p);
        access.setSession(res, token);
        return p;
      } catch (e) {
        if (!duplicateName(e) || attempt >= 4) throw e;
      }
    }
  }

  const app = createApp();
  const signup = rateLimit({
    windowMs: 3600000,
    limit: options.signupsPerHour ?? 30,
    message: { error: "Too many new colonies from this network. Try later." },
  });
  app.use(
    "/api",
    rateLimit({ windowMs: 60000, limit: 600 }),
    express.json({ limit: "2kb" }),
  );
  app.use("/api", (req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (req.method === "POST" && (!req.is("application/json") || !req.body))
      return res.sendStatus(415);
    const row = access.lookup(req, res);
    if (row) {
      res.locals.player = read(row, restore);
      return next();
    }
    if (req.method !== "POST") return res.sendStatus(401);
    if (req.path === "/devices/signin") return next();
    if (req.path !== "/session") return res.sendStatus(401);
    signup(req, res, () => {
      try {
        res.locals.player = register(res);
      } catch (e) {
        return next(e);
      }
      next();
    });
  });
  app.use("/api/devices", access.router);
  const session = async (_req: Request, res: Response) => {
    const player: Player = res.locals.player;
    res.json({
      ...player,
      rank: await rankOf(player.id),
      linked: !!res.locals.device,
    });
  };
  app.route("/api/session").get(session).post(session);
  app.get("/api/board", async (req, res) => {
    const { metric, query, limit } = boardParams(req);
    res.json(await board(res.locals.player.id, metric, query, limit));
  });
  app.get("/api/player/:id", (req, res) => {
    const s = colonies.get(req.params.id);
    if (!s) return res.sendStatus(404);
    const c = advance({ ...s, log: [] }, Date.now());
    const { projects, ...visible } = standing({
      id: s.id,
      name: s.name,
      colony: c,
    });
    const { skills, cooldowns, ...detail } = stats(visible);
    res.json(detail);
  });
  app.post("/api/action", (req, res) => {
    const player: Player = res.locals.player;
    // A cookie is shared across tabs. A replacement colony can have the
    // same revision as the one that was on screen when the order was made.
    if (req.body.playerId !== undefined && req.body.playerId !== player.id)
      return res.sendStatus(409);
    if (req.body.version !== player.version)
      return res.status(409).json(player);
    try {
      apply(player, req.body);
    } catch (error) {
      return res.status(400).json({
        error: error instanceof Error ? error.message : "Invalid action",
      });
    }
    let saved;
    try {
      saved = save.run(
        player.name,
        JSON.stringify(player.colony),
        player.version,
        player.id,
        req.body.version,
      );
    } catch (e) {
      if (duplicateName(e))
        return res.status(400).json({ error: "That name is already in use." });
      throw e;
    }
    if (!saved.changes) return res.sendStatus(409);
    remember(player);
    return session(req, res);
  });
  app.use(handleError);
  return { app, db };
}

function boardParams(req: Request) {
  const metric = (
    typeof req.query.metric === "string" &&
    Object.hasOwn(metrics, req.query.metric)
      ? req.query.metric
      : "harvest"
  ) as Metric;
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
  const query =
    typeof req.query.q === "string" ? req.query.q.trim().toLowerCase() : "";
  return { metric, query, limit };
}
function handleError(
  err: Error,
  req: Request,
  res: Response,
  _next: NextFunction,
) {
  // Keep the 4xx status assigned by the request parser (invalid JSON,
  // oversized body, unsupported encoding). Never echo the original body.
  if (
    "status" in err &&
    typeof err.status === "number" &&
    err.status >= 400 &&
    err.status < 500
  )
    return res.status(err.status).json({ error: "Invalid action" });
  console.error(req.path, err.message);
  res.sendStatus(500);
}

function createRankings(
  db: DatabaseSync,
  refreshMs: number,
  restore: ReturnType<typeof colonyReader>,
) {
  const colonies = loadColonies(db, restore);
  const remember = (p: Player) => colonies.set(p.id, standing(p));

  return {
    colonies,
    remember,
    ...leaderboard(db, projections(colonies, refreshMs)),
  };
}

function createApp() {
  const app = express();
  app.use(
    helmet({
      strictTransportSecurity: process.env.SECURE_COOKIE === "1" ? {} : false,
      contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } },
    }),
  );
  // express-rate-limit logs a warning when X-Forwarded-For arrives untrusted.
  if (process.env.TRUST_PROXY) app.set("trust proxy", process.env.TRUST_PROXY);
  app.use(compression());
  app.use(
    express.static("dist", {
      setHeaders(res, path) {
        // Vite fingerprints everything under assets/, so it never changes.
        if (/[\\/]assets[\\/]/.test(path))
          res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      },
    }),
  );
  return app;
}

function loadColonies(
  db: DatabaseSync,
  restore: ReturnType<typeof colonyReader>,
) {
  // Every colony's public state stays in memory, updated on each save, so
  // ranking never re-reads or re-parses the database.
  const colonies = new Map<string, Standing>();
  for (const row of db.prepare("SELECT id,name,state FROM players").all()) {
    const colony = restore(String(row.state));
    colonies.set(
      String(row.id),
      standing({ id: String(row.id), name: String(row.name), colony }),
    );
  }
  return colonies;
}
