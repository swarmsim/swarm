import { command } from "../game/projects.ts";
import { size } from "../game/rank.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { workers, scouts } from "../game/catalog.ts";
import {
  catalog,
  start,
  advance,
  buy,
  quote,
  production,
  nextNexusGain,
  ascend,
} from "../game/model.ts";

test("the shared catalog preserves the worker chain and territory tiers", () => {
  assert.equal(workers.length, 20);
  assert.equal(scouts.length, 11);
  for (const [index, unit] of workers.entries()) {
    assert.equal(unit.tier, index + 1);
    assert.equal(unit.output, index === 0 ? "meat" : workers[index - 1].id);
    assert.equal(unit.rate, unit.tier);
  }
  for (const [index, unit] of scouts.entries()) {
    assert.equal(unit.tier, index + 1);
    assert.equal(unit.output, "territory");
  }
  for (const item of catalog) {
    if (item.group === "Units") assert.equal(item.cost.larva, 1);
    else assert.equal(item.tier, 0);
  }
});

test("a new colony starts with enough biomass and larvae for three drones", () => {
  const home = start(1000);
  assert.equal(home.stock.meat, 35);
  assert.equal(home.stock.larva, 10);
  assert.equal(home.stock.invisiblehatchery, 1);
  const drones = buy(home, "drone", "max");
  assert.equal(drones.stock.drone, 3);
  assert.equal(drones.stock.meat, 5);
  assert.equal(drones.stock.larva, 7);
  assert.equal(home.stock.drone, 0);
  assert.equal(advance(drones, 3000).stock.meat, 11);
  assert.equal(advance(drones, 3000).stock.larva, 9);
  assert.deepEqual(advance(drones, 0), drones);
});
test("continuous queen and drone production agrees across saves", () => {
  const home = start(0);
  Object.assign(home.stock, { meat: 810, drone: 100 });
  const queens = buy(home, "queen", 1);
  assert.equal(queens.stock.drone, 0);
  const later = advance(queens, 10000);
  assert.equal(later.stock.drone, 20);
  assert.equal(later.stock.meat, 100);
  assert.deepEqual(advance(advance(queens, 5000), 10000), later);
  assert.equal(production(later).meat, 20);
});
test("reject invalid, unaffordable or empty orders", () => {
  const home = start(0);
  for (const n of [0, -1, 4, 0.5, NaN, Infinity])
    assert.throws(() => buy(home, "drone", n));
  for (const id of ["queen", "constructor", "meat", "__proto__"])
    assert.throws(() => buy(home, id, "max"));
  assert.throws(() => ascend(home));
});
test("upgrades increase output and price, ascension resets stock but keeps boost", () => {
  const home = start(0);
  Object.assign(home.stock, {
    drone: 4,
    meat: 1e9,
    territory: 1e6,
    energy: 1e6,
  });
  const upgraded = buy(home, "metabolism", 1);
  assert.equal(production(upgraded).meat, 8);
  assert.ok(
    quote(upgraded, "metabolism", 1).cost.meat >
      quote(home, "metabolism", 1).cost.meat,
  );
  const reborn = ascend(upgraded);
  assert.equal(reborn.stock.meat, 35);
  assert.equal(reborn.stock.metabolism, 0);
  assert.equal(reborn.ascensions, 1);
  assert.equal(production(reborn).larva, 2);
});
test("structures, scouts and ascension multiply output, including offline", () => {
  const home = start(1000);
  assert.equal(home.harvest, 0);
  assert.equal(home.log[0].quantity, 1);
  assert.equal(advance(home, home.at), home);
  home.ascensions = 1;
  Object.assign(home.stock, {
    nexus: 5,
    hatchery: 2,
    expansion: 3,
    swarmling: 10,
    drone: 4,
    queen: 1,
  });
  const c = advance(home, 2000);
  assert.equal(c.stock.energy, 1.75);
  assert.equal(c.stock.larva, 80);
  assert.ok(Math.abs(c.stock.territory - 1.4) < 1e-8);
  assert.equal(c.harvest, 12);
  assert.equal(c.stock.meat, 47);
  c.stock.energy = 2600;
  const reset = ascend(c);
  assert.equal(reset.harvest, 12);
  assert.equal(reset.log[0].quantity, 1);
  assert.equal(reset.log[1].id, "start");
});
test("Nexuses always help, but each adds less energy than the last", () => {
  const c = start(0);
  let previous = 0,
    gain = Infinity;
  for (let n = 1; n <= 100; n++) {
    const preview = nextNexusGain(c);
    c.stock.nexus = n;
    const rate = production(c).energy;
    assert.equal(preview, rate - previous);
    assert.ok(rate > previous && rate - previous < gain);
    assert.ok(Math.abs(advance(c, 1000).stock.energy - rate) < 1e-12);
    gain = rate - previous;
    previous = rate;
  }
  assert.ok(Math.abs(previous - 140 / 103) < 1e-12);
});

