import { maxAscensions } from "./evolution.ts";
import {
  advance,
  settleRules,
  ascend,
  buy,
  catalog,
  limit,
  start,
  type Colony,
  type LogEntry,
} from "./model.ts";
import { command } from "./orders.ts";
import { validEvolution } from "./abilities.ts";
import { validRewards } from "./projects.ts";
import { workers } from "./catalog.ts";
import { restoreRecords } from "./legacy.ts";
import { withRecords, type Records } from "./records.ts";
import { validName, type Action, type Player } from "./protocol.ts";

export const saveKey = "swarm.vesper.solo.v1";
export type Backup = Pick<Player, "name" | "colony">;
export type LocalAction =
  | Action
  | { type: "restore"; backup: Backup }
  | { type: "reset" }
  | { type: "adjust" };
type Store = Pick<Storage, "getItem" | "setItem">;
const stockKeys = Object.keys(start(0).stock);
const levels = catalog.filter((item) => item.group !== "Units");
const logIds = new Set(["start", "ascend", ...catalog.map((item) => item.id)]);
const count = (n: number) => Number.isSafeInteger(n) && n >= 0;
const level = (n: number, max = 100) => count(n) && n <= max;
const total = (n: number) => Number.isFinite(n) && n >= 0;
const amount = (n: number) => total(n) && n <= limit;
function validRecords(r: Records, at: number) {
  return (
    count(r.started) &&
    r.started <= at &&
    count(r.highest) &&
    r.highest <= workers.length &&
    [r.peak, r.hatched, r.territory].every(total) &&
    validRun(r, at)
  );
}
function validRun(r: Records, at: number) {
  return (
    (r.runStart === undefined ||
      (count(r.runStart) && r.runStart >= r.started && r.runStart <= at)) &&
    (r.fastest === undefined || count(r.fastest)) &&
    (r.partial === undefined || typeof r.partial === "boolean")
  );
}
function validEntry(entry: LogEntry, at: number) {
  return (
    count(entry.time) &&
    entry.time <= at &&
    logIds.has(entry.id) &&
    amount(entry.quantity) &&
    entry.quantity > 0
  );
}
function validStock(stock: Colony["stock"]) {
  return (
    stock.invisiblehatchery === 1 &&
    stockKeys.every((key) => (key === "meat" ? total : amount)(stock[key])) &&
    levels.every(({ id }) => level(stock[id]))
  );
}
function validLog(log: LogEntry[], at: number) {
  return (
    Array.isArray(log) &&
    log.length <= 20 &&
    log.every((entry) => validEntry(entry, at))
  );
}
function validColony(c: Colony) {
  return (
    count(c.at) &&
    Number.isFinite(new Date(c.at).getTime()) &&
    level(c.ascensions, maxAscensions) &&
    total(c.harvest) &&
    (c.records === undefined || validRecords(c.records, c.at)) &&
    validStock(c.stock) &&
    validLog(c.log, c.at)
  );
}
function readColony(c: Colony) {
  if (!validColony(c) || !validEvolution(c)) throw Error("corrupt");
  const restored = restoreRecords(c);
  if (!validRewards(restored)) throw Error("corrupt");
  return restored;
}
// Keep accumulated resources when a backup or a corrected local clock
// puts the save ahead of this device. Move the log by the same interval.
function resume(c: Colony, now: number): Colony {
  if (c.at <= now) return advance(c, now);
  const offset = c.at - now;
  const r = withRecords(c).records!;
  const shift = (time: number) => Math.max(0, time - offset);
  return {
    ...c,
    at: now,
    records: {
      ...r,
      started: shift(r.started),
      runStart: r.runStart === undefined ? undefined : shift(r.runStart),
    },
    log: c.log.map((entry) => ({
      ...entry,
      time: shift(entry.time),
    })),
  };
}

export function exportSave(player: Player, now: number) {
  return JSON.stringify({
    format: saveKey,
    name: player.name,
    colony: advance(player.colony, now),
  });
}
export function parseBackup(raw: string): Backup {
  const { format, name, colony } = JSON.parse(raw);
  if (format !== saveKey) throw Error("corrupt");
  return { name: validName(name), colony: readColony(colony) };
}
export class DamagedSave extends Error {
  raw: string;
  constructor(raw: string) {
    super("corrupt");
    this.raw = raw;
  }
}
function decode(raw: string): Player {
  try {
    const p = JSON.parse(raw);
    if (
      typeof p.id === "string" &&
      count(p.version) &&
      validName(p.name) === p.name
    )
      return { ...p, colony: readColony(p.colony) };
  } catch {
    // Invalid JSON or a missing field. Preserve the original value.
  }
  throw new DamagedSave(raw);
}
function write(store: Store, player: Player) {
  store.setItem(saveKey, JSON.stringify(player));
  return player;
}
// Replace in one write. A fresh identity invalidates pending orders in other tabs.
function newSave(
  store: Store,
  now: number,
  backup: Backup = { name: "Nova", colony: start(now) },
) {
  return write(store, {
    id: crypto.randomUUID(),
    version: 0,
    name: backup.name,
    colony: resume(settleRules(backup.colony, now), now),
  });
}
export function openSave(store: Store, now: number): Player {
  const raw = store.getItem(saveKey);
  if (raw === null) return newSave(store, now);
  const player = decode(raw);
  const upgraded = settleRules(player.colony, now);
  if (upgraded !== player.colony)
    return write(store, {
      ...player,
      colony: upgraded,
      version: player.version + 1,
    });
  return { ...player, colony: advance(player.colony, now) };
}
function currentSave(store: Store, shown: Player | DamagedSave) {
  const raw = store.getItem(saveKey);
  if (shown instanceof DamagedSave) {
    if (raw !== shown.raw) throw Error("stale");
    return;
  }
  const player = raw === null ? undefined : decode(raw);
  if (!player || player.id !== shown.id || player.version !== shown.version)
    throw Error("stale");
  return player;
}

// Persist the observed time only on rollback. This is passive production,
// so the revision and the user's decision to adjust the clock stay intact.
export function checkpoint(store: Store, shown: Player, at: number) {
  const player = currentSave(store, shown)!;
  if (player.colony.at >= at) return;
  write(store, { ...player, colony: advance(player.colony, at) });
}
export function saveAction(
  store: Store,
  shown: Player | DamagedSave,
  action: LocalAction,
  now: number,
) {
  const player = currentSave(store, shown);
  if (action.type === "reset") return newSave(store, now);
  if (action.type === "restore") return newSave(store, now, action.backup);

  if (!player || shown instanceof DamagedSave) throw Error("corrupt");
  player.colony = advance(player.colony, shown.colony.at);
  player.colony =
    action.type === "adjust"
      ? resume(player.colony, now)
      : advance(player.colony, now);
  if (action.type !== "adjust") applyAction(player, action);
  player.version++;
  return write(store, player);
}

function applyAction(player: Player, action: Action) {
  switch (action.type) {
    case "buy":
      player.colony = buy(player.colony, action.id, action.order);
      break;
    case "ascend":
      player.colony = ascend(player.colony);
      break;
    case "rename":
      player.name = validName(action.name);
      break;
    default:
      player.colony = command(player.colony, action);
  }
}
