import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DamagedSave,
  checkpoint,
  openSave,
  saveAction,
  saveKey,
  exportSave,
  parseBackup,
} from "../game/local.ts";
import { earnedTitle } from "../game/projects.ts";
import { restoreColony } from "../server/migration.ts";
import { advance, buy, start } from "../game/model.ts";

function store() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem(key: string, value: string) {
      values.set(key, value);
    },
  };
}
const hatch = { type: "buy", id: "drone", order: "max" } as const;
test("a local save reopens with its name, log, production and elapsed time intact", () => {
  const db = store();
  const first = openSave(db, 1000);
  assert.equal(first.version, 0);
  const drones = saveAction(db, first, hatch, 1000);
  assert.equal(drones.colony.stock.drone, 3);
  const named = saveAction(
    db,
    drones,
    { type: "rename", name: "  Nova  " },
    6000,
  );
  assert.equal(named.colony.stock.meat, 20);
  assert.equal(named.name, "Nova");
  const restored = openSave(db, 11000);
  assert.deepEqual(restored, {
    ...named,
    colony: advance(named.colony, 11000),
  });
  assert.equal(restored.colony.harvest, 30);
  assert.equal(restored.colony.log[0].quantity, 3);
  assert.equal(openSave(db, 500).colony.at, 6000);
});
test("local ascension resets stock while keeping harvest and bonuses", () => {
  const db = store();
  const p = openSave(db, 0);
  p.colony.stock.energy = 1000;
  p.colony.harvest = 123;
  db.setItem(saveKey, JSON.stringify(p));
  saveAction(db, p, { type: "ascend" }, 0);
  const { colony } = openSave(db, 1000);
  assert.equal(colony.harvest, 123);
  assert.equal(colony.stock.energy, 0);
  assert.equal(colony.ascensions, 1);
  assert.equal(colony.stock.larva, 12);
});
test("invalid orders, stale tabs and write failures leave the last save intact", () => {
  const db = store();
  const first = openSave(db, 0);
  const current = saveAction(db, first, hatch, 0);
  assert.throws(() => saveAction(db, first, hatch, 10000), /stale/);
  assert.throws(
    () => saveAction(db, { ...current, id: "other" }, hatch, 10000),
    /stale/,
  );
  assert.throws(
    () => saveAction(db, current, { type: "ascend" }, 0),
    /Ascension/,
  );
  assert.throws(
    () => saveAction(db, current, { type: "rename", name: "!" }, 0),
    /letters/,
  );
  assert.throws(() => saveAction(db, current, hatch, 0), /Insufficient/);
  db.setItem = () => {
    throw Error("full");
  };
  assert.throws(() => saveAction(db, current, hatch, 10000), /full/);
  assert.deepEqual(openSave(db, 0), current);
  assert.throws(() => saveAction(store(), current, hatch, 10000), /stale/);
});
test("never replaces a damaged local save", () => {
  const db = store();
  const p = openSave(db, 0);
  const bad = [
    "{",
    "null",
    "{}",
    JSON.stringify({ ...p, version: -1 }),
    JSON.stringify({ ...p, name: 42 }),
    JSON.stringify({ ...p, colony: { ...p.colony, stock: {} } }),
    JSON.stringify({ ...p, colony: { ...p.colony, log: [null] } }),
  ];
  for (const raw of bad) {
    db.setItem(saveKey, raw);
    assert.throws(() => openSave(db, 0), /corrupt/);
    assert.equal(db.getItem(saveKey), raw);
  }
});
test("local saves accept capped values but reject impossible amounts and log entries", () => {
  const db = store();
  const p = openSave(db, 0);
  p.colony.ascensions = 100;
  p.colony.harvest = 1e200;
  db.setItem(saveKey, JSON.stringify(p));
  assert.deepEqual(openSave(db, 0), p);
  for (const change of [
    { harvest: -1 },
    { harvest: "1e201" },
    { harvest: null },
    { ascensions: 101 },
    { log: [{ time: 0, id: "drone", quantity: -1 }] },
    { log: [{ time: 0, id: 42, quantity: 1 }] },
    { log: [{ time: -1, id: "start", quantity: 1 }] },
  ]) {
    db.setItem(
      saveKey,
      JSON.stringify({ ...p, colony: { ...p.colony, ...change } }),
    );
    assert.throws(() => openSave(db, 0), /corrupt/);
  }
});