test("ascension costs rise faster than the Nexus bonus through all 100 runs", () => {
  let colony = start(0),
    target = 1000;
  for (let run = 1; run <= 100; run++) {
    colony.stock.nexus = 4;
    const end = colony.at + target * 1250; // four Nexuses give 0.8/s before bonuses
    assert.throws(
      () => ascend(advance(colony, end - 1)),
      /Ascension unavailable/,
    );
    const ready = advance(colony, end);
    assert.equal(ready.stock.energy, target * 2 ** (run - 1));
    colony = ascend(ready);
    assert.equal(colony.ascensions, run);
    assert.equal(colony.stock.energy, 0);
    if (run <= 2) target += 300;
    else if (run === 3) target += 400;
    else if (run < 10) target += 100;
    else if (run === 10) target += 225;
    else if (run <= 18) target += 65;
    else if (run <= 48) target += 35;
    else target += 55;
  }
  colony.stock.energy = 1e200;
  assert.throws(() => ascend(colony), /Ascension unavailable/);
});
test("split visits retain the first eligible millisecond even at high bonuses", () => {
  for (const [level, cost] of [
    [0, 1000],
    [1, 1300],
    [18, 3345],
    [99, 7200],
  ]) {
    for (let n = 1; n <= 100; n++) {
      const c = start(0);
      c.ascensions = level;
      c.stock.nexus = n;
      const end = Math.ceil((cost * 10000 * (n + 3)) / (14 * n));
      const saved = advance(c, Math.floor(end / 3));
      const early = advance(saved, end - 1);
      assert.throws(() => ascend(early), /Ascension unavailable/);
      assert.equal(ascend(advance(early, end)).ascensions, level + 1);
      assert.equal(ascend(advance(c, end)).ascensions, level + 1);
    }
  }
});
test("repeated saves at high multipliers keep the same energy as one visit", () => {
  let c = start(0);
  c.ascensions = 10;
  c.stock.nexus = 4;
  for (let i = 1; i < 29; i++)
    c = advance(c, Math.floor((10_000_000 * i) / 29));
  assert.equal(advance(c, 10_000_000).stock.energy, 8_192_000);
});
test("fractional preview times preserve sub-millisecond energy", () => {
  const c = start(0);
  c.stock.nexus = 1;
  const preview = advance(c, 0.5);
  assert.equal(preview.stock.energy, 0.000175);
  assert.equal(advance(preview, 1).stock.energy, 0.00035);
});
test("a new Nexus changes only future income and preserves upgrade debits", () => {
  const c = start(0);
  c.stock.nexus = 3;
  c.stock.meat = 64000;
  c.stock.territory = 64;
  const spent = buy(advance(c, 10_000), "synapse", 1);
  assert.equal(spent.stock.energy, 2);
  const expanded = buy(spent, "nexus", 1);
  assert.equal(advance(expanded, 20_000).stock.energy, 10);
  c.stock.energy = 1e200;
  assert.equal(advance(c, 5000).stock.energy, 1e200);
});
test("quotes enforce scaling, caps and one structure per purchase", () => {
  const c = start(1000);
  c.stock.meat = 999;
  c.stock.hatchery = 1;
  assert.equal(quote(c, "hatchery", 1).canBuy, false);
  c.stock.meat = 1e200;
  c.stock.larva = 1e200;
  c.stock.drone = 1e200;
  assert.equal(quote(c, "drone", 1).max, 0);
  assert.equal(quote(c, "hatchery", "max").quantity, 1);
  c.stock.hatchery = 100;
  assert.equal(quote(c, "hatchery", 1).max, 0);
});
test("structure descriptions use the same rates as actual production", () => {
  const home = start(0);
  for (const building of catalog.filter((x) => x.group === "Structures")) {
    const rate = production(home)[building.output];
    home.stock[building.id] = 1;
    assert.ok(
      Math.abs(production(home)[building.output] - rate - building.rate) <
        1e-10,
    );
  }
});
test("a hatch that cannot increase the stored count never consumes resources", () => {
  const c = start(0);
  c.stock.drone = 1e17;
  assert.equal(quote(c, "drone", 1).canBuy, false);
  assert.throws(() => buy(c, "drone", "max"));
  c.stock.meat = 1e6;
  c.stock.larva = 10000;
  assert.ok(buy(c, "drone", "max").stock.drone > c.stock.drone);
});
test("50% halves the affordable unit count and recalculates after each hatch", () => {
  const c = start(0);
  Object.assign(c.stock, { meat: 10000, drone: 900, larva: 20 });
  const q = quote(c, "queen", "half");
  assert.equal(q.max, 9);
  assert.equal(q.quantity, 4);
  assert.deepEqual(q.cost, { meat: 3240, drone: 400, larva: 4 });
  const next = buy(c, "queen", "half");
  assert.equal(next.stock.drone, 500);
  assert.equal(next.stock.queen, 4);
  assert.equal(next.log[0].quantity, 4);
  assert.equal(quote(next, "queen", "half").quantity, 2);
  assert.equal(quote(next, "drone", "half").quantity, 8);
});
test("50% hatches the last affordable unit and stops at zero", () => {
  const c = start(0);
  c.stock.meat = 10;
  const next = buy(c, "drone", "half");
  assert.equal(next.stock.drone, 1);
  const empty = quote(next, "drone", "half");
  assert.equal(empty.quantity, 1);
  assert.equal(empty.canBuy, false);
  assert.throws(() => buy(next, "drone", "half"), /Insufficient resources/);
});
test("50% charges only for a reachable gain at large populations", () => {
  const c = start(0);
  Object.assign(c.stock, { drone: 1e17, meat: 1e5, larva: 1008 });
  // The stored population increases in steps of 16. Half of 1008 rounds down to 496.
  const next = buy(c, "drone", "half");
  assert.equal(next.stock.drone - c.stock.drone, 496);
  assert.equal(next.stock.larva, 512);
  c.stock.larva = 16;
  assert.equal(quote(c, "drone", "half").canBuy, false);
});
test("an empty max order previews one unit but cannot spend a revision", () => {
  const c = start(0);
  const queen = quote(c, "queen", "max");
  assert.equal(queen.quantity, 1);
  assert.equal(queen.cost.drone, 100);
  assert.equal(queen.canBuy, false);
  assert.throws(() => buy(c, "drone", 0), /Invalid quantity/);
  c.stock.drone = 2 ** 53;
  assert.equal(quote(c, "drone", 1).canBuy, false);
  assert.equal(quote(c, "drone", 2).canBuy, true);
});
test("an exact batch price buys the full batch even when division rounds down", () => {
  const c = start(0);
  Object.assign(c.stock, { meat: 8.4729e22, pantheon2: 3e14 });
  const batch = quote(c, "pantheon3", 3);
  assert.equal(batch.cost.meat, c.stock.meat);
  assert.equal(batch.canBuy, true);
  assert.equal(buy(c, "pantheon3", "max").stock.pantheon3, 3);
});
test("rounding cannot authorize a batch above the biomass balance", () => {
  const c = start(0);
  Object.assign(c.stock, { meat: 2.8243e23, pantheon2: 1e15 });
  assert.ok(quote(c, "pantheon3", 10).cost.meat > c.stock.meat);
  assert.throws(() => buy(c, "pantheon3", 10), /Insufficient resources/);
  assert.equal(buy(c, "pantheon3", "max").stock.pantheon3, 9);
});
test("Max stays affordable even when subtracting one unit would round away", () => {
  const c = start(0);
  Object.assign(c.stock, { meat: 4.6999999999999994e24, larva: 1e25 });
  const batch = quote(c, "drone", "max");
  assert.ok(batch.cost.meat <= c.stock.meat);
  assert.equal(batch.quantity, 4.699999999999999e23);
});

