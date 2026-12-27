import { activeMs, requires, validEvolution } from "../game/abilities.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  advance,
  ascend,
  buy,
  quote,
  production,
  start,
} from "../game/model.ts";
import { command } from "../game/orders.ts";
import { exportSave, parseBackup } from "../game/local.ts";
import { evolution } from "../game/evolution.ts";
import { stats } from "../game/rank.ts";

function colony(level = 10) {
  const c = start(0);
  c.ascensions = level;
  Object.assign(c.stock, {
    drone: 2,
    swarmling: 1,
    nexus: 4,
    meat: 4000,
    territory: 40,
  });
  return c;
}
const learn = { type: "skill", id: "growth", order: "max" } as const;
const overdrive = { type: "ability", id: "overdrive" } as const;
const frenzy = { type: "ability", id: "frenzy" } as const;
const convert = { type: "ability", id: "conversion" } as const;
test("earned points unlock branches, carry over and can be refunded once per run", () => {
  assert.throws(() => command(colony(9), learn));
  assert.throws(() => command(colony(), { ...learn, id: "brood" }));
  const c = command(colony(), learn);
  assert.equal(production(c).meat, 4096);
  assert.equal(c.records?.peak, 4096);
  assert.throws(() => command(c, learn));
  c.stock.energy = evolution(c).cost;
  const next = command(ascend(c), { type: "skill", id: "brood", order: 1 });
  assert.equal(next.skills?.growth, 10);
  assert.equal(production(next).larva, 2048 * 1.1);
  const reset = command(next, { type: "respec" });
  assert.equal(production(reset).larva, 2048);
  assert.throws(() => command(command(reset, learn), { type: "respec" }));
  reset.stock.energy = evolution(reset).cost;
  assert.equal(command(ascend(reset), learn).skills?.growth, 12);
});
test("scout and structure skills change actual income and quoted debits", () => {
  const c = command(command(colony(35), { ...learn, id: "range" }), {
    ...learn,
    id: "building",
  });
  assert.equal(c.skills?.range, 15);
  assert.equal(advance(c, 1000).stock.territory, 40 + 0.07 * 2.5 * 2 ** 35);
  assert.equal(quote(c, "hatchery", 1).cost.meat, 175);
  assert.equal(buy(c, "hatchery", 1).stock.meat, 3825);
  assert.equal(quote(c, "drone", 1).cost.meat, 10);
});
test("timed boosts split offline income and cooldowns at their exact boundaries", () => {
  const c = command(command(colony(10), overdrive), frenzy);
  assert.equal(c.records?.peak, 4096);
  assert.equal(production(c).meat, 4096);
  const after = advance(c, 120000);
  assert.equal(after.stock.energy, 196608);
  assert.equal(after.harvest, 430080);
  assert.equal(stats({ ...after, id: "p", name: "P" }).rate, 2048);
  const split = advance(advance(advance(c, 20000), 65000), 120000);
  assert.equal(split.stock.energy, after.stock.energy);
  assert.equal(split.harvest, after.harvest);
  assert.ok(Math.abs(split.stock.territory - after.stock.territory) < 1e-10);
  assert.throws(() => command(advance(c, 299999), overdrive));
  assert.ok(command(advance(c, 300000), overdrive));
  assert.throws(() => command(advance(c, 479999), frenzy));
  assert.ok(command(advance(c, 480000), frenzy));
  assert.equal(ascend(advance(c, 4e6)).cooldowns, undefined);
});
test("conversion pays a quarter of stock at unboosted rates and cannot be replayed", () => {
  const c = command(colony(3), overdrive);
  const next = command(c, convert);
  assert.equal(next.stock.energy, 96);
  assert.equal(next.stock.meat, 3000);
  assert.equal(next.harvest, 0);
  assert.throws(() => command(next, convert));
  const both = command(next, { type: "ability", id: "harvest" });
  assert.equal(both.stock.territory, 30);
  assert.equal(both.stock.energy, 256);
  assert.equal(c.stock.energy, 0);
  both.stock.energy = evolution(both).cost;
  const fresh = ascend(both);
  assert.equal(fresh.cooldowns, undefined);
  assert.equal(fresh.stock.energy, 0);
});
test("invalid orders, locked powers, empty reserves and forged saves are rejected", () => {
  for (const bad of [
    { ...learn, id: "__proto__" },
    { ...learn, order: 0 },
    { ...learn, order: 16 },
    { ...convert, id: "toString" },
    { type: "respec" },
  ])
    assert.throws(() => command(colony(), bad));
  assert.throws(() => command(colony(0), overdrive));
  assert.throws(() => command(colony(2), convert));
  assert.throws(() => command(colony(4), frenzy));
  const c = colony();
  c.stock.meat = 999;
  assert.throws(() => command(c, convert));
  c.stock.nexus = 0;
  assert.throws(() => command(c, overdrive));
  const raw = exportSave(
    {
      id: "a",
      name: "Nova",
      version: 0,
      colony: command(command(colony(), learn), overdrive),
    },
    1000,
  );
  assert.equal(parseBackup(raw).colony.cooldowns?.overdrive, 299000);
  for (const bad of [
    { skills: { growth: 11 } },
    { skills: { brood: 1 } },
    { skills: { growth: -1 } },
    { skills: { x: 1 } },
    { skills: null },
    { cooldowns: { frenzy: 480001 } },
    { cooldowns: { x: 1 } },
    { cooldowns: [] },
    { refunded: "yes" },
  ]) {
    const data = JSON.parse(raw);
    Object.assign(data.colony, bad);
    assert.throws(() => parseBackup(JSON.stringify(data)), /corrupt/);
  }
});
test("specializations improve conversions and boosts without multiplying conversion yields", () => {
  const c = colony(99);
  c.skills = {
    growth: 5,
    brood: 5,
    recycling: 15,
    range: 5,
    building: 5,
    extraction: 15,
    attunement: 10,
    surge: 15,
    instinct: 15,
  };
  const charge = production(c).energy;
  assert.equal(charge, 0.8 * 1.05 * 2 ** 99);
  const rushed = command(command(c, overdrive), frenzy);
  assert.equal(production(rushed).energy, charge * 3.45);
  assert.equal(production(rushed).meat, production(c).meat * 2.75);
  assert.equal(command(rushed, convert).stock.energy, charge * 30);
  assert.equal(
    command(rushed, { type: "ability", id: "harvest" }).stock.energy,
    charge * 40,
  );
});
test("rank five unlocks the next skill and Max cannot buy a sixteenth rank", () => {
  let c = colony(40);
  assert.equal(requires(c, "brood"), "growth");
  const one = { ...learn, order: 1 } as const;
  for (let i = 0; i < 4; i++) c = command(c, one);
  assert.throws(() => command(c, { ...learn, id: "brood" }));
  c = command(c, one);
  c = command(c, { ...one, id: "brood" });
  c = command(c, learn);
  assert.deepEqual(c.skills, { growth: 15, brood: 1 });
  assert.throws(() => command(c, one));
  assert.ok(validEvolution(c));
  assert.ok(validEvolution(command(c, { type: "respec" })));
});
test("Overdrive lasts 15 seconds at first and a minute from ascension ten", () => {
  for (const level of [1, 2, 9, 10, 99]) {
    const c = colony(level);
    const cast = command(c, overdrive);
    const duration = Math.min(60000, (level + 2) * 5000);
    assert.equal(activeMs(cast, "overdrive"), duration);
    assert.equal(
      production(advance(cast, duration - 1)).energy,
      production(c).energy * 3,
    );
    assert.equal(
      production(advance(cast, duration)).energy,
      production(c).energy,
    );
    assert.equal(advance(cast, 300000).cooldowns, undefined);
    assert.deepEqual(advance(cast, 0.5).cooldowns, { overdrive: 299999.5 });
    assert.ok(validEvolution(cast));
    assert.ok(validEvolution(advance(cast, 299999)));
  }
});
test("conversion works at the stated minimum and preserves a save across a cooldown", () => {
  const c = colony(3);
  c.stock.meat = 1000;
  c.stock.territory = 1;
  const small = command(c, convert);
  const both = command(small, { type: "ability", id: "harvest" });
  assert.equal(both.stock.meat, 750);
  assert.equal(both.stock.territory, 0.75);
  assert.ok(validEvolution(both));
  const restored = parseBackup(
    exportSave({ id: "a", name: "Nova", version: 0, colony: both }, 179999),
  ).colony;
  assert.throws(() => command(restored, convert));
  const ready = advance(restored, 180000);
  assert.ok(command(ready, convert));
  assert.deepEqual(ready.cooldowns, { harvest: 120000 });
});
test("imports check skill and cooldown bounds even on colonies below unlock level", () => {
  const c = colony(50);
  for (const invalid of [
    { skills: {} },
    { skills: { growth: 0 } },
    { skills: { growth: 16 } },
    { skills: { growth: 1.5 } },
    { cooldowns: { frenzy: 0 } },
    { cooldowns: { frenzy: 0.2 } },
    { cooldowns: {} },
    { cooldowns: 0 },
    { refunded: false },
    { ascensions: 9, refunded: true },
    { ascensions: 9, skills: { growth: 1 } },
    { ascensions: 0, cooldowns: { overdrive: 10 } },
  ]) {
    const data = JSON.parse(
      exportSave({ id: "a", name: "Nova", version: 0, colony: c }, 0),
    );
    Object.assign(data.colony, invalid);
    assert.throws(() => parseBackup(JSON.stringify(data)), /corrupt/);
  }
});
test("overlapping timers expire independently when Frenzy ends first", () => {
  const c = colony(10);
  const first = command(c, frenzy);
  const both = command(advance(first, 60000), overdrive);
  const middle = advance(both, 90000);
  assert.equal(production(middle).meat, production(c).meat);
  assert.equal(production(middle).energy, production(c).energy * 3);
  assert.equal(activeMs(middle, "overdrive"), 30000);
  const offline = advance(both, 180000);
  assert.equal(offline.harvest, production(c).meat * 270);
  assert.equal(offline.stock.energy, production(c).energy * 300);
  assert.deepEqual(offline.cooldowns, { frenzy: 300000, overdrive: 180000 });
  assert.equal(advance(middle, 180000).stock.energy, offline.stock.energy);
});