test("a portable backup transfers colony progress with time away and a fresh local identity", () => {
  const db = store();
  const first = openSave(db, 1000);
  const drones = saveAction(db, first, hatch, 1000);
  const saved = saveAction(
    db,
    drones,
    { type: "rename", name: "Andromeda" },
    2000,
  );
  const raw = exportSave(saved, 6000);
  assert.ok(!raw.includes(saved.id));
  const backup = parseBackup(raw);
  assert.equal(backup.name, "Andromeda");
  assert.equal(backup.colony.at, 6000);
  assert.equal(backup.colony.harvest, 15);
  assert.deepEqual(openSave(db, 2000), saved);

  const destination = store();
  const old = openSave(destination, 10000);
  const restored = saveAction(
    destination,
    old,
    { type: "restore", backup },
    11000,
  );
  assert.notEqual(restored.id, old.id);
  assert.notEqual(restored.id, saved.id);
  assert.equal(restored.version, 0);
  assert.equal(restored.name, saved.name);
  assert.deepEqual(restored.colony, advance(saved.colony, 11000));
  assert.deepEqual(
    openSave(destination, 12000).colony,
    advance(saved.colony, 12000),
  );
  assert.throws(() => saveAction(destination, old, hatch, 12000), /stale/);
});
test("restores cannot overwrite a newer revision or lose the original on write failure", () => {
  const db = store();
  const first = openSave(db, 0);
  const backup = parseBackup(exportSave(first, 0));
  const changed = saveAction(db, first, hatch, 0);
  const action = { type: "restore", backup } as const;
  assert.throws(() => saveAction(db, first, action, 0), /stale/);
  db.setItem = () => {
    throw Error("full");
  };
  assert.throws(() => saveAction(db, changed, action, 0), /full/);
  assert.deepEqual(openSave(db, 0), changed);
});
test("rejects foreign, truncated and out-of-range backup files", () => {
  const p = openSave(store(), 1000);
  const file = JSON.parse(exportSave(p, 1000));
  const { colony: c } = file;
  for (const raw of [
    "{",
    "null",
    JSON.stringify(p),
    JSON.stringify({ ...file, format: "future" }),
    JSON.stringify({ ...file, name: "!" }),
  ])
    assert.throws(() => parseBackup(raw));
  for (const change of [
    { stock: {} },
    { at: Number.MAX_SAFE_INTEGER },
    { ascensions: -1 },
    { harvest: "1e201" },
    { stock: { ...c.stock, metabolism: 101 } },
    { stock: { ...c.stock, hatchery: 0.5 } },
    { stock: { ...c.stock, invisiblehatchery: 0 } },
    { stock: { ...c.stock, drone: -1 } },
    { log: Array(21).fill(c.log[0]) },
    { log: [{ time: 1000, id: "fake", quantity: 1 }] },
    { log: [{ time: 1001, id: "start", quantity: 1 }] },
  ])
    assert.throws(() =>
      parseBackup(JSON.stringify({ ...file, colony: { ...c, ...change } })),
    );
});
test("a full activity log travels with the save and zero quantities are invalid", () => {
  const p = openSave(store(), 0);
  p.colony.log = Array.from({ length: 20 }, (_, i) => ({
    id: "drone",
    time: 0,
    quantity: i + 1,
  }));
  assert.deepEqual(parseBackup(exportSave(p, 0)).colony.log, p.colony.log);
  p.colony.log[0].quantity = 0;
  assert.throws(() => parseBackup(exportSave(p, 0)));
});
test("reset starts a fresh solo save and invalidates previous tabs", () => {
  const db = store();
  const old = openSave(db, 1000);
  old.name = "Vega";
  old.colony.ascensions = 2;
  old.colony.harvest = 5000;
  old.colony.stock.drone = 30;
  db.setItem(saveKey, JSON.stringify(old));

  const fresh = saveAction(db, old, { type: "reset" }, 5000);
  assert.notEqual(fresh.id, old.id);
  assert.deepEqual(fresh, { ...openSave(store(), 5000), id: fresh.id });
  assert.deepEqual(openSave(db, 5000), fresh);
  assert.throws(() => saveAction(db, old, hatch, 5000), /stale/);
});
test("reset cannot overwrite another tab's purchase or lose progress on a failed write", () => {
  const db = store();
  const old = openSave(db, 1000);
  const current = saveAction(db, old, hatch, 2000);
  const reset = { type: "reset" } as const;
  assert.throws(() => saveAction(db, old, reset, 3000), /stale/);
  db.setItem = () => {
    throw Error("full");
  };
  assert.throws(() => saveAction(db, current, reset, 3000), /full/);
  assert.deepEqual(openSave(db, 2000), current);
});