test("biomass keeps accumulating past the old ceiling with bounded populations", () => {
  const c = start(0);
  c.stock.drone = c.stock.meat = c.harvest = 1e200;
  const next = advance(c, 3000);
  assert.equal(next.stock.meat, 4e200);
  assert.equal(next.harvest, 4e200);
  c.stock.metabolism = c.ascensions = 100;
  c.stock.overmind6 = 1e200;
  const ancient = advance(c, 8640000000000000);
  assert.ok(ancient.harvest > 1e270 && Number.isFinite(ancient.stock.meat));
  assert.equal(ancient.stock.drone, 1e200);
});

test("personal records count purchased and generated units and persist through ascension", () => {
  const c = buy(start(1000), "drone", 3);
  const grown = buy(advance(c, 601000), "drone", 97);
  const queen = buy(grown, "queen", 1);
  assert.equal(queen.records?.peak, 100);
  assert.equal(queen.records?.highest, 2);
  const later = advance(queen, 611000);
  assert.equal(later.records?.hatched, 121);
  later.stock.swarmling = 100;
  const territory = advance(later, 621000);
  const spent = buy(territory, "expansion", 1);
  assert.ok(Math.abs(spent.records!.territory - 70) < 1e-8);
  spent.stock.energy = 1000;
  const second = ascend(spent);
  assert.equal(second.records?.started, 1000);
  assert.equal(second.records?.fastest, 620000);
  assert.equal(second.records?.peak, 100);
  assert.equal(second.records?.hatched, 141);
  assert.equal(second.records?.highest, 2);
  const faster = advance(second, 626000);
  faster.stock.energy = 2600;
  assert.equal(ascend(faster).records?.fastest, 5000);
});