test("future backups rebase timestamps without losing stock, history or production", () => {
  const db = store(),
    now = 100000;
  const initial = openSave(db, now);
  const purchased = saveAction(db, initial, hatch, now);
  const backup = parseBackup(exportSave(purchased, now + 86400000));
  const restored = saveAction(db, purchased, { type: "restore", backup }, now);
  assert.equal(restored.colony.at, now);
  assert.deepEqual(restored.colony.stock, backup.colony.stock);
  assert.equal(restored.colony.harvest, backup.colony.harvest);
  assert.equal(restored.colony.log[0].time, 0);
  assert.equal(
    openSave(db, now + 3600000).colony.harvest,
    backup.colony.harvest + 10800,
  );
});

test("a local clock rollback shifts the log once and invalidates old tabs", () => {
  const db = store();
  const first = openSave(db, 4000);
  const purchased = saveAction(db, first, hatch, 5000);
  const displayed = openSave(db, 2000);
  const reopened = saveAction(db, displayed, { type: "adjust" }, 2000);
  assert.equal(reopened.colony.at, 2000);
  assert.deepEqual(
    reopened.colony.log.map((e) => e.time),
    [2000, 1000],
  );
  assert.throws(
    () => saveAction(db, purchased, { type: "reset" }, 3000),
    /stale/,
  );
  assert.equal(openSave(db, 3000).colony.harvest, 3);
});

test("recovery requires the exact damaged value and rejects ordinary actions", () => {
  const db = store();
  const raw = "incomplete";
  db.setItem(saveKey, raw);
  let damaged: unknown;
  try {
    openSave(db, 0);
  } catch (e) {
    damaged = e;
  }
  assert.ok(damaged instanceof DamagedSave);
  const original = damaged;
  assert.throws(() => saveAction(db, original, hatch, 0), /corrupt/);
  db.setItem(saveKey, "other data");
  assert.throws(() => saveAction(db, original, { type: "reset" }, 0), /stale/);
  assert.equal(db.getItem(saveKey), "other data");
  db.setItem(saveKey, raw);
  const reset = saveAction(db, original, { type: "reset" }, 1);
  assert.deepEqual(reset, openSave(db, 1));
});

test("adjust preserves offline earnings already credited when the save opened", () => {
  const db = store();
  saveAction(db, openSave(db, 0), hatch, 0);
  const displayed = openSave(db, 3600000);
  const adjusted = saveAction(db, displayed, { type: "adjust" }, 1800000);
  assert.deepEqual(adjusted.colony.stock, displayed.colony.stock);
  assert.equal(openSave(db, 1801000).colony.harvest, 10803);
});

test("solo transfers preserve huge biomass and validate personal records", () => {
  const db = store(),
    p = openSave(db, 100);
  p.colony.harvest = p.colony.stock.meat = 1e245;
  const raw = exportSave(p, 100);
  assert.deepEqual(parseBackup(raw).colony, p.colony);
  for (const bad of [
    { peak: -1 },
    { highest: 21 },
    { started: 101 },
    { hatched: -1 },
    { territory: null },
    { fastest: -1 },
    { runStart: 101 },
  ]) {
    const file = JSON.parse(raw);
    file.colony.records = { ...file.colony.records, ...bad };
    assert.throws(() => parseBackup(JSON.stringify(file)));
  }
  const old = JSON.parse(raw);
  delete old.colony.records;
  assert.equal(parseBackup(JSON.stringify(old)).colony.records?.partial, true);
});

test("older backups rebuild only known records, including a run started at time zero", () => {
  const p = openSave(store(), 0);
  assert.equal(p.colony.records?.peak, 0);
  assert.equal(p.colony.records?.highest, 0);
  const file = JSON.parse(exportSave(p, 5000));
  const c = file.colony;
  delete c.records;
  c.ascensions = 2;
  Object.assign(c.stock, { metabolism: 1, drone: 7, queen: 1, swarmling: 2 });
  c.log.unshift({ time: 5000, id: "drone", quantity: 7 });
  const restored = () => parseBackup(JSON.stringify(file)).colony.records;
  assert.deepEqual(restored(), {
    started: 0,
    runStart: 0,
    partial: true,
    highest: 2,
    hatched: 10,
    peak: 56,
    territory: 0,
  });
  c.log.splice(1, 0, { time: 3000, id: "ascend", quantity: 1 });
  assert.equal(restored()?.runStart, 3000);
  assert.equal(restored()?.started, 0);
  c.log.length = 1;
  assert.equal(restored()?.runStart, undefined);
  c.log = [];
  c.stock.drone = c.stock.queen = 0;
  assert.equal(restored()?.started, 5000);
  assert.equal(restored()?.highest, 0);
});

test("old tabs cannot roll a clock checkpoint back or overwrite another revision", () => {
  const db = store(),
    first = openSave(db, 0);
  const player = saveAction(db, first, hatch, 1000);
  checkpoint(db, player, 11000);
  const readOnly = {
    ...db,
    setItem() {
      throw Error("unnecessary write");
    },
  };
  checkpoint(readOnly, player, 11000);
  checkpoint(db, player, 5000);
  assert.equal(openSave(db, 3000).colony.harvest, 30);
  const updated = saveAction(
    db,
    player,
    { type: "rename", name: "Atlas" },
    4000,
  );
  assert.equal(updated.colony.harvest, 30);
  assert.throws(() => checkpoint(db, player, 21000), /stale/);
  assert.equal(openSave(db, 3000).name, "Atlas");
});

test("full legacy logs reconstruct spent drones, production peaks and subsequent hatches", () => {
  const db = store(),
    first = openSave(db, 0);
  const drones = saveAction(db, first, hatch, 0);
  const hundred = saveAction(db, drones, { ...hatch, order: 97 }, 600000);
  const queen = saveAction(
    db,
    hundred,
    { type: "buy", id: "queen", order: 1 },
    600000,
  );
  const backup = JSON.parse(exportSave(queen, 610000));
  const expected = backup.colony.records;
  delete backup.colony.records;
  const restored = parseBackup(JSON.stringify(backup));
  assert.equal(restored.colony.records?.hatched, 121);
  assert.equal(restored.colony.records?.peak, 100);
  assert.deepEqual(restored.colony.records, expected);
  assert.deepEqual(restored.colony.stock, backup.colony.stock);
  backup.colony.records = { ...expected, hatched: 21, peak: 20, partial: true };
  assert.deepEqual(
    parseBackup(JSON.stringify(backup)).colony.records,
    expected,
  );
  delete backup.colony.records;
  backup.colony.log = backup.colony.log.slice(0, 1);
  const partial = parseBackup(JSON.stringify(backup)).colony.records;
  assert.equal(partial?.hatched, 121);
  assert.equal(partial?.peak, 100);
  backup.colony.log[0].quantity = 2;
  backup.colony.stock.queen = 2;
  const batch = parseBackup(JSON.stringify(backup)).colony.records;
  assert.equal(batch?.hatched, 222);
  assert.equal(batch?.peak, 200);
  assert.equal(partial?.partial, true);
  assert.equal(partial?.runStart, undefined);
});

test("legacy logs recover completed ascension times and pre-reset achievements", () => {
  const db = store();
  let p = saveAction(db, openSave(db, 0), hatch, 0);
  for (const id of ["swarmling", "nexus"])
    p = saveAction(
      db,
      p,
      { type: "buy", id, order: 1 },
      id === "swarmling" ? 300000 : 600000,
    );
  p = saveAction(db, p, { type: "ascend" }, 10600000);
  const file = JSON.parse(exportSave(p, 10600000));
  delete file.colony.records;
  const load = () => parseBackup(JSON.stringify(file)).colony.records;
  assert.deepEqual(load(), p.colony.records);
  file.colony.log.pop();
  assert.equal(load()?.hatched, 4);
  assert.equal(load()?.peak, 3);
  assert.equal(load()?.highest, 1);
  assert.equal(load()?.fastest, undefined);
  assert.equal(load()?.runStart, 10600000);
});

test("a legacy second ascension at 1,000 energy still recovers its record", () => {
  const c = start(0);
  c.at = 16_200_000;
  c.ascensions = 2;
  delete c.records;
  // Two runs with one Nexus each. The second earned 1,000 in 5,000 seconds.
  for (const [at, end] of [
    [0, 10_600_000],
    [10_600_000, 16_200_000],
  ]) {
    c.log.unshift(
      { time: end, id: "ascend", quantity: 1 },
      { time: at + 600_000, id: "nexus", quantity: 1 },
      { time: at + 300_000, id: "swarmling", quantity: 1 },
      { time: at, id: "drone", quantity: 3 },
    );
  }
  const raw = JSON.stringify({ format: saveKey, name: "Nova", colony: c });
  const restored = parseBackup(raw).colony;
  assert.equal(restored.records?.fastest, 5_600_000);
  assert.equal(restored.records?.hatched, 8);
  assert.deepEqual(restored.stock, c.stock);
  assert.deepEqual(
    restoreColony(JSON.stringify(c), c.at).records,
    restored.records,
  );
  // A log that could not even pay the old price cannot prove a record.
  c.log[1].time++;
  assert.equal(
    restoreColony(JSON.stringify(c), c.at).records?.fastest,
    undefined,
  );
});