test("crossing the drone limit pays the same biomass offline as in separate visits", () => {
  const c = start(0);
  c.stock.queen = 1e200;
  const whole = advance(c, 1000),
    split = advance(advance(c, 500), 1000);
  assert.equal(whole.stock.drone, 1e200);
  assert.equal(whole.harvest, 7.5e199);
  assert.equal(whole.harvest, split.harvest);
});

test("a full intermediate tier stops adding producers during offline growth", () => {
  const c = start(0);
  c.stock.nest = 1e200;
  const whole = advance(c, 1000);
  // Queens fill after 1/3 s. Drones fill another 1/3 s later.
  const split = advance(advance(c, 1000 / 3), 1000);
  assert.ok(Math.abs(whole.harvest / 1e200 - 16 / 27) < 1e-12);
  assert.ok(Math.abs((whole.harvest - split.harvest) / whole.harvest) < 1e-12);
});

test("a same-tick ascension record is preserved across subsequent runs", () => {
  const c = start(0);
  c.stock.energy = 1000;
  const next = advance(ascend(c), 1000);
  next.stock.energy = 2600;
  assert.equal(ascend(next).records?.fastest, 0);
});

test("equipping a title cannot break an exact drone count, rank or purchase", () => {
  const c = buy(
    buy(advance(buy(start(0), "drone", 3), 5000000), "drone", 497),
    "queen",
    5,
  );
  const dressed = command(advance(c, c.at + 102), {
    type: "title",
    id: "pioneer",
  });
  const a = advance(c, c.at + 10000),
    b = advance(dressed, c.at + 10000);
  assert.equal(b.stock.drone, 100);
  assert.equal(
    size({ ...a, id: "a", name: "Atlas" }),
    size({ ...b, id: "b", name: "Zion" }),
  );
  assert.equal(buy(b, "queen", 1).stock.drone, 0);
  assert.equal(quote(advance(dressed, c.at + 9999), "queen", 1).canBuy, false);
});
test("fixed batches reject both directions of rounding and Max charges the actual gain", () => {
  const c = start(0);
  Object.assign(c.stock, { drone: 1e17, meat: 1e5, larva: 1000 });
  for (const n of [10, 100]) {
    assert.equal(quote(c, "drone", n).canBuy, false);
    assert.throws(() => buy(c, "drone", n));
  }
  for (const available of [1000, 998, 32, 31, 16, 15]) {
    c.stock.larva = available;
    const expected = Math.floor(available / 16) * 16;
    const q = quote(c, "drone", "max");
    assert.equal(q.canBuy, expected > 0);
    if (!expected) continue;
    const next = buy(c, "drone", "max");
    assert.equal(next.stock.drone - c.stock.drone, expected);
    assert.equal(q.quantity, expected);
    assert.equal(next.log[0].quantity, expected);
    assert.equal(next.stock.meat, c.stock.meat - expected * 10);
  }
  c.stock.drone = 0.23;
  assert.equal(quote(c, "drone", 1).canBuy, true);
});
test("50% and Max stay purchasable as fractional greater queens accumulate", () => {
  const c = start(0);
  c.ascensions = 6;
  Object.assign(c.stock, {
    meat: 2.28e42,
    larva: 202e12,
    nest: 1.236e15,
    greaterqueen: 35.55e9,
    hive: 294495.678,
  });
  for (const ms of [0, 251, 502, 753, 1255]) {
    const live = advance(c, ms);
    for (const order of ["half", "max"] as const) {
      const quantity = Math.floor(
        live.stock.nest / (order === "half" ? 20000 : 10000),
      );
      const q = quote(live, "greaterqueen", order);
      assert.equal(q.quantity, quantity);
      assert.equal(q.tooSmall, false);
      const next = buy(live, "greaterqueen", order);
      assert.equal(next.stock.greaterqueen, live.stock.greaterqueen + quantity);
      assert.equal(next.stock.nest, live.stock.nest - 10000 * quantity);
      assert.equal(next.stock.larva, live.stock.larva - quantity);
    }
  }
});
test("a small hatch cannot discard a material fraction of a worker", () => {
  const c = start(0);
  c.stock.drone = 2 ** 51 - 0.25;
  assert.throws(() => buy(c, "drone", 1));
  // Crossing 2^45 rounds by 1/256, exactly one part in 1e8 of 390625.
  Object.assign(c.stock, { drone: 2 ** 45 - 1 / 256, meat: 1e7, larva: 1e6 });
  assert.throws(() => buy(c, "drone", 390624));
  assert.equal(buy(c, "drone", 390625).stock.larva, 609375);
});
test("an order may not round a half-worker up when crossing a precision boundary", () => {
  const c = start(0);
  c.stock.drone = 2 ** 52 - 0.5;
  assert.equal(quote(c, "drone", 2).canBuy, false);
  assert.throws(() => buy(c, "drone", 2));
  c.stock.meat = 1e12;
  c.stock.larva = 1e9;
  assert.throws(() => buy(c, "drone", "max"));
  assert.throws(() => buy(c, "drone", "half"));
});
test("integer normalization corrects a two-epsilon residual but leaves real fractions alone", () => {
  const c = start(0);
  c.stock.queen = 1 - 2 * Number.EPSILON;
  assert.equal(advance(c, 500).stock.drone, 1);
  c.stock.queen = 1 - 3 * Number.EPSILON;
  assert.equal(advance(c, 500).stock.drone, c.stock.queen);
});