test("partial legacy histories recover scaled territory costs even when purchases drop out of the log", () => {
  let c = buy(advance(buy(start(0), "drone", 1), 800000), "swarmling", 1);
  c = advance(c, c.at + 48715000);
  for (let i = 0; i < 5; i++) c = buy(c, "incubation", 1);
  for (let i = 0; i < 14; i++) c = buy(c, "drone", 1);
  const expected = c.records!.territory;
  assert.equal(expected, 3410.05);
  delete c.records;
  const load = () =>
    parseBackup(
      exportSave({ id: "a", version: 0, name: "Vega", colony: c }, c.at),
    ).colony;
  assert.equal(load().records?.territory, expected);
  c = load();
  for (let i = 0; i < 20; i++) c = buy(c, "drone", 1);
  assert.equal(load().records?.territory, expected);
  assert.ok(earnedTitle(load(), "explorer"));
  assert.equal(
    restoreColony(JSON.stringify(c), c.at).records?.territory,
    expected,
  );
});

test("the project upgrade honors time before first load only once", () => {
  const db = store(),
    p = openSave(db, 0);
  p.colony.harvest = 1e200;
  p.colony.stock.drone = 1;
  p.colony.projects = { active: "hive", elapsed: {} };
  db.setItem(saveKey, JSON.stringify(p));
  const migrated = openSave(db, 60000);
  assert.equal(migrated.colony.projects?.elapsed.hive, 60000);
  assert.equal(migrated.colony.stock.meat, 80);
  const reload = openSave(db, 120000);
  assert.equal(reload.colony.projects?.elapsed.hive, 60000);
  assert.equal(reload.colony.stock.meat, 140);
  const backup = parseBackup(
    JSON.stringify({ format: saveKey, name: p.name, colony: p.colony }),
  );
  const restored = saveAction(db, reload, { type: "restore", backup }, 1800000);
  assert.equal(restored.colony.projects?.active, null);
  assert.equal(restored.colony.projects?.elapsed.hive, 1800000);
});
test("older runs use separate cost ladders when recovering territory", () => {
  const c = start(1000);
  c.stock.incubation = 1;
  delete c.records;
  c.log = [
    "ascend",
    "incubation",
    "incubation",
    "ascend",
    "incubation",
    "incubation",
    "nexus",
  ].map((id) => ({ time: 500, id, quantity: 1 }));
  const raw = exportSave(
    { id: "a", name: "Vega", version: 0, colony: c },
    1000,
  );
  assert.equal(parseBackup(raw).colony.records?.territory, 111);
});
test("upgrading an idle active project never backfills unproduced time", () => {
  const db = store(),
    p = openSave(db, 0);
  p.colony.harvest = 1e200;
  p.colony.projects = { active: "orbit", elapsed: { orbit: 100 } };
  db.setItem(saveKey, JSON.stringify(p));
  const migrated = openSave(db, 3600000);
  assert.equal(migrated.colony.projects?.elapsed.orbit, 100);
});

test("fresh saves earn the new rate immediately without a version change", () => {
  const db = store();
  const player = openSave(db, 0);
  player.colony.stock.nexus = 3;
  db.setItem(saveKey, JSON.stringify(player));
  const loaded = openSave(db, 10000);
  assert.equal(loaded.colony.stock.energy, 7);
  assert.equal(loaded.version, player.version);
});

test("old solo saves and imports keep prior Nexus income exactly once", () => {
  const db = store();
  const old = openSave(db, 0);
  delete old.colony.nexusCurve;
  Object.assign(old.colony.stock, { nexus: 25, energy: 7 });
  db.setItem(saveKey, JSON.stringify(old));
  const upgraded = openSave(db, 10000);
  assert.equal(upgraded.colony.stock.energy, 32);
  assert.equal(openSave(db, 20000).colony.stock.energy, 44.5);
  const restored = saveAction(
    db,
    upgraded,
    { type: "restore", backup: old },
    20000,
  );
  assert.equal(restored.colony.stock.energy, 57);
  assert.equal(openSave(db, 30000).colony.stock.energy, 69.5);
});
